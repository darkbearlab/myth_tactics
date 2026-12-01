import type { Vec2 } from '../math';

/** 可以用「從起點走了多遠」查詢位置的路徑 */
export class RouteLine {
  readonly points: readonly Vec2[];
  readonly length: number;
  private readonly at: number[] = [0];

  constructor(points: readonly Vec2[]) {
    if (points.length === 0) throw new RangeError('empty route');
    this.points = points;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      this.at.push(this.at[i - 1]! + Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2));
    }
    this.length = this.at[this.at.length - 1]!;
  }

  private segment(s: number): number {
    let i = 1;
    while (i < this.at.length - 1 && this.at[i]! < s) i++;
    return i;
  }

  /** 走了 s 公尺後的位置；超出範圍時，使用最近的端點 */
  pointAt(s: number): Vec2 {
    if (this.points.length === 1 || s <= 0) return this.points[0]!;
    if (s >= this.length) return this.points[this.points.length - 1]!;
    const i = this.segment(s);
    const a = this.points[i - 1]!;
    const b = this.points[i]!;
    const len = this.at[i]! - this.at[i - 1]!;
    const t = len > 0 ? (s - this.at[i - 1]!) / len : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /** 該處的前進方向 */
  headingAt(s: number): number {
    if (this.points.length === 1) return 0;
    const i = this.segment(Math.max(0, Math.min(s, this.length)));
    const a = this.points[i - 1]!;
    const b = this.points[i]!;
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  /** 路徑上離 p 最近的位置，用走了多遠表示 */
  project(p: Vec2): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1]!;
      const b = this.points[i]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
      const d = (a.x + dx * t - p.x) ** 2 + (a.y + dy * t - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = this.at[i - 1]! + Math.sqrt(len2) * t;
      }
    }
    return best;
  }
}
