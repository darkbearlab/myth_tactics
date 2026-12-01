import type { Vec2 } from '../sim/math';
import type { ScreenBox } from './controls';

/** 單位在畫面上的位置（像素） */
export interface ScreenUnit {
  readonly id: number;
  readonly foot: Vec2;
  readonly head: Vec2;
}

/** 點選時至少容許這麼多誤差（像素） */
const MIN_REACH = 8;
/** 身體寬度約是身高的這個比例 */
const BODY_RATIO = 0.3;

/** 點到的單位；重疊時選最接近的，距離相同時選編號較小的 */
export function unitAt(units: readonly ScreenUnit[], p: Vec2): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  for (const u of units) {
    const dx = u.head.x - u.foot.x;
    const dy = u.head.y - u.foot.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - u.foot.x) * dx + (p.y - u.foot.y) * dy) / len2)) : 0;
    const d = Math.hypot(u.foot.x + dx * t - p.x, u.foot.y + dy * t - p.y);
    if (d > Math.max(MIN_REACH, Math.sqrt(len2) * BODY_RATIO) || d >= bestD) continue;
    best = u.id;
    bestD = d;
  }
  return best;
}

/** 身體中心在範圍內的單位 */
export function unitsInBox(units: readonly ScreenUnit[], box: ScreenBox): number[] {
  return units
    .filter((u) => {
      const x = (u.foot.x + u.head.x) / 2;
      const y = (u.foot.y + u.head.y) / 2;
      return x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
    })
    .map((u) => u.id);
}
