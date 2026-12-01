/** 地面座標：x 往東、y 往北，單位是公尺。 */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** 空間座標：z 是高度，單位是公尺。 */
export interface Vec3 extends Vec2 {
  readonly z: number;
}

const TWO_PI = Math.PI * 2;

/** 把角度換到 (-π, π] */
export function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r <= -Math.PI) r += TWO_PI;
  else if (r > Math.PI) r -= TWO_PI;
  return r;
}

/** 從 from 轉向 to，最多轉 maxStep；走較短的那一邊 */
export function turnToward(from: number, to: number, maxStep: number): number {
  const diff = wrapAngle(to - from);
  if (Math.abs(diff) <= maxStep) return wrapAngle(to);
  return wrapAngle(from + Math.sign(diff) * maxStep);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
