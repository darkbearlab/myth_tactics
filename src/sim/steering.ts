import type { CollisionSolver, YieldMode } from './collision';
import { DT } from './constants';
import { BODY_RULES } from './data/movement';
import type { Vec2 } from './math';
import { turnToward, wrapAngle } from './math';
import type { NavGrid } from './nav/grid';
import { slopeFactor } from './nav/grid';
import type { PathService } from './nav/pathService';
import type { SpatialIndex } from './spatial';
import type { UnitState } from './unit';
import { incapacitated, resetTravel, unitOwner } from './unit';

/** 直走不通時，依序嘗試往旁邊偏多少（弧度） */
const SIDE_TURNS = [0.45, 0.9, 1.3, 1.65];
/** 離路徑點這麼近就前往下一點（公尺） */
const WAYPOINT_REACHED = 0.15;

export function distance(a: Vec2, b: Vec2): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/** 個人移動：走向目標、閃避、繞路、判斷是否卡住，以及站穩 */
export class Steering {
  constructor(
    private readonly grid: NavGrid,
    private readonly collision: CollisionSolver,
    private readonly paths: PathService,
    private readonly index: SpatialIndex,
  ) {}

  /** 移動一拍 */
  step(u: UnitState, tick: number): void {
    // 踉蹌和倒地時不移動也不轉向（SPEC §7.6）；不算卡住
    if (incapacitated(u, tick)) {
      u.checkTicks = 0;
      u.checkPos = u.pos;
      u.braced = false;
      return;
    }
    // 出手和恢復期間不能移動，只能轉向
    const target = u.action ? null : u.target;
    if (!target || distance(u.pos, target) <= BODY_RULES.arriveDistance) {
      if (u.route) resetTravel(u);
      u.checkTicks = 0;
      u.checkPos = u.pos;
      u.stuckLevel = 0;
      this.standStill(u);
      return;
    }
    u.stillTicks = 0;
    u.plantedTicks = 0;
    u.braced = false;
    this.updateRoute(u, target, tick);
    this.walk(u, this.waypoint(u, target));
    this.updateStuck(u, target, tick);
  }

  /** 沒有移動時轉向指定方向，維持一段時間後站穩 */
  private standStill(u: UnitState): void {
    u.facing = turnToward(u.facing, u.aimFacing ?? u.postFacing, u.def.turnRate * DT);
    const atPost = distance(u.pos, u.post) <= BODY_RULES.arriveDistance;
    const facingPost = Math.abs(wrapAngle(u.facing - u.postFacing)) <= BODY_RULES.braceAngle;
    u.plantedTicks = atPost && !u.mired ? Math.min(u.plantedTicks + 1, BODY_RULES.braceTicks) : 0;
    // 整隊都就位後才能站穩，以免先到的人擋住隊友
    if (u.groupId !== null || !atPost || !facingPost) {
      u.stillTicks = 0;
      u.braced = false;
      return;
    }
    if (u.braced) return;
    // 站在沼澤或河流裡不能站穩（SPEC §3.8）
    if (u.mired || this.allyPassing(u)) {
      u.stillTicks = 0;
      return;
    }
    u.stillTicks = Math.min(u.stillTicks + 1, BODY_RULES.braceTicks);
    u.braced = u.stillTicks >= BODY_RULES.braceTicks;
  }

  /** 有隊友正從旁邊穿過，包括暫時停下來排隊的人；已經站穩的人不受影響 */
  private allyPassing(u: UnitState): boolean {
    return this.index
      .near(u.pos.x, u.pos.y, BODY_RULES.braceClearance)
      .some((o) => o !== u && o.team === u.team && (o.target !== null || o.groupId !== null) && distance(o.pos, u.pos) < BODY_RULES.braceClearance);
  }

  /** 直線走不通時另外找路；直線恢復暢通後，就不再繞路 */
  private updateRoute(u: UnitState, target: Vec2, tick: number): void {
    const clear = this.grid.lineWalkable(u.pos, target);
    if (clear) {
      u.lineBlockedTicks = 0;
      if (u.route && !u.routeAvoidsUnits) {
        u.route = null;
        u.routeIndex = 0;
      }
      return;
    }
    u.lineBlockedTicks++;
    const owner = unitOwner(u.id);
    if (!u.route && u.lineBlockedTicks >= BODY_RULES.detourAfterTicks && !this.paths.isPending(owner)) {
      this.paths.request({ owner, start: u.pos, goal: target, reason: 'detour' }, tick);
    }
  }

  private waypoint(u: UnitState, target: Vec2): Vec2 {
    if (!u.route) return target;
    while (u.routeIndex < u.route.length && distance(u.pos, u.route[u.routeIndex]!) <= WAYPOINT_REACHED) u.routeIndex++;
    const next = u.route[u.routeIndex];
    if (next) return next;
    u.route = null;
    u.routeIndex = 0;
    u.routeAvoidsUnits = false;
    return target;
  }

  private walk(u: UnitState, to: Vec2): void {
    const dx = to.x - u.pos.x;
    const dy = to.y - u.pos.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-9) return;
    const heading = Math.atan2(dy, dx);
    const try_ = (turn: number, mode: YieldMode): boolean => {
      const a = heading + turn;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      // 卡住時不再配合別人的速度，用自己的速度擠出去（SPEC §6.3）
      const pace = u.stuckLevel > 0 ? Infinity : (u.pace ?? Infinity);
      const speed = Math.min(u.def.speed, pace) * u.slow * slopeFactor(this.grid.slopeAlong(u.pos.x, u.pos.y, cos, sin));
      const length = Math.min(speed * DT, d);
      const next = turn === 0 && length === d ? to : { x: u.pos.x + cos * length, y: u.pos.y + sin * length };
      if (!this.collision.tryMove(u, next, mode)) return false;
      u.facing = turnToward(u.facing, a, u.def.turnRate * DT);
      return true;
    };
    const mode: YieldMode = u.stuckLevel >= BODY_RULES.stuckPush ? 'all' : 'idle';
    if (try_(0, 'none') || try_(0, mode)) return;
    for (const side of [u.avoidSide, -u.avoidSide]) {
      for (const turn of SIDE_TURNS) {
        if (!try_(turn * side, 'none')) continue;
        u.avoidSide = side;
        return;
      }
    }
    for (const turn of SIDE_TURNS) if (try_(turn * u.avoidSide, mode)) return;
    // 完全走不動時，仍然轉向要去的方向
    u.facing = turnToward(u.facing, heading, u.def.turnRate * DT);
  }

  /** 先請隊友讓開，再改走別條路；最後由整隊邏輯決定是否放棄 */
  private updateStuck(u: UnitState, target: Vec2, tick: number): void {
    if (++u.checkTicks < BODY_RULES.stuckCheckTicks) return;
    const moved = distance(u.pos, u.checkPos);
    // 快到目標時，剩下的距離可能本來就很短
    const expected = Math.min(BODY_RULES.stuckDistance, distance(u.pos, target) * 0.5);
    u.stuckLevel = moved < expected ? u.stuckLevel + 1 : 0;
    u.checkTicks = 0;
    u.checkPos = u.pos;
    const owner = unitOwner(u.id);
    if (u.stuckLevel >= BODY_RULES.stuckRepath && u.stuckLevel % 2 === 0 && !this.paths.isPending(owner)) {
      this.paths.request({ owner, start: u.pos, goal: target, reason: 'stuck' }, tick);
    }
  }
}
