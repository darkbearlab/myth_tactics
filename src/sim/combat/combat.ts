import { TICK_RATE } from '../constants';
import { MELEE_RULES } from '../data/combat';
import type { Vec3 } from '../math';
import { clamp, wrapAngle } from '../math';
import type { StateHasher } from '../stateHash';
import type { UnitState } from '../unit';
import { segmentBox } from './geometry';
import type { ProjectileHit, ProjectileView } from './projectiles';
import { Projectiles } from './projectiles';
import { launchPoint, planShot } from './shooting';
import type { CombatWorld } from './world';
import { bearing, bodyPoint, edgeDistance } from './world';

interface PendingDamage {
  readonly sourceId: number;
  readonly target: UnitState;
  readonly amount: number;
  readonly by: 'melee' | 'projectile';
  readonly point: Vec3;
  readonly origin?: Vec3;
}

const toTicks = (seconds: number): number => Math.max(1, Math.round(seconds * TICK_RATE));

/**
 * 攻擊動作、命中、格擋和傷害（SPEC §7）。
 * 所有傷害都先加入 pending，等這一拍的攻擊和箭都處理完，再由 resolveDamage 一起結算。
 * 因此編號較小的單位不會占便宜，雙方也可能在同一拍陣亡。
 */
export class Combat {
  private readonly projectiles: Projectiles;
  private pending: PendingDamage[] = [];

  constructor(private readonly world: CombatWorld) {
    this.projectiles = new Projectiles(world, (hit) => this.arrowHit(hit));
  }

  get arrows(): readonly ProjectileView[] {
    return this.projectiles.all;
  }

  startMelee(u: UnitState, target: UnitState): void {
    this.start(u, 'melee', target, u.def.melee.windup);
  }

  startShot(u: UnitState, target: UnitState): void {
    if (u.def.ranged) this.start(u, 'shoot', target, u.def.ranged.windup);
  }

  private start(u: UnitState, kind: 'melee' | 'shoot', target: UnitState, seconds: number): void {
    const ticks = toTicks(seconds);
    u.action = { kind, targetId: target.id, phase: 'windup', ticksLeft: ticks, ticksTotal: ticks };
    u.target = null;
    u.aimFacing = bearing(u.pos, target.pos);
  }

  /** 能不能從目前位置對 target 近戰攻擊 */
  canReach(u: UnitState, target: UnitState, tolerance = 0): boolean {
    if (edgeDistance(u, target) > u.def.melee.reach + tolerance) return false;
    const a = bodyPoint(this.world, u.pos, u.def.bodyHeight * 0.6);
    const b = bodyPoint(this.world, target.pos, target.def.bodyHeight * 0.6);
    return this.world.obstacles.every((o) => segmentBox(a, b, o) === null);
  }

  facingTarget(u: UnitState, target: UnitState): boolean {
    return Math.abs(wrapAngle(bearing(u.pos, target.pos) - u.facing)) <= MELEE_RULES.facingAngle;
  }

  /** 推進所有攻擊動作、箭和傷害；每拍呼叫一次 */
  update(): void {
    for (const u of this.world.active) this.updateAction(u);
    this.projectiles.update();
    this.resolveDamage();
  }

  private updateAction(u: UnitState): void {
    const a = u.action;
    if (!a) return;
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
    const done = a.kind === 'melee' ? this.strike(u, target!) : this.shoot(u, target!);
    const recovery = a.kind === 'melee' ? u.def.melee.recovery : (u.def.ranged?.recovery ?? 0);
    const ticks = toTicks(recovery);
    u.action = done ? { ...a, phase: 'recovery', ticksLeft: ticks, ticksTotal: ticks } : null;
  }

  // ───────────── 近戰 ─────────────

  /** 目前對這個目標的命中率；貼太近或附近沒有隊友時可能降低 */
  meleeChance(u: UnitState, target: UnitState): number {
    const m = u.def.melee;
    let chance = m.accuracy - target.def.defense;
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
  private strike(u: UnitState, target: UnitState): boolean {
    const w = this.world;
    if (!this.canReach(u, target, MELEE_RULES.releaseTolerance) || !this.facingTarget(u, target) || w.rng.next() >= this.meleeChance(u, target)) {
      w.emit({ type: 'miss', sourceId: u.id, targetId: target.id });
      return true;
    }
    const point = bodyPoint(w, target.pos, target.def.bodyHeight * 0.6);
    if (this.blocks(target, bearing(target.pos, u.pos), 'melee')) {
      target.record.blocks++;
      w.emit({ type: 'blocked', sourceId: u.id, targetId: target.id, by: 'melee', point });
      return true;
    }
    const [min, max] = u.def.melee.damage;
    this.pending.push({ sourceId: u.id, target, amount: this.roll(min, max), by: 'melee', point });
    return true;
  }

  /** 盾牌只擋正面；toAttacker 是攻擊來的方向 */
  private blocks(target: UnitState, toAttacker: number, by: 'melee' | 'projectile'): boolean {
    const s = target.def.shield;
    if (!s || Math.abs(wrapAngle(toAttacker - target.facing)) > s.halfArc) return false;
    const turning = Math.abs(wrapAngle(target.facing - target.prevFacing)) > MELEE_RULES.fastTurn;
    const chance = s[by] * (target.action || turning ? s.busyFactor : 1);
    return this.world.rng.next() < chance;
  }

  private roll(min: number, max: number): number {
    return Math.round(this.world.rng.range(min, max));
  }

  // ───────────── 射箭 ─────────────

  /** 放箭前依目前狀況重新計算；這時已經不安全就不射 */
  private shoot(u: UnitState, target: UnitState): boolean {
    const ranged = u.def.ranged;
    if (!ranged || u.firePolicy === 'cease') return false;
    const plan = planShot(this.world, u, target, u.fireMode);
    if (!plan.ok || !plan.launch) return false;
    const { x, y, z } = plan.launch.velocity;
    const rng = this.world.rng;
    // 兩個亂數相減，越接近中心的機率越高，最大不超過 spread
    const yaw = (rng.next() - rng.next()) * ranged.spread;
    const pitch = (rng.next() - rng.next()) * ranged.spread;
    const heading = Math.atan2(y, x) + yaw;
    const elevation = Math.atan2(z, Math.sqrt(x * x + y * y)) + pitch;
    const flat = Math.cos(elevation) * ranged.speed;
    const velocity = { x: Math.cos(heading) * flat, y: Math.sin(heading) * flat, z: Math.sin(elevation) * ranged.speed };
    const [min, max] = ranged.damage;
    this.projectiles.launch(u, launchPoint(this.world, u, ranged), velocity, this.roll(min, max));
    return true;
  }

  private arrowHit(hit: ProjectileHit): void {
    const w = this.world;
    const { target, point, shooterId, origin } = hit;
    if (this.blocks(target, Math.atan2(-hit.velocity.y, -hit.velocity.x), 'projectile')) {
      // 誤傷的箭也能擋下，但不算擋下敵人的攻擊
      if (this.teamOf(shooterId) !== target.team) target.record.blocks++;
      w.emit({ type: 'blocked', sourceId: shooterId, targetId: target.id, by: 'projectile', point });
      return;
    }
    this.pending.push({ sourceId: shooterId, target, amount: hit.damage, by: 'projectile', point, origin });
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

  /** 所有傷害的唯一入口 */
  private resolveDamage(): void {
    const list = this.pending;
    this.pending = [];
    for (const d of list) {
      const { target, sourceId, by, point, origin } = d;
      const source = this.known.get(sourceId);
      const friendly = source?.team === target.team;
      // 同一拍被多次打中時，只把剩下的生命算進紀錄
      const dealt = Math.min(d.amount, Math.max(0, target.hp));
      target.hp -= d.amount;
      target.record.damageTaken += dealt;
      if (source) {
        if (friendly) source.record.friendlyDamage += dealt;
        else source.record.damageDealt += dealt;
      }
      if (by === 'melee' && !friendly) target.record.meleeHitsTaken++;
      this.world.emit({ type: 'damage', sourceId, targetId: target.id, amount: d.amount, by, friendly, point, ...(origin ? { origin } : {}) });
    }
  }

  hashInto(h: StateHasher): void {
    this.projectiles.hashInto(h);
  }
}
