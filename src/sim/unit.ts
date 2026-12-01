import type { MoverDef } from './data/movement';
import type { Vec2 } from './math';

/** 外部可讀的單位狀態。高度一律用地形查詢取得，不另外儲存。 */
export interface UnitView {
  readonly id: number;
  readonly def: MoverDef;
  readonly pos: Vec2;
  readonly prevPos: Vec2;
  readonly facing: number;
  readonly prevFacing: number;
  readonly goal: Vec2 | null;
}

/** sim 內部使用的可變狀態 */
export interface UnitState extends UnitView {
  pos: Vec2;
  prevPos: Vec2;
  facing: number;
  prevFacing: number;
  goal: Vec2 | null;
}

export interface UnitSpawn {
  readonly id: number;
  readonly pos: Vec2;
  readonly facing: number;
  readonly def: MoverDef;
}

export function createUnit(s: UnitSpawn): UnitState {
  const pos = { x: s.pos.x, y: s.pos.y };
  return { id: s.id, def: s.def, pos, prevPos: pos, facing: s.facing, prevFacing: s.facing, goal: null };
}
