import { ENGAGE_RULES } from '../data/combat';
import type { NoShotReason } from '../events';
import type { Vec2 } from '../math';
import { distance } from '../steering';
import type { UnitState } from '../unit';
import { resetTravel, standHere } from '../unit';
import type { Combat } from './combat';
import { planShot, roughRange } from './shooting';
import type { CombatWorld } from './world';
import { bearing, edgeDistance } from './world';

/** 同一名弓手至少隔這麼久，才再次提示不能射擊（拍） */
const NOTICE_TICKS = 120;
/** 目前的目標較有優勢，避免一直更換目標（公尺） */
const STICKY = 0.8;
/** 卡住到這個程度時，行軍中的人也會還手 */
const FIGHT_BACK_STUCK = 1;

/**
 * 單位自己的戰鬥行為：選目標、靠近、出手和射箭（SPEC §4.3、§6.3、§7）。
 * 敵我使用相同規則。只決定目標和動作，移動由 Steering 處理。
 */
export class Engagement {
  constructor(
    private readonly world: CombatWorld,
    private readonly combat: Combat,
  ) {}

  update(u: UnitState): void {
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
    if (u.def.ranged && this.updateArcher(u, u.def.ranged)) return;
    this.updateMelee(u);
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
      this.stopFighting(u);
      return;
    }
    u.foe = foe.id;
    u.returning = false;
    if (this.combat.canReach(u, foe)) {
      u.target = null;
      this.attackOrTurn(u, foe);
    } else this.approach(u, foe, u.def.melee.reach * 0.8);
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
    if (u.holding) return { center: u.post, radius: 0, range: u.def.melee.reach };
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
    if (u.orderTarget !== null) return this.world.find(u.orderTarget);
    const l = this.leash(u)!;
    const range = l.radius + l.range + u.def.melee.reach + 1;
    return this.nearest(u, range, (e) => this.allowed(u, e));
  }

  /** 最近的敵人；太多隊友在打的敵人會比較不優先，避免擠在一起 */
  private nearest(u: UnitState, range: number, ok: (e: UnitState) => boolean): UnitState | undefined {
    let best: UnitState | undefined;
    let bestScore = Infinity;
    for (const e of this.world.active) {
      if (e.team === u.team) continue;
      const d = edgeDistance(u, e);
      if (d > range || d >= bestScore + STICKY) continue;
      const crowd = this.world.active.filter((a) => a !== u && a.team === u.team && a.foe === e.id && a.def.kind !== 'archer').length;
      const score = d + crowd * ENGAGE_RULES.crowdPenalty - (u.foe === e.id ? STICKY : 0);
      if (score >= bestScore || !ok(e)) continue;
      best = e;
      bestScore = score;
    }
    return best;
  }

  private stopFighting(u: UnitState): void {
    if (u.foe === null && u.aimFacing === null) return;
    u.foe = null;
    u.aimFacing = null;
    u.target = null;
    resetTravel(u);
  }

  // ───────────── 弓手 ─────────────

  /** 回傳 true 代表已經決定行動；false 代表改用近戰規則 */
  private updateArcher(u: UnitState, ranged: NonNullable<UnitState['def']['ranged']>): boolean {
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
          .filter((e) => e.team !== u.team && distance(e.pos, u.pos) <= limit)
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
    const canAdvance = ordered || (u.assaulting && distance(u.anchor, foe.pos) <= roughRange(u.def.ranged!) + ENGAGE_RULES.assaultRadius);
    if (canAdvance && !u.holding && (reason === 'outOfRange' || reason === 'noSight' || reason === 'blocked')) {
      u.foe = foe.id;
      u.returning = false;
      this.approach(u, foe, u.def.ranged!.minRange + 1);
    } else if (u.foe !== null) this.stopFighting(u);
  }
}
