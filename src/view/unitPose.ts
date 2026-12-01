import type { Vec3 } from '../sim/math';
import { wrapAngle } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { UnitView } from '../sim/unit';

export interface UnitPose {
  readonly foot: Vec3;
  readonly facing: number;
}

/**
 * 兩拍之間的畫面位置。x、y 用插值，高度則重新查詢地形。
 * 如果直接插值高度，經過三角形折線時腳會浮空或陷進地面。
 */
export function unitPose(u: UnitView, terrain: TerrainQuery, alpha: number): UnitPose {
  const x = u.prevPos.x + (u.pos.x - u.prevPos.x) * alpha;
  const y = u.prevPos.y + (u.pos.y - u.prevPos.y) * alpha;
  return {
    foot: { x, y, z: terrain.heightAt(x, y) },
    facing: u.prevFacing + wrapAngle(u.facing - u.prevFacing) * alpha,
  };
}
