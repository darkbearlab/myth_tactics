import type { ZoneKind } from '../data/zones';
import type { Team } from '../data/units';
import type { SimEvent } from '../events';
import type { Vec2, Vec3 } from '../math';
import type { NavGrid } from '../nav/grid';
import type { Rng } from '../rng';
import type { SpatialIndex } from '../spatial';
import type { TerrainQuery } from '../terrain/heightfield';
import type { Obstacle } from '../terrain/mapData';
import type { UnitState } from '../unit';

/** 戰鬥模組需要的資料；由 Battle 提供，避免各模組互相引用 */
export interface CombatWorld {
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  readonly grid: NavGrid;
  readonly index: SpatialIndex;
  readonly rng: Rng;
  readonly tick: number;
  /** 在場的單位，依編號排序 */
  readonly active: readonly UnitState[];
  /** 只會找到在場的單位 */
  find(id: number): UnitState | undefined;
  emit(e: SimEvent): void;
  /** u 這一組知不知道敵人 e 在哪裡（SPEC §3.6）；沒有開啟視野時一律知道 */
  knows(u: UnitState, e: UnitState): boolean;
  /** 放出一塊暫時的地面效果（SPEC §20） */
  addZone(kind: ZoneKind, center: Vec2, radius: number, ownerId: number, team: Team): void;
  /** 門還關著時，門上離 from 最近的點（SPEC §22）；門已經開了、破了或不存在時是 null */
  doorPoint(door: string, from: Vec2): Vec2 | null;
  /** 打門；和打人一樣在一拍的最後結算 */
  hitDoor(door: string, sourceId: number, amount: number, point: Vec3): void;
}

/** 單位身上離地 height 公尺的位置 */
export function bodyPoint(w: Pick<CombatWorld, 'terrain'>, pos: Vec2, height: number): Vec3 {
  return { x: pos.x, y: pos.y, z: w.terrain.heightAt(pos.x, pos.y) + height };
}

/** 兩人身體邊緣之間的水平距離 */
export function edgeDistance(a: UnitState, b: UnitState): number {
  return Math.sqrt((a.pos.x - b.pos.x) ** 2 + (a.pos.y - b.pos.y) ** 2) - a.def.radius - b.def.radius;
}

export function bearing(from: Vec2, to: Vec2): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}
