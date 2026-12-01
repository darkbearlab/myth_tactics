import type { Vec3 } from '../math';
import type { Obstacle } from '../terrain/mapData';

/**
 * 線段第一次碰到長方體障礙物的位置（0～1）；沒碰到就回傳 null。
 * 起點已經在裡面時回傳 0。
 */
export function segmentBox(a: Vec3, b: Vec3, o: Obstacle): number | null {
  // 大部分障礙物都在線段範圍外，先快速排除。這裡會大量呼叫，所以不建立暫時的陣列。
  if (Math.max(a.x, b.x) < o.x || Math.min(a.x, b.x) > o.x + o.w || Math.max(a.y, b.y) < o.y || Math.min(a.y, b.y) > o.y + o.h) return null;
  let t0 = 0;
  let t1 = 1;
  for (let axis = 0; axis < 3; axis++) {
    const p = axis === 0 ? a.x : axis === 1 ? a.y : a.z;
    const d = axis === 0 ? b.x - a.x : axis === 1 ? b.y - a.y : b.z - a.z;
    const min = axis === 0 ? o.x : axis === 1 ? o.y : o.bottom;
    const max = axis === 0 ? o.x + o.w : axis === 1 ? o.y + o.h : o.top;
    if (d === 0) {
      if (p < min || p > max) return null;
      continue;
    }
    const u = (min - p) / d;
    const v = (max - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return null;
  }
  return t0;
}

/** 線段第一次進入球體的位置；起點在裡面時回傳 0 */
function segmentSphere(a: Vec3, d: Vec3, cx: number, cy: number, cz: number, r: number): number | null {
  const ox = a.x - cx;
  const oy = a.y - cy;
  const oz = a.z - cz;
  return firstRoot(
    d.x * d.x + d.y * d.y + d.z * d.z,
    ox * d.x + oy * d.y + oz * d.z,
    ox * ox + oy * oy + oz * oz - r * r,
  );
}

/** 解 A·t² + 2B·t + C = 0，回傳 0～1 之間的進入點；C ≤ 0 代表起點在裡面 */
function firstRoot(A: number, B: number, C: number): number | null {
  if (C <= 0) return 0;
  if (A === 0 || B >= 0) return null;
  const disc = B * B - A * C;
  if (disc < 0) return null;
  const t = (-B - Math.sqrt(disc)) / A;
  return t <= 1 ? t : null;
}

/** 直立的膠囊；foot 是腳底中心 */
export interface Capsule {
  readonly foot: Vec3;
  readonly radius: number;
  readonly height: number;
}

/** 比較早碰到的位置；null 代表沒碰到 */
function earlier(p: number | null, q: number | null): number | null {
  return q !== null && (p === null || q < p) ? q : p;
}

/** 線段第一次碰到直立膠囊的位置（0～1）；沒碰到就回傳 null */
export function segmentCapsule(a: Vec3, b: Vec3, c: Capsule): number | null {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const low = c.foot.z + c.radius;
  const high = Math.max(low, c.foot.z + c.height - c.radius);
  let best: number | null = null;
  // 中間的圓柱；碰撞點要在上下兩個半球之間
  const ox = a.x - c.foot.x;
  const oy = a.y - c.foot.y;
  const t = firstRoot(d.x * d.x + d.y * d.y, ox * d.x + oy * d.y, ox * ox + oy * oy - c.radius * c.radius);
  if (t !== null) {
    const z = a.z + d.z * t;
    if (z >= low && z <= high) best = t;
  }
  best = earlier(best, segmentSphere(a, d, c.foot.x, c.foot.y, low, c.radius));
  return earlier(best, segmentSphere(a, d, c.foot.x, c.foot.y, high, c.radius));
}

/** 線段離直立膠囊表面最近的距離；0 代表會碰到。先找水平最近點，再計入高度差。 */
export function segmentCapsuleGap(a: Vec3, b: Vec3, c: Capsule): number {
  if (segmentCapsule(a, b, c) !== null) return 0;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((c.foot.x - a.x) * dx + (c.foot.y - a.y) * dy) / len2)) : 0;
  const z = a.z + (b.z - a.z) * t;
  const low = c.foot.z + c.radius;
  const high = Math.max(low, c.foot.z + c.height - c.radius);
  const gapZ = z < low ? low - z : z > high ? z - high : 0;
  const px = a.x + dx * t - c.foot.x;
  const py = a.y + dy * t - c.foot.y;
  return Math.max(0, Math.sqrt(px * px + py * py + gapZ * gapZ) - c.radius);
}
