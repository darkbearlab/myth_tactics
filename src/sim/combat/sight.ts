import type { UnitDef } from '../data/units';
import type { Vec2, Vec3 } from '../math';
import type { TerrainQuery } from '../terrain/heightfield';
import type { Obstacle } from '../terrain/mapData';
import { segmentBox } from './geometry';

interface Body {
  readonly pos: Vec2;
  readonly def: Pick<UnitDef, 'eyeHeight' | 'bodyHeight'>;
}

/** 固定的身體取樣點：眼睛和身體中央 */
function samples(b: Body, terrain: TerrainQuery): Vec3[] {
  const z = terrain.heightAt(b.pos.x, b.pos.y);
  return [b.def.eyeHeight, b.def.bodyHeight * 0.5].map((h) => ({ x: b.pos.x, y: b.pos.y, z: z + h }));
}

/** 兩點之間沒有地形或障礙物 */
export function lineClear(a: Vec3, b: Vec3, terrain: TerrainQuery, obstacles: readonly Obstacle[]): boolean {
  return terrain.raycast(a, b) === null && obstacles.every((o) => segmentBox(a, b, o) === null);
}

/**
 * 兩人之間是否有視線（SPEC §3.4）：任何一組取樣點之間沒有遮擋就有視線。
 * 一律從座標較小的一方開始檢查，所以雙向結果必定相同。
 */
export function canSee(a: Body, b: Body, terrain: TerrainQuery, obstacles: readonly Obstacle[]): boolean {
  const swap = b.pos.x < a.pos.x || (b.pos.x === a.pos.x && b.pos.y < a.pos.y);
  const from = samples(swap ? b : a, terrain);
  const to = samples(swap ? a : b, terrain);
  return from.some((p) => to.some((q) => lineClear(p, q, terrain, obstacles)));
}
