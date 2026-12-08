import { attackSpeed, damageMult, damageTakenMult, defenseBonus, lifestealOf, lifestealShare, poiseOf, spendOnce, staggerBonus, steadyAgainst } from '../skills';
import type { OnHitRule } from '../data/tags';
import { DUEL_RULES, KNIGHT_RULES } from '../data/tags';
import { applyOnHit, attackTags, counterValue, hasTag, onHitRules } from '../tags';
import { DT, TICK_RATE } from '../constants';
import { COMMAND_RULES } from '../data/bands';
import { BLAST_RULES, MELEE_RULES, POISE_RULES } from '../data/combat';
import type { BlastDef, EvadeDef, ShieldDef } from '../data/units';
import { MAX_BODY_RADIUS } from '../data/units';
import type { Vec2, Vec3 } from '../math';
import { clamp, wrapAngle } from '../math';
import type { StateHasher } from '../stateHash';
import type { CombatAction, UnitState } from '../unit';
import { canShoot, isDown } from '../unit';
import type { ChargeView } from './charges';
import { Charges } from './charges';
import { blastCenter, blastShare } from './explosion';
import { segmentBox } from './geometry';
import type { ProjectileHit, ProjectileView } from './projectiles';
import { Projectiles } from './projectiles';
import { alliesNear, launchPoint, planShot, spreadOf } from './shooting';
import { SURFACE_RULES } from '../data/surface';
import type { CombatWorld } from './world';
import { bearing, bodyPoint, edgeDistance } from './world';

interface PendingDamage {
  readonly sourceId: number;
  readonly target: UnitState;
  readonly amount: number;
  readonly by: 'melee' | 'projectile' | 'blast' | 'burn';
  readonly point: Vec3;
  readonly origin?: Vec3;
  /** 累積在目標身上的失衡值 */
  readonly stagger: number;
  /** 打來的位置；倒地時面向這裡往後倒，爆炸會往外推 */
  readonly from?: Vec2;
  /** 近戰爆擊（MELEE_RULES.crit） */
  readonly crit?: true;
}

const toTicks = (seconds: number): number => Math.max(1, Math.round(seconds * TICK_RATE));

/** 正面擋下攻擊的機率；busy 是正在攻擊、恢復或快速轉向，crowd 是多出來的圍攻人數 */
export function blockChance(shield: ShieldDef, by: 'melee' | 'projectile', busy: boolean, crowd = 0): number {
  const surrounded = Math.max(MELEE_RULES.crowdMinBlock, MELEE_RULES.crowdBlock ** crowd);
  return shield[by] * (busy ? shield.busy[by] : 1) * surrounded;
}

/** 閃過箭的機率（SPEC §7.8）；busy 和盾牌相同 */
/** 騎士被動對近戰傷害的倍數：日盛（開戰後一段時間較強）、血怒（生命低於一半較強）（SPEC §19.8） */
export function knightMult(u: Pick<UnitState, 'def' | 'hp' | 'tags'>, tick: number): number {
  let k = 1;
  if (hasTag(u, 'sunrise')) {
    const S = KNIGHT_RULES.sunrise;
    const t = tick / TICK_RATE;
    k *= t <= S.peak ? S.damage : t >= S.fade ? 1 : S.damage + ((1 - S.damage) * (t - S.peak)) / (S.fade - S.peak);
  }
  if (hasTag(u, 'bloodRage') && u.hp < u.def.maxHp * KNIGHT_RULES.bloodRage.below) k *= KNIGHT_RULES.bloodRage.damage;
  return k;
}

export function evadeChance(evade: EvadeDef, busy: boolean): number {
  return evade.projectile * (busy ? evade.busy : 1);
}

/**
 * 攻擊動作、命中、格擋和傷害（SPEC §7）。
 * 所有傷害都先加入 pending，等這一拍的攻擊和箭都處理完，再由 resolveDamage 一起結算。
 * 因此編號較小的單位不會占便宜，雙方也可能在同一拍陣亡。
 */
export class Combat {
  private readonly projectiles: Projectiles;
  private readonly charges: Charges;
  private pending: PendingDamage[] = [];
  /** 這一拍的推擠；和傷害一起在最後處理，編號較小的人才不會先打斷對方 */
  private shoves: { readonly by: UnitState; readonly target: UnitState; readonly distance: number }[] = [];
  /** 這一拍打中時要掛上的效果（SPEC §7.8）；也在最後處理，同一拍內不影響其他人的攻擊 */
  private onHits: { readonly by: UnitState; readonly target: UnitState; readonly rule: OnHitRule }[] = [];
  /** 這一拍打在門上的傷害（SPEC §22） */
  private doorHits: { readonly door: string; readonly sourceId: number; readonly amount: number; readonly point: Vec3 }[] = [];

  constructor(private readonly world: CombatWorld) {
    this.projectiles = new Projectiles(
      world,
      (hit) => this.arrowHit(hit),
      (b) => this.explode(b.shooterId, blastCenter(world, b.point, b.velocity), b.blast, b.damage, b.origin),
    );
    this.charges = new Charges((c) => this.explode(c.ownerId, blastCenter(world, c.pos, null), c.blast, c.damage));
  }

  get arrows(): readonly ProjectileView[] {
    return this.projectiles.all;
  }

  get placedCharges(): readonly ChargeView[] {
    return this.charges.all;
  }

  startMelee(u: UnitState, target: UnitState): void {
    this.start(u, 'melee', target, u.def.melee.windup);
  }

  /** 迎擊衝過來的敵人：準備時間較短，傷害較高 */
  startCounter(u: UnitState, target: UnitState): void {
    const counter = u.def.melee.counter;
    if (!counter) return;
    this.start(u, 'melee', target, counter.windup);
    u.action = { ...u.action!, counter: true };
  }

  startShot(u: UnitState, target: UnitState): void {
    if (u.def.ranged) this.start(u, 'shoot', target, u.def.ranged.windup);
  }

  startPlant(u: UnitState, target: UnitState): void {
    if (u.def.charge) this.start(u, 'plant', target, u.def.charge.windup);
  }

  /** 打門（SPEC §22）：和近戰攻擊一樣準備、出手和恢復 */
  startDoorHit(u: UnitState, door: string, at: Vec2): void {
    const ticks = toTicks(u.def.melee.windup / attackSpeed(u));
    u.action = { kind: 'melee', targetId: -1, door, phase: 'windup', ticksLeft: ticks, ticksTotal: ticks };
    u.target = null;
    u.aimFacing = bearing(u.pos, at);
  }

  private start(u: UnitState, kind: CombatAction['kind'], target: UnitState, seconds: number): void {
    const ticks = toTicks(seconds / attackSpeed(u));
    u.action = { kind, targetId: target.id, phase: 'windup', ticksLeft: ticks, ticksTotal: ticks };
    u.target = null;
    u.aimFacing = bearing(u.pos, target.pos);
  }

  /** 能不能從目前位置對 target 近戰攻擊 */
  canReach(u: UnitState, target: UnitState, tolerance = 0): boolean {
    return this.withinReach(u, target, u.def.melee.reach + tolerance);
  }

  private withinReach(u: UnitState, target: UnitState, reach: number): boolean {
    if (edgeDistance(u, target) > reach) return false;
    const a = bodyPoint(this.world, u.pos, u.def.bodyHeight * 0.6);
    const b = bodyPoint(this.world, target.pos, target.def.bodyHeight * 0.6);
    return this.world.obstacles.every((o) => segmentBox(a, b, o) === null);
  }

  facingTarget(u: UnitState, target: UnitState): boolean {
    return Math.abs(wrapAngle(bearing(u.pos, target.pos) - u.facing)) <= MELEE_RULES.facingAngle;
  }

  /** 推進所有攻擊動作、箭和傷害；每拍呼叫一次 */
  update(): void {
    for (const u of this.world.active) {
      // 在隊長的指揮範圍內恢復得比較快（SPEC §17.4）
      const recover = POISE_RULES.recover * (u.inCommand ? COMMAND_RULES.recover : 1);
      if (u.balance > 0) u.balance = Math.max(0, u.balance - recover * DT);
      this.updateAction(u);
    }
    this.projectiles.update();
    this.charges.update();
    this.resolveDamage();
  }

  private updateAction(u: UnitState): void {
    const a = u.action;
    if (!a) return;
    if (a.door !== undefined) {
      this.updateDoorHit(u, a);
      return;
    }
    const target = this.world.find(a.targetId);
    if (a.phase === 'windup') {
      if (!target) {
        u.action = null;
        return;
      }
      u.aimFacing = bearing(u.pos, target.pos);
    }
    if (--a.ticksLeft > 0) return;
    if (a.phase === 'recovery') {
      u.action = null;
      return;
    }
    const { done, recovery } = this.release(u, a, target!);
    const ticks = toTicks(recovery / attackSpeed(u));
    u.action = done ? { ...a, phase: 'recovery', ticksLeft: ticks, ticksTotal: ticks } : null;
  }

  /** 門已經開了或破了，準備中的一下就取消 */
  private updateDoorHit(u: UnitState, a: NonNullable<UnitState['action']>): void {
    const at = this.world.doorPoint(a.door!, u.pos);
    if (a.phase === 'windup') {
      if (!at) {
        u.action = null;
        return;
      }
      u.aimFacing = bearing(u.pos, at);
    }
    if (--a.ticksLeft > 0) return;
    if (a.phase === 'recovery') {
      u.action = null;
      return;
    }
    const [min, max] = u.def.melee.damage;
    this.doorHits.push({ door: a.door!, sourceId: u.id, amount: this.roll(min, max), point: bodyPoint(this.world, at!, u.def.bodyHeight * 0.6) });
    const ticks = toTicks(u.def.melee.recovery / attackSpeed(u));
    u.action = { ...a, phase: 'recovery', ticksLeft: ticks, ticksTotal: ticks };
  }

  /** 準備結束時出手；done 是 false 代表沒有出手，不用恢復 */
  private release(u: UnitState, a: CombatAction, target: UnitState): { done: boolean; recovery: number } {
    switch (a.kind) {
      case 'melee':
        return { done: this.strike(u, target, a.counter === true), recovery: u.def.melee.recovery };
      case 'shoot':
        return { done: this.shoot(u, target), recovery: u.def.ranged?.recovery ?? 0 };
      case 'plant':
        return { done: this.plant(u, target), recovery: u.def.charge?.recovery ?? 0 };
    }
  }

  // ───────────── 近戰 ─────────────

  /** 攻擊來自目標的哪一側 */
  side(u: UnitState, target: UnitState): 'front' | 'side' | 'rear' {
    const angle = Math.abs(wrapAngle(bearing(target.pos, u.pos) - target.facing));
    return angle > MELEE_RULES.rearAngle ? 'rear' : angle > MELEE_RULES.sideAngle ? 'side' : 'front';
  }

  /** 除了 u 以外，還有幾名敵人正在近戰攻擊這個目標 */
  private crowd(u: UnitState, target: UnitState): number {
    return this.world.active.filter(
      (e) =>
        e !== u &&
        e.team !== target.team &&
        (e.foe === target.id || e.action?.targetId === target.id) &&
        e.action?.kind !== 'shoot' &&
        edgeDistance(e, target) <= e.def.melee.reach + MELEE_RULES.crowdSlack,
    ).length;
  }

  /** 目前對這個目標的命中率：側面、背後和圍攻都會提高；貼太近或附近沒有隊友時可能降低 */
  meleeChance(u: UnitState, target: UnitState): number {
    const m = u.def.melee;
    // 單挑：身邊只有這一名敵人時一定命中（SPEC §19.3）
    if (this.dueling(u)) return 1;
    const side = this.side(u, target);
    const loss = Math.min(this.crowd(u, target) * MELEE_RULES.crowdDefense, MELEE_RULES.crowdMaxDefenseLoss);
    const weaken = counterValue(attackTags(u, m), target.tags, 'defense');
    // 倒地的人防禦不算（SPEC §7.6）
    const defense = isDown(target, this.world.tick) ? 0 : Math.max(0, target.def.defense + defenseBonus(target) - loss - weaken);
    let chance = m.accuracy - defense;
    if (side !== 'front') chance += MELEE_RULES[side].hit;
    if (u.mired) chance -= SURFACE_RULES.accuracyPenalty;
    if (m.tooClose && edgeDistance(u, target) < m.tooClose.range) chance -= m.tooClose.penalty;
    if (m.alone) {
      const { range, penalty } = m.alone;
      const supported = this.world.active.some(
        (a) => a !== u && a.team === u.team && (a.pos.x - u.pos.x) ** 2 + (a.pos.y - u.pos.y) ** 2 <= range * range,
      );
      if (!supported) chance -= penalty;
    }
    return clamp(chance, MELEE_RULES.minChance, MELEE_RULES.maxChance);
  }

  /** 準備結束時再檢查一次距離和方向；目標離開就揮空 */
  private strike(u: UnitState, target: UnitState, counter: boolean): boolean {
    const w = this.world;
    if (!this.canReach(u, target, MELEE_RULES.releaseTolerance) || !this.facingTarget(u, target)) {
      w.emit({ type: 'miss', sourceId: u.id, targetId: target.id });
      return true;
    }
    for (const t of this.strikeTargets(u, target)) this.hitMelee(u, t, counter);
    return true;
  }

  /** 一般攻擊只打一人；橫掃會再打前方最近的幾名敵人，每個人分別判定 */
  private strikeTargets(u: UnitState, target: UnitState): UnitState[] {
    const { sweep } = u.def.melee;
    if (!sweep) return [target];
    const others = this.world.active
      .filter(
        (e) =>
          e.team !== u.team &&
          e !== target &&
          Math.abs(wrapAngle(bearing(u.pos, e.pos) - u.facing)) <= sweep.halfArc &&
          this.canReach(u, e, MELEE_RULES.releaseTolerance),
      )
      .sort((a, b) => edgeDistance(u, a) - edgeDistance(u, b) || a.id - b.id);
    return [target, ...others.slice(0, sweep.maxTargets - 1)];
  }

  private hitMelee(u: UnitState, target: UnitState, counter: boolean): void {
    const w = this.world;
    const side = this.side(u, target);
    const crowd = this.crowd(u, target);
    // 命中骰：小於命中率算打中，擲得特別好（1～5）是爆擊
    const roll = w.rng.next();
    if (roll >= this.meleeChance(u, target)) {
      w.emit({ type: 'miss', sourceId: u.id, targetId: target.id });
      return;
    }
    const point = bodyPoint(w, target.pos, target.def.bodyHeight * 0.6);
    const tags = attackTags(u, u.def.melee);
    const blocked = this.blocks(target, bearing(target.pos, u.pos), 'melee', crowd);
    // 打中時的效果（破陣）：被盾牌擋下也可能算
    for (const rule of onHitRules(tags, blocked)) this.onHits.push({ by: u, target, rule });
    if (blocked) {
      target.record.blocks++;
      spendOnce(u);
      w.emit({ type: 'blocked', sourceId: u.id, targetId: target.id, by: 'melee', point });
      return;
    }
    const [min, max] = u.def.melee.damage;
    const bonus = (side === 'front' ? 1 : MELEE_RULES[side].damage) * (counter ? (u.def.melee.counter?.damage ?? 1) : 1);
    const crit = roll < MELEE_RULES.crit.chance;
    const amount = Math.round(
      this.roll(min, max) * bonus * damageMult(u, target.id) * knightMult(u, this.world.tick) * counterValue(tags, target.tags, 'damage') * (crit ? MELEE_RULES.crit.damage : 1),
    );
    // 失衡要在用掉一次性技能（重斬）之前算
    const stagger = u.def.melee.stagger + counterValue(tags, target.tags, 'stagger') + staggerBonus(u, target.id);
    spendOnce(u);
    this.pending.push({ sourceId: u.id, target, amount, by: 'melee', point, stagger, from: u.pos, ...(crit ? { crit: true } : {}) });
    if (u.def.melee.shove && hasTag(u, 'shove')) this.shoves.push({ by: u, target, distance: u.def.melee.shove });
  }

  /**
   * 把目標推開；比自己大的人推不動。
   * 推開的位置要能站、沒有其他人，也不會跨到不相連的區域；不符合就不推。
   */
  private shove(u: UnitState, target: UnitState, distance: number): void {
    if (target.def.radius > u.def.radius) return;
    this.push(target, bearing(u.pos, target.pos), distance);
  }

  /** 往 a 的方向推開 distance 公尺 */
  private push(target: UnitState, a: number, distance: number): void {
    const to = { x: target.pos.x + Math.cos(a) * distance, y: target.pos.y + Math.sin(a) * distance };
    const { grid, index } = this.world;
    if (!grid.lineWalkable(target.pos, to) || grid.componentAt(to.x, to.y) !== grid.componentAt(target.pos.x, target.pos.y)) return;
    const blocked = index.near(to.x, to.y, target.def.radius + MAX_BODY_RADIUS).some(
      (o) => o !== target && o.status === 'active' && Math.hypot(o.pos.x - to.x, o.pos.y - to.y) < o.def.radius + target.def.radius,
    );
    if (!blocked) target.pos = to;
  }

  /** 盾牌只擋正面；toAttacker 是攻擊來的方向 */
  private blocks(target: UnitState, toAttacker: number, by: 'melee' | 'projectile', crowd = 0): boolean {
    const s = target.def.shield;
    // 被撲倒壓住時舉不了盾（SPEC §4.4）
    // 倒地時也一樣（SPEC §7.6）
    if (!s || target.pinnedBy !== null || isDown(target, this.world.tick) || Math.abs(wrapAngle(toAttacker - target.facing)) > s.halfArc) return false;
    return this.world.rng.next() < blockChance(s, by, this.busy(target), crowd);
  }

  /** 正在攻擊、恢復或快速轉向；在沼澤或河流裡一律算忙碌（SPEC §3.8） */
  private busy(u: UnitState): boolean {
    const turning = Math.abs(wrapAngle(u.facing - u.prevFacing)) > MELEE_RULES.fastTurn;
    return u.action !== null || turning || u.mired;
  }

  /** 閃躲和盾牌一樣只看正面的角度；被撲倒壓住時閃不了。沒有閃躲的人不擲亂數 */
  private evades(target: UnitState, toAttacker: number): boolean {
    const e = target.def.evade;
    if (!e || !hasTag(target, 'evade') || target.pinnedBy !== null || isDown(target, this.world.tick) || Math.abs(wrapAngle(toAttacker - target.facing)) > e.halfArc) return false;
    return this.world.rng.next() < evadeChance(e, this.busy(target));
  }

  private roll(min: number, max: number): number {
    return Math.round(this.world.rng.range(min, max));
  }

  // ───────────── 射箭 ─────────────

  /** 放箭前依目前狀況重新計算；這時已經不安全就不射 */
  private shoot(u: UnitState, target: UnitState): boolean {
    const ranged = u.def.ranged;
    if (!ranged || !canShoot(u) || u.firePolicy === 'cease') return false;
    const plan = planShot(this.world, u, target, u.fireMode);
    if (!plan.ok || !plan.launch) return false;
    const { x, y, z } = plan.launch.velocity;
    const rng = this.world.rng;
    // 兩個亂數相減，越接近中心的機率越高，最大不超過 spread
    const spread = spreadOf(u);
    const yaw = (rng.next() - rng.next()) * spread;
    const pitch = (rng.next() - rng.next()) * spread;
    const heading = Math.atan2(y, x) + yaw;
    const elevation = Math.atan2(z, Math.sqrt(x * x + y * y)) + pitch;
    const flat = Math.cos(elevation) * ranged.speed;
    const velocity = { x: Math.cos(heading) * flat, y: Math.sin(heading) * flat, z: Math.sin(elevation) * ranged.speed };
    const [min, max] = ranged.damage;
    this.projectiles.launch(u, launchPoint(this.world, u, ranged), velocity, Math.round(this.roll(min, max) * damageMult(u)), ranged.blast ?? null);
    this.useAmmo(u);
    return true;
  }

  private useAmmo(u: UnitState): void {
    if (u.ammo === null) return;
    u.ammo--;
    if (u.ammo === 0) this.world.emit({ type: 'outOfAmmo', unitId: u.id });
  }

  /** 箭碰到人；回傳 false 代表被閃過，箭繼續飛 */
  private arrowHit(hit: ProjectileHit): boolean {
    const w = this.world;
    const { target, point, shooterId, origin } = hit;
    const toShooter = Math.atan2(-hit.velocity.y, -hit.velocity.x);
    if (this.evades(target, toShooter)) {
      w.emit({ type: 'dodged', sourceId: shooterId, targetId: target.id, point });
      return false;
    }
    // 必中：無視盾牌（SPEC §19.8）
    const sure = this.known.get(shooterId)?.effects.some((e) => e.source === 'trueShot') ?? false;
    if (!sure && this.blocks(target, toShooter, 'projectile')) {
      // 誤傷的箭也能擋下，但不算擋下敵人的攻擊
      if (this.teamOf(shooterId) !== target.team) target.record.blocks++;
      w.emit({ type: 'blocked', sourceId: shooterId, targetId: target.id, by: 'projectile', point });
      return true;
    }
    const shooter = this.known.get(shooterId);
    const tags = shooter ? attackTags(shooter, shooter.def.ranged) : [];
    const mult = counterValue(tags, target.tags, 'damage');
    const amount = mult === 1 ? hit.damage : Math.round(hit.damage * mult);
    const stagger = (shooter?.def.ranged?.stagger ?? 0) + counterValue(tags, target.tags, 'stagger') + (shooter ? staggerBonus(shooter, target.id) : 0);
    this.pending.push({ sourceId: shooterId, target, amount, by: 'projectile', point, origin, stagger, from: { x: origin.x, y: origin.y } });
    return true;
  }

  // ───────────── 爆炸 ─────────────

  /** 炸藥放在面前；前方不能站人時，放在腳邊 */
  private chargeSpot(u: UnitState, target: UnitState): Vec2 {
    const a = bearing(u.pos, target.pos);
    const d = u.def.radius + BLAST_RULES.chargeOffset;
    const p = { x: u.pos.x + Math.cos(a) * d, y: u.pos.y + Math.sin(a) * d };
    return this.world.grid.isWalkable(p.x, p.y) ? p : u.pos;
  }

  /** 還有炸藥、沒有停火、距離夠近，而且不會炸到其他隊友（放置者會撤退，所以不算） */
  canPlant(u: UnitState, target: UnitState, tolerance = 0): boolean {
    const { charge } = u.def;
    if (!charge || !u.ammo || u.firePolicy === 'cease') return false;
    if (!this.withinReach(u, target, charge.range + tolerance)) return false;
    const spot = this.chargeSpot(u, target);
    return alliesNear(this.world, u.team, spot, charge.blast.radius).every((id) => id === u.id);
  }

  /** 放下炸藥，並立刻準備撤退；這時情況已經改變就不放 */
  private plant(u: UnitState, target: UnitState): boolean {
    const w = this.world;
    const { charge } = u.def;
    if (!charge || !this.canPlant(u, target, MELEE_RULES.releaseTolerance)) return false;
    const spot = this.chargeSpot(u, target);
    const pos = bodyPoint(w, spot, 0);
    const fuse = toTicks(charge.fuse);
    const [min, max] = charge.damage;
    const chargeId = this.charges.place(u.id, u.team, pos, charge.blast, Math.round(this.roll(min, max) * damageMult(u)), fuse);
    u.flee = { from: spot, radius: charge.blast.radius, until: w.tick + fuse };
    w.emit({ type: 'chargePlaced', unitId: u.id, chargeId, point: pos });
    this.useAmmo(u);
    return true;
  }

  /** 快要炸到這個人的炸藥 */
  chargeNear(u: UnitState): ChargeView | null {
    return this.charges.threatening(u.pos, u.def.radius, BLAST_RULES.noticeTicks);
  }

  /** 爆炸不分敵我，也會炸到自己；盾牌擋不住，只有地形和障礙物能當掩護 */
  private explode(sourceId: number, center: Vec3, blast: BlastDef, damage: number, origin?: Vec3): void {
    const w = this.world;
    w.emit({ type: 'explosion', sourceId, point: center, radius: blast.radius });
    const source = this.known.get(sourceId);
    const owner = source?.team;
    if (blast.leaves && owner) w.addZone(blast.leaves.kind, center, blast.leaves.radius, sourceId, owner);
    const tags = source ? attackTags(source, blast) : [];
    for (const target of w.active) {
      const share = blastShare(w, center, blast, target);
      const amount = Math.round(damage * share * counterValue(tags, target.tags, 'damage'));
      if (amount <= 0) continue;
      const point = bodyPoint(w, target.pos, target.def.bodyHeight * 0.6);
      // 失衡和傷害一樣，越外圍越低（SPEC §7.6）
      const stagger = (blast.stagger + counterValue(tags, target.tags, 'stagger')) * share;
      this.pending.push({ sourceId, target, amount, by: 'blast', point, stagger, from: { x: center.x, y: center.y }, ...(origin ? { origin } : {}) });
    }
  }

  /** 地面效果（火）造成的傷害；一樣經過共用的傷害入口，算放出者的（SPEC §20） */
  burn(sourceId: number, target: UnitState, amount: number): void {
    if (amount <= 0) return;
    this.pending.push({ sourceId, target, amount, by: 'burn', point: bodyPoint(this.world, target.pos, target.def.bodyHeight * 0.3), stagger: 0 });
  }

  // ───────────── 傷害 ─────────────

  /** 記住所有人的隊伍和紀錄；射手陣亡後，箭仍可能命中 */
  private readonly known = new Map<number, UnitState>();

  register(units: readonly UnitState[]): void {
    for (const u of units) this.known.set(u.id, u);
  }

  private teamOf(id: number): UnitState['team'] | undefined {
    return this.known.get(id)?.team;
  }

  /** 所有傷害的唯一入口；失衡和推擠也在這裡處理 */
  private resolveDamage(): void {
    const doors = this.doorHits;
    this.doorHits = [];
    for (const d of doors) this.world.hitDoor(d.door, d.sourceId, d.amount, d.point);
    const list = this.pending;
    this.pending = [];
    // 倒地時受到的傷害增加；這一拍才被擊倒的那一下不算（SPEC §7.6）
    const downBefore = new Set(list.filter((d) => isDown(d.target, this.world.tick)).map((d) => d.target.id));
    for (const d of list) if (!steadyAgainst(d.target, d.sourceId)) this.stagger(d.target, d.stagger, d.sourceId, d.from ?? null, d.by === 'blast');
    const shoves = this.shoves;
    this.shoves = [];
    for (const s of shoves) this.shove(s.by, s.target, s.distance);
    const onHits = this.onHits;
    this.onHits = [];
    for (const { by, target, rule } of onHits) {
      if (target.status !== 'active') continue;
      applyOnHit(target, rule, this.world.tick);
      this.world.emit({ type: 'effectApplied', unitId: target.id, sourceId: by.id, source: rule.id });
    }
    for (const d of list) {
      const { target, sourceId, by, point, origin } = d;
      // 單挑時受到的傷害減半；受傷會打斷治療
      const taken = damageTakenMult(target);
      const down = downBefore.has(target.id) ? POISE_RULES.downDamage : 1;
      const raw = taken * down === 1 ? d.amount : Math.round(d.amount * taken * down);
      const amount = this.dueling(target) ? Math.round(raw * DUEL_RULES.damageTaken) : raw;
      target.healing = null;
      const source = this.known.get(sourceId);
      const friendly = source?.team === target.team;
      // 同一拍被多次打中時，只把剩下的生命算進紀錄
      const dealt = Math.min(amount, Math.max(0, target.hp));
      target.hp -= amount;
      target.record.damageTaken += dealt;
      if (source) {
        if (friendly) source.record.friendlyDamage += dealt;
        else source.record.damageDealt += dealt;
      }
      if (by === 'melee' && !friendly) target.record.meleeHitsTaken++;
      if (source && !friendly && dealt > 0) this.lifesteal(source, dealt);
      this.world.emit({ type: 'damage', sourceId, targetId: target.id, amount, by, friendly, point, ...(origin ? { origin } : {}), ...(d.crit ? { crit: true as const } : {}) });
    }
  }

  /**
   * 吸血（白帆，SPEC §19.7）：造成的傷害有一部分治療自己；要分給的人在場時分他一份。
   * 治療不超過最大生命，多的就沒了；自己已經倒下就不吸。
   */
  private lifesteal(source: UnitState, dealt: number): void {
    const ratio = lifestealOf(source);
    if (ratio <= 0 || source.status !== 'active') return;
    const total = dealt * ratio;
    const share = lifestealShare(source);
    const partner = share ? this.world.active.find((u) => u.label === share.label && u.team === source.team && u.id !== source.id) : undefined;
    const given = partner ? total * share!.fraction : 0;
    if (partner) this.restore(partner, given);
    this.restore(source, total - given);
  }

  private restore(u: UnitState, amount: number): void {
    const gain = Math.min(amount, u.def.maxHp - u.hp);
    if (gain <= 0) return;
    u.hp += gain;
    this.world.emit({ type: 'healed', unitId: u.id, amount: gain, by: 'lifesteal' });
  }

  /** 範圍技能的衝擊（聖光）：立刻累積失衡並推開，不造成傷害 */
  impulse(by: UnitState, target: UnitState, stagger: number, shove: number): void {
    this.stagger(target, stagger, by.id, by.pos, false);
    if (shove > 0) this.shoves.push({ by, target, distance: shove });
  }

  /** 有單挑標籤，而且身邊只有一名敵人 */
  private dueling(u: UnitState): boolean {
    if (!hasTag(u, 'duelist')) return false;
    const r2 = DUEL_RULES.radius * DUEL_RULES.radius;
    let n = 0;
    for (const e of this.world.active) {
      if (e.team === u.team || (e.pos.x - u.pos.x) ** 2 + (e.pos.y - u.pos.y) ** 2 > r2) continue;
      if (++n > 1) return false;
    }
    return n === 1;
  }

  /**
   * 失衡（SPEC §7.6）：單次達到門檻的 knockRatio 倍就倒地；否則累積，達到門檻時踉蹌並歸零。
   * 倒地中或被撲倒壓住時不再累積。
   */
  private stagger(target: UnitState, amount: number, sourceId: number, from: Vec2 | null, blast: boolean): void {
    if (amount <= 0 || target.def.poise === undefined || target.status !== 'active' || target.pinnedBy !== null) return;
    const tick = this.world.tick;
    if (isDown(target, tick)) return;
    const poise = poiseOf(target)!;
    if (amount >= poise * POISE_RULES.knockRatio && tick >= target.noKnockUntil) {
      this.knockDown(target, sourceId, from, blast);
      return;
    }
    target.balance += amount;
    if (target.balance < poise) return;
    target.balance = 0;
    if (target.action?.phase === 'windup') target.action = null;
    target.stumbleUntil = tick + toTicks(POISE_RULES.stumble);
    target.braced = false;
    this.world.emit({ type: 'staggered', unitId: target.id, sourceId });
  }

  /** 倒地：躺下、爬起來，之後一段時間不會再被擊倒；面向打來的方向往後倒，爆炸會往外推 */
  private knockDown(target: UnitState, sourceId: number, from: Vec2 | null, blast: boolean): void {
    const tick = this.world.tick;
    target.balance = 0;
    target.action = null;
    target.healing = null;
    target.braced = false;
    target.kiting = false;
    target.stumbleUntil = 0;
    target.downUntil = tick + toTicks(POISE_RULES.down);
    target.riseUntil = target.downUntil + toTicks(POISE_RULES.rise);
    target.noKnockUntil = target.riseUntil + toTicks(POISE_RULES.knockImmune);
    if (from && (from.x !== target.pos.x || from.y !== target.pos.y)) {
      target.facing = bearing(target.pos, from);
      target.aimFacing = null;
      if (blast) this.push(target, bearing(from, target.pos), POISE_RULES.blastPush);
    }
    // 撲倒者被擊倒時放開壓住的人，撲擊中斷
    const p = target.pounce;
    if (p && target.def.pounce) {
      if (p.phase === 'pin') {
        const victim = this.world.find(p.targetId);
        if (victim && victim.pinnedBy === target.id) {
          victim.pinnedBy = null;
          this.world.emit({ type: 'released', unitId: target.id, targetId: victim.id });
        }
      }
      target.pounce = { ...p, phase: 'cooldown', ticks: toTicks(target.def.pounce.cooldown) };
    }
    this.world.emit({ type: 'knockedDown', unitId: target.id, sourceId, facing: target.facing });
  }

  hashInto(h: StateHasher): void {
    this.projectiles.hashInto(h);
    this.charges.hashInto(h);
  }
}
