import { BODY_RULES } from './data/movement';
import { MAX_BODY_RADIUS } from './data/units';
import type { Vec2 } from './math';
import type { NavGrid } from './nav/grid';
import type { SpatialIndex } from './spatial';
import type { UnitState } from './unit';

/** 可以容許的計算誤差（公尺） */
const EPS = 1e-6;
/** 一次請求最多連帶影響幾層隊友 */
const MAX_DEPTH = 3;
/** 讓開的方向：先往正後方，再往兩側（弧度） */
const YIELD_TURNS = [0, Math.PI / 5, -Math.PI / 5, Math.PI / 2.6, -Math.PI / 2.6];

/** none：不請人讓路；idle：請待命的隊友讓路；all：也請移動中的隊友讓路 */
export type YieldMode = 'none' | 'idle' | 'all';

/**
 * 單位碰撞（SPEC §6.5）。
 * 每次移動前都會先檢查；只有不會重疊、也不會走進不能站的位置時，才會移動。
 * 所以不會先重疊再推開，也不可能推動敵人或站穩的隊友。
 */
export class CollisionSolver {
  constructor(
    private readonly grid: NavGrid,
    private readonly index: SpatialIndex,
  ) {}

  /** 嘗試移動到指定位置；失敗時，所有人都會留在原位 */
  tryMove(u: UnitState, to: Vec2, mode: YieldMode): boolean {
    const undo: { unit: UnitState; pos: Vec2; yielded: number }[] = [];
    if (this.place(u, to, mode, 0, undo)) return true;
    for (let i = undo.length - 1; i >= 0; i--) {
      const { unit, pos, yielded } = undo[i]!;
      unit.pos = pos;
      unit.yielded = yielded;
    }
    return false;
  }

  private canYield(by: UnitState, other: UnitState, mode: YieldMode): boolean {
    if (mode === 'none' || other.team !== by.team || other.braced || other.action) return false;
    return mode === 'all' || other.target === null;
  }

  private place(u: UnitState, to: Vec2, mode: YieldMode, depth: number, undo: { unit: UnitState; pos: Vec2; yielded: number }[]): boolean {
    // 不能從格子的對角縫隙滑進不相連的區域，否則會出不來；不能走的位置編號是 -1
    const area = this.grid.componentAt(to.x, to.y);
    if (area < 0 || area !== this.grid.componentAt(u.pos.x, u.pos.y)) return false;
    const blocking: UnitState[] = [];
    for (const o of this.index.near(to.x, to.y, u.def.radius + MAX_BODY_RADIUS)) {
      if (o === u) continue;
      const min = u.def.radius + o.def.radius;
      const d2 = (o.pos.x - to.x) ** 2 + (o.pos.y - to.y) ** 2;
      if (d2 >= (min - EPS) ** 2) continue;
      // 這次已經移動過的人不能再移動，否則剛排好的位置又會重疊
      if (depth >= MAX_DEPTH || !this.canYield(u, o, mode) || undo.some((e) => e.unit === o)) return false;
      blocking.push(o);
    }
    undo.push({ unit: u, pos: u.pos, yielded: u.yielded });
    u.pos = to;
    return blocking.every((o) => this.makeRoom(u, o, mode, depth, undo));
  }

  /** 請 other 讓開，直到不再碰到 u */
  private makeRoom(u: UnitState, other: UnitState, mode: YieldMode, depth: number, undo: { unit: UnitState; pos: Vec2; yielded: number }[]): boolean {
    const min = u.def.radius + other.def.radius;
    const dx = other.pos.x - u.pos.x;
    const dy = other.pos.y - u.pos.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    // 前面的人讓開時，可能已經順便解決了
    if (d >= min - EPS) return true;
    // 完全重合時，依編號決定固定的方向
    const angle = d > EPS ? Math.atan2(dy, dx) : (other.id % 8) * (Math.PI / 4);
    for (const turn of YIELD_TURNS) {
      const a = angle + turn;
      const to = { x: u.pos.x + Math.cos(a) * (min + EPS), y: u.pos.y + Math.sin(a) * (min + EPS) };
      const moved = Math.sqrt((to.x - other.pos.x) ** 2 + (to.y - other.pos.y) ** 2);
      if (other.yielded + moved > BODY_RULES.maxYieldPerTick) continue;
      const mark = undo.length;
      const before = other.yielded;
      if (this.place(other, to, mode, depth + 1, undo)) {
        other.yielded = before + moved;
        return true;
      }
      while (undo.length > mark) {
        const { unit, pos, yielded } = undo.pop()!;
        unit.pos = pos;
        unit.yielded = yielded;
      }
    }
    return false;
  }
}
