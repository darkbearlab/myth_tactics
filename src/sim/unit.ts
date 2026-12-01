import type { Team, UnitDef } from './data/units';
import type { Vec2 } from './math';
import type { StateHasher } from './stateHash';

/** 外部可讀的單位狀態。高度一律用地形查詢取得，不另外儲存。 */
export interface UnitView {
  readonly id: number;
  readonly team: Team;
  readonly def: UnitDef;
  readonly pos: Vec2;
  readonly prevPos: Vec2;
  readonly facing: number;
  readonly prevFacing: number;
  /** 這一拍要走去的位置；null 代表不移動 */
  readonly target: Vec2 | null;
  /** 應該站的位置和面向 */
  readonly post: Vec2;
  readonly postFacing: number;
  /** 堅守（P3 起也不會追擊） */
  readonly holding: boolean;
  /** 站穩：不會被隊友推開 */
  readonly braced: boolean;
  /** 為了繞路另外找的路徑 */
  readonly route: readonly Vec2[] | null;
  readonly groupId: number | null;
}

/** sim 內部使用的可變狀態 */
export interface UnitState extends UnitView {
  pos: Vec2;
  prevPos: Vec2;
  facing: number;
  prevFacing: number;
  target: Vec2 | null;
  post: Vec2;
  postFacing: number;
  holding: boolean;
  braced: boolean;
  route: Vec2[] | null;
  groupId: number | null;
  routeIndex: number;
  /** 路徑是為了繞過擋路的人；走完之前不改走直線 */
  routeAvoidsUnits: boolean;
  /** 維持站位和面向多久了（拍） */
  stillTicks: number;
  /** 正在走回站位 */
  returning: boolean;
  /** 被推開後，還要等多久才走回去（拍） */
  returnDelay: number;
  /** 到目標的直線走不通多久了（拍） */
  lineBlockedTicks: number;
  /** 上次檢查有沒有前進時的位置、經過的拍數，以及連續幾次沒有前進 */
  checkPos: Vec2;
  checkTicks: number;
  stuckLevel: number;
  /** 上次往哪一側閃避（1 或 -1），避免左右來回 */
  avoidSide: number;
  /** 這一拍被隊友請開多遠；每拍重新計算 */
  yielded: number;
}

export interface UnitSpawn {
  readonly id: number;
  readonly team: Team;
  readonly pos: Vec2;
  readonly facing: number;
  readonly def: UnitDef;
}

export function createUnit(s: UnitSpawn): UnitState {
  const pos = { x: s.pos.x, y: s.pos.y };
  return {
    id: s.id,
    team: s.team,
    def: s.def,
    pos,
    prevPos: pos,
    facing: s.facing,
    prevFacing: s.facing,
    target: null,
    post: pos,
    postFacing: s.facing,
    holding: false,
    braced: false,
    route: null,
    groupId: null,
    routeIndex: 0,
    routeAvoidsUnits: false,
    stillTicks: 0,
    returning: false,
    returnDelay: 0,
    lineBlockedTicks: 0,
    checkPos: pos,
    checkTicks: 0,
    stuckLevel: 0,
    avoidSide: s.id % 2 === 0 ? 1 : -1,
    yielded: 0,
  };
}

/** 尋路佇列中代表這個單位的名稱 */
export const unitOwner = (id: number): string => `u${id}`;

/** 取消個人的繞路，並重新計算是否卡住 */
export function resetTravel(u: UnitState): void {
  u.route = null;
  u.routeIndex = 0;
  u.routeAvoidsUnits = false;
  u.lineBlockedTicks = 0;
  u.checkPos = u.pos;
  u.checkTicks = 0;
  u.stuckLevel = 0;
}

/** 以目前位置為站位，停止移動 */
export function standHere(u: UnitState): void {
  u.target = null;
  u.post = u.pos;
  u.postFacing = u.facing;
  u.returning = false;
  u.returnDelay = 0;
  resetTravel(u);
}

export function hashUnit(h: StateHasher, u: UnitState): void {
  const point = (p: Vec2 | null): void => {
    h.bool(p !== null);
    if (p) h.num(p.x).num(p.y);
  };
  h.num(u.id).str(u.team).str(u.def.kind).num(u.facing).num(u.prevFacing).num(u.postFacing);
  for (const p of [u.pos, u.prevPos, u.target, u.post, u.checkPos]) point(p);
  h.bool(u.holding).bool(u.braced).bool(u.returning).bool(u.routeAvoidsUnits).num(u.groupId ?? -1);
  h.num(u.stillTicks).num(u.returnDelay).num(u.lineBlockedTicks).num(u.checkTicks).num(u.stuckLevel).num(u.avoidSide).num(u.yielded);
  h.num(u.routeIndex).num(u.route ? u.route.length : -1);
  for (const p of u.route ?? []) point(p);
}
