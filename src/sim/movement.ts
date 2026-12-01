import { DT } from './constants';
import type { Vec2 } from './math';
import { clamp, turnToward } from './math';
import type { TerrainQuery } from './terrain/heightfield';
import type { UnitState } from './unit';

/**
 * 讓一群單位維持目前的相對位置，移到新的中心。
 * 超出地圖時整群一起往內移，不會個別擠在邊界。
 */
export function groupGoals(units: readonly UnitState[], center: Vec2, terrain: TerrainQuery): Vec2[] {
  let sx = 0;
  let sy = 0;
  for (const u of units) {
    sx += u.pos.x;
    sy += u.pos.y;
  }
  const cx = sx / units.length;
  const cy = sy / units.length;
  const offsets = units.map((u) => ({ x: u.pos.x - cx, y: u.pos.y - cy }));
  const x = fitAxis(center.x, offsets.map((o) => o.x), terrain.width);
  const y = fitAxis(center.y, offsets.map((o) => o.y), terrain.height);
  // 最後再限制一次，避免浮點誤差讓單位稍微超出地圖
  return offsets.map((o) => ({ x: clamp(x + o.x, 0, terrain.width), y: clamp(y + o.y, 0, terrain.height) }));
}

function fitAxis(center: number, offsets: readonly number[], size: number): number {
  let min = Infinity;
  let max = -Infinity;
  for (const o of offsets) {
    if (o < min) min = o;
    if (o > max) max = o;
  }
  return clamp(center, -min, size - max);
}

/** 直線移動一拍；這一拍抵達時回傳 true */
export function stepStraight(u: UnitState): boolean {
  u.prevPos = u.pos;
  u.prevFacing = u.facing;
  if (!u.goal) return false;
  const dx = u.goal.x - u.pos.x;
  const dy = u.goal.y - u.pos.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const step = u.def.speed * DT;
  if (d > 0) u.facing = turnToward(u.facing, Math.atan2(dy, dx), u.def.turnRate * DT);
  if (d <= step) {
    u.pos = u.goal;
    u.goal = null;
    return true;
  }
  u.pos = { x: u.pos.x + (dx / d) * step, y: u.pos.y + (dy / d) * step };
  return false;
}
