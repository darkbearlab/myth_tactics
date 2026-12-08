import { hasTag } from '../tags';
import { tauntedBy } from '../skills';
import { BLAST_RULES, ENGAGE_RULES, SKIRMISH_RULES } from '../data/combat';
import type { NoShotReason } from '../events';
import type { Vec2 } from '../math';
import { distance } from '../steering';
import type { UnitState } from '../unit';
import { canShoot, incapacitated, resetTravel, standHere } from '../unit';
import type { Combat } from './combat';
import type { Pounces } from './pounce';
import { planShot, roughRange } from './shooting';
import type { CombatWorld } from './world';
import { bearing, edgeDistance } from './world';

/** 同一名弓手至少隔這麼久，才再次提示不能射擊（拍） */
const NOTICE_TICKS = 120;
/** 目前的目標較有優勢，避免一直更換目標（公尺） */
const STICKY = 0.8;
/** 卡住到這個程度時，行軍中的人也會還手 */
const FIGHT_BACK_STUCK = 1;
/** 躲爆炸時比較的方向，相對於正後方（弧度） */
const FLEE_TURNS = [0, 0.6, -0.6, 1.2, -1.2];

/**
 * 單位自己的戰鬥行為：選目標、靠近、出手和射箭（SPEC §4.3、§6.3、§7）。
 * 敵我使用相同規則。只決定目標和動作，移動由 Steering 處理。
 */
export class Engagement {
  constructor(
    private readonly world: CombatWorld,
    private readonly combat: Combat,
    private readonly pounces: Pounces | null = null,
    /** 沒有敵人可打時，改去打擋路的門（SPEC §22）；回傳 true 代表正在打門 */
    private readonly bashDoor: ((u: UnitState) => boolean) | null = null,
  ) {}

  update(u: UnitState): void {
    // 被撲倒壓住的人不能行動（SPEC §4.4）
    if (u.pinnedBy !== null) {
      u.target = null;
      return;
    }
    // 踉蹌和倒地時不能行動（SPEC §7.6）；移動由 Steering 停住，結束後照原本的目標繼續
    if (incapacitated(u, this.world.tick)) return;
    if (this.pounces && u.def.pounce && hasTag(u, 'pounce') && this.pounces.update(u)) return;
    if (u.action) {
      // 出手和恢復期間不能移動（SPEC §4.3）
      if (u.groupId === null) u.target = null;
      return;
    }
    if (u.orderTarget !== null && !this.world.find(u.orderTarget)) {
      // 指定的目標倒下後，留在目前的位置
      u.orderTarget = null;
      u.foe = null;
      u.aimFacing = null;
      standHere(u);
    }
    if (u.groupId !== null) {
      this.fightBack(u);
      return;
    }
    if (this.flee(u)) return;
    if (u.def.ranged && canShoot(u) && this.updateArcher(u, u.def.ranged)) return;
    this.updateMelee(u);
  }

  // ───────────── 躲爆炸 ─────────────

  /**
   * 離開炸藥的爆炸範圍，等爆炸後再恢復行動；敵我相同。
   * 放置者會立刻撤退，其他人要等一下才會發現。堅守、行軍或正在攻擊指定目標的人不會自動躲開。
   * 回傳 true 代表正在躲避。
   */
  private flee(u: UnitState): boolean {
    const { tick, grid } = this.world;
    if (u.flee && tick >= u.flee.until) {
      u.flee = null;
      u.target = null;
      resetTravel(u);
    }
    if (!u.flee && u.stance !== 'hold' && u.orderTarget === null) {
      const c = this.combat.chargeNear(u);
      if (c) u.flee = { from: { x: c.pos.x, y: c.pos.y }, radius: c.blast.radius, until: tick + c.ticksLeft };
    }
    if (!u.flee) return false;
    const { from, radius } = u.flee;
    u.foe = null;
    u.aimFacing = null;
    u.returning = false;
    const safe = radius + u.def.radius + BLAST_RULES.fleeMargin;
    const d = distance(u.pos, from);
    if (d >= safe) {
      u.target = null;
      return true;
    }
    // 站在炸藥正上方時，往面向的反方向離開
    const away = d > 1e-6 ? bearing(from, u.pos) : u.facing + Math.PI;
    let best = u.pos;
    for (const turn of FLEE_TURNS) {
      const a = away + turn;
      const to = grid.clampToward(u.pos, { x: u.pos.x + Math.cos(a) * (safe - d + 0.2), y: u.pos.y + Math.sin(a) * (safe - d + 0.2) });
      // 先試的方向比較直接；其他方向要明顯更遠才改選
      if (distance(to, from) > distance(best, from) + 0.1) best = to;
    }
    u.target = best === u.pos ? null : best;
    return true;
  }

  // ───────────── 近戰 ─────────────

  /** 一般移動時不會主動交戰；被擋住走不動時才攻擊碰得到的敵人 */
  private fightBack(u: UnitState): void {
    u.foe = null;
    if (u.stuckLevel < FIGHT_BACK_STUCK || !u.target) return;
    const foe = this.nearest(u, u.def.melee.reach, (e) => this.combat.canReach(u, e));
    if (!foe) return;
    u.foe = foe.id;
    this.attackOrTurn(u, foe);
  }

  private updateMelee(u: UnitState): void {
    const current = u.foe !== null ? this.world.find(u.foe) : undefined;
    const thinking = (this.world.tick + u.id) % ENGAGE_RULES.thinkInterval === 0;
    let foe = current && this.allowed(u, current) ? current : undefined;
    if (!foe || (thinking && u.orderTarget === null)) foe = this.chooseFoe(u);
    if (!foe) {
      if (this.bashDoor?.(u)) return;
      this.stopFighting(u);
      return;
    }
    u.foe = foe.id;
    u.returning = false;
    // 放完炸藥就要撤退，所以堅守時不放
    if (u.stance !== 'hold' && this.combat.canPlant(u, foe)) {
      u.target = null;
      u.aimFacing = bearing(u.pos, foe.pos);
      if (this.combat.facingTarget(u, foe)) this.combat.startPlant(u, foe);
    } else if (this.combat.canReach(u, foe)) {
      u.target = null;
      if (this.charging(u, foe)) this.combat.startCounter(u, foe);
      else this.attackOrTurn(u, foe);
    } else this.approach(u, foe, u.def.melee.reach * 0.8);
  }

  /** 自己站著、面向敵人，而且敵人正快速衝過來，就可以迎擊 */
  private charging(u: UnitState, foe: UnitState): boolean {
    const counter = u.def.melee.counter;
    // 站在沼澤或河流裡不能迎擊（SPEC §3.8）
    // 迎擊要有「迎擊」標籤；被破陣壓制時不能迎擊（SPEC §7.8）
    if (!counter || !hasTag(u, 'brace') || u.mired || u.target !== null || !this.combat.facingTarget(u, foe)) return false;
    // 這時還沒移動，所以使用上一拍的速度
    const vx = foe.velocity.x;
    const vy = foe.velocity.y;
    const speed = Math.hypot(vx, vy);
    // 朝自己靠近才算衝過來
    const toward = speed > 0 && (vx * (u.pos.x - foe.pos.x) + vy * (u.pos.y - foe.pos.y)) / speed > 0;
    return toward && speed >= counter.minSpeed;
  }

  private attackOrTurn(u: UnitState, foe: UnitState): void {
    u.aimFacing = bearing(u.pos, foe.pos);
    if (this.combat.facingTarget(u, foe)) this.combat.startMelee(u, foe);
  }

  /** 走到離敵人 gap 公尺的地方（從身體邊緣計算） */
  private approach(u: UnitState, foe: UnitState, gap: number): void {
    const d = distance(u.pos, foe.pos);
    const keep = u.def.radius + foe.def.radius + gap;
    const k = d > 1e-6 ? keep / d : 0;
    u.aimFacing = null;
    const to = { x: foe.pos.x + (u.pos.x - foe.pos.x) * k, y: foe.pos.y + (u.pos.y - foe.pos.y) * k };
    // 敵人緊貼牆邊時，靠近的位置可能不能站，改走向敵人本身
    u.target = this.world.grid.isWalkable(to.x, to.y) ? to : foe.pos;
  }

  /** 交戰時最多離開多遠；指定目標時沒有限制 */
  private leash(u: UnitState): { center: Vec2; radius: number; range: number } | null {
    if (u.orderTarget !== null) return null;
    if (u.assaulting) return { center: u.anchor, radius: ENGAGE_RULES.assaultRadius, range: ENGAGE_RULES.assaultRadius };
    if (u.stance === 'hold') return { center: u.post, radius: 0, range: u.def.melee.reach };
    // 主動：以自己目前的位置為中心，追到打完為止
    if (u.stance === 'aggressive') return { center: u.pos, radius: ENGAGE_RULES.aggressiveChase, range: ENGAGE_RULES.aggressiveChase };
    return { center: u.post, radius: ENGAGE_RULES.guardLeash, range: ENGAGE_RULES.guardRadius };
  }

  /** 不超過追擊範圍就打得到 */
  private allowed(u: UnitState, foe: UnitState): boolean {
    if (u.orderTarget !== null) return foe.id === u.orderTarget;
    if (this.world.grid.componentAt(foe.pos.x, foe.pos.y) !== this.world.grid.componentAt(u.pos.x, u.pos.y) && !this.combat.canReach(u, foe)) {
      return false;
    }
    const l = this.leash(u)!;
    const toFoe = distance(l.center, foe.pos) - u.def.radius - foe.def.radius;
    return toFoe <= l.radius + u.def.melee.reach && toFoe <= l.range + u.def.melee.reach;
  }

  private chooseFoe(u: UnitState): UnitState | undefined {
    // 被挑釁的人只打挑釁他的人（SPEC §19.8）
    const taunter = tauntedBy(u);
    const t = taunter !== null ? this.world.find(taunter) : undefined;
    if (t) return t;
    if (u.orderTarget !== null) return this.world.find(u.orderTarget);
    const l = this.leash(u)!;
    const range = l.radius + l.range + u.def.melee.reach + 1;
    return this.nearest(u, range, (e) => this.world.knows(u, e) && this.allowed(u, e));
  }

  /** 最近的敵人；太多隊友在打的敵人會比較不優先，避免擠在一起 */
  private nearest(u: UnitState, range: number, ok: (e: UnitState) => boolean): UnitState | undefined {
    let best: UnitState | undefined;
    let bestScore = Infinity;
    const monster = hasTag(u, 'monster');
    for (const e of this.world.active) {
      if (e.team === u.team) continue;
      const d = edgeDistance(u, e);
      // 怪物優先追平民（SPEC §24）：平民視為近了 baitPull 公尺
      const bait = monster && hasTag(e, 'bait') ? ENGAGE_RULES.baitPull : 0;
      if (d > range || d - bait >= bestScore + STICKY) continue;
      const crowd = this.world.active.filter((a) => a !== u && a.team === u.team && a.foe === e.id && !canShoot(a)).length;
      const score = d + crowd * ENGAGE_RULES.crowdPenalty - (u.foe === e.id ? STICKY : 0) - bait;
      if (score >= bestScore || !ok(e)) continue;
      best = e;
      bestScore = score;
    }
    return best;
  }

  private stopFighting(u: UnitState): void {
    if (u.foe === null && u.aimFacing === null) return;
    // 主動姿態打完就停在原地，不走回原本的站位
    if (u.stance === 'aggressive' && u.orderTarget === null) {
      u.post = u.pos;
      u.postFacing = u.facing;
      u.returning = false;
    }
    u.foe = null;
    u.aimFacing = null;
    u.target = null;
    resetTravel(u);
  }

  // ───────────── 弓手 ─────────────

  /** 回傳 true 代表已經決定行動；false 代表改用近戰規則 */
  private updateArcher(u: UnitState, ranged: NonNullable<UnitState['def']['ranged']>): boolean {
    if (this.skirmish(u)) return true;
    const close = this.world.active.some((e) => e.team !== u.team && edgeDistance(u, e) <= ENGAGE_RULES.archerMeleeRange);
    if (close) {
      // 貼身時自衛，不受停火影響；指定了其他目標時，仍優先射擊那個目標
      const ordered = u.orderTarget !== null ? this.world.find(u.orderTarget) : undefined;
      if (!ordered || edgeDistance(u, ordered) <= ENGAGE_RULES.archerMeleeRange) return false;
    }
    if (u.firePolicy === 'cease') {
      this.stopFighting(u);
      return true;
    }
    if (this.world.tick < u.nextShotCheck) return true;
    u.nextShotCheck = this.world.tick + ENGAGE_RULES.archerRetry;

    const ordered = u.orderTarget !== null ? this.world.find(u.orderTarget) : undefined;
    const limit = roughRange(ranged) * 1.5;
    const candidates = ordered
      ? [ordered]
      : this.world.active
          .filter((e) => e.team !== u.team && distance(e.pos, u.pos) <= limit && this.world.knows(u, e))
          .sort((a, b) => distance(a.pos, u.pos) - distance(b.pos, u.pos) || a.id - b.id)
          .slice(0, ENGAGE_RULES.archerCandidates);

    let reason: NoShotReason | null = null;
    for (const e of candidates) {
      const plan = planShot(this.world, u, e, u.fireMode);
      if (plan.ok) {
        u.foe = e.id;
        u.target = null;
        u.returning = false;
        resetTravel(u);
        this.combat.startShot(u, e);
        return true;
      }
      reason ??= plan.reason;
    }
    this.cannotShoot(u, ordered ?? candidates[0], ordered !== undefined, reason);
    return true;
  }

  /** 沒有安全的射擊機會：指定攻擊或攻擊移動時，視原因靠近；其他時候留在原地 */
  private cannotShoot(u: UnitState, foe: UnitState | undefined, ordered: boolean, reason: NoShotReason | null): void {
    if (!foe || !reason) {
      this.stopFighting(u);
      return;
    }
    if (ordered && this.world.tick >= u.nextNotice) {
      u.nextNotice = this.world.tick + NOTICE_TICKS;
      this.world.emit({ type: 'noShot', unitId: u.id, reason });
    }
    const canAdvance = ordered || u.stance === 'aggressive' || (u.assaulting && distance(u.anchor, foe.pos) <= roughRange(u.def.ranged!) + ENGAGE_RULES.assaultRadius);
    if (canAdvance && u.stance !== 'hold' && (reason === 'outOfRange' || reason === 'noSight' || reason === 'blocked')) {
      u.foe = foe.id;
      u.returning = false;
      this.approach(u, foe, u.def.ranged!.minRange + 1);
    } else if (u.foe !== null) this.stopFighting(u);
  }

  // ───────────── 游擊 ─────────────

  /**
   * 游擊（SPEC §5.4）：近戰敵人靠近時往背離他的方向退一段，到了再繼續射擊。
   * 堅守、指定攻擊目標時不退；身後走不了多遠時留在原地。回傳 true 代表正在後退。
   */
  private skirmish(u: UnitState): boolean {
    if (u.kiting) {
      if (u.target !== null) return true;
      u.kiting = false;
    }
    if (!u.skirmish || u.stance === 'hold' || u.orderTarget !== null) return false;
    let threat: UnitState | undefined;
    let best: number = SKIRMISH_RULES.trigger;
    for (const e of this.world.active) {
      if (e.team === u.team || canShoot(e) || !this.world.knows(u, e)) continue;
      const d = edgeDistance(u, e);
      if (d > best) continue;
      threat = e;
      best = d;
    }
    if (!threat) return false;
    const away = distance(u.pos, threat.pos) > 1e-6 ? bearing(threat.pos, u.pos) : u.facing + Math.PI;
    let to = u.pos;
    for (const turn of FLEE_TURNS) {
      const a = away + turn;
      const p = this.world.grid.clampToward(u.pos, { x: u.pos.x + Math.cos(a) * SKIRMISH_RULES.retreat, y: u.pos.y + Math.sin(a) * SKIRMISH_RULES.retreat });
      // 先試的方向比較直接；其他方向要明顯更遠才改選
      if (distance(p, threat.pos) > distance(to, threat.pos) + 0.5) to = p;
    }
    if (distance(to, u.pos) < SKIRMISH_RULES.minRetreat) return false;
    if (u.action?.phase === 'windup') u.action = null;
    u.foe = null;
    u.aimFacing = null;
    u.returning = false;
    u.kiting = true;
    u.target = to;
    u.post = to;
    u.postFacing = bearing(to, threat.pos);
    resetTravel(u);
    return true;
  }

}
