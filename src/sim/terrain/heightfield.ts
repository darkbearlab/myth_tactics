import type { Vec2, Vec3 } from '../math';
import { clamp } from '../math';
import type { MapData } from './mapData';

/** 高度點的索引，三個一組，從上方看是逆時針 */
export type TriangleIndices = readonly [number, number, number];

export interface TerrainHit {
  /** 在線段上的位置：0 是起點，1 是終點 */
  readonly t: number;
  readonly point: Vec3;
  readonly normal: Vec3;
}

/** 外部（畫面、輸入）可用的唯讀地形查詢 */
export interface TerrainQuery {
  readonly width: number;
  readonly height: number;
  readonly vertexCount: number;
  contains(x: number, y: number): boolean;
  heightAt(x: number, y: number): number;
  normalAt(x: number, y: number): Vec3;
  vertexAt(index: number): Vec3;
  trianglesOfCell(cx: number, cy: number): readonly [TriangleIndices, TriangleIndices];
  raycast(from: Vec3, to: Vec3): TerrainHit | null;
}

/**
 * 地形表面的唯一來源（SPEC §3.2）。
 * 每個 1 m 方格都從西南角連到東北角，切成兩個三角形：
 *   下三角＝西南、東南、東北；上三角＝西南、東北、西北。
 * 高度、法線、線段碰撞和畫面模型都使用這種切法。
 */
export class Heightfield implements TerrainQuery {
  readonly width: number;
  readonly height: number;
  private readonly cols: number;
  private readonly h: Float64Array;

  constructor(map: MapData) {
    this.width = map.width;
    this.height = map.height;
    this.cols = map.width + 1;
    this.h = Float64Array.from(map.heights);
  }

  get vertexCount(): number {
    return this.h.length;
  }

  contains(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x <= this.width && y <= this.height;
  }

  private index(ix: number, iy: number): number {
    return iy * this.cols + ix;
  }

  /** 點所在方格和格內位置（0～1）；地圖外的點會移到最近的邊界 */
  private locate(x: number, y: number): { cx: number; cy: number; u: number; v: number } {
    const px = clamp(x, 0, this.width);
    const py = clamp(y, 0, this.height);
    const cx = Math.min(Math.floor(px), this.width - 1);
    const cy = Math.min(Math.floor(py), this.height - 1);
    return { cx, cy, u: px - cx, v: py - cy };
  }

  private corners(cx: number, cy: number): { sw: number; se: number; ne: number; nw: number } {
    return {
      sw: this.h[this.index(cx, cy)]!,
      se: this.h[this.index(cx + 1, cy)]!,
      ne: this.h[this.index(cx + 1, cy + 1)]!,
      nw: this.h[this.index(cx, cy + 1)]!,
    };
  }

  /** 該點所在三角形往東和往北的斜率 */
  private gradient(x: number, y: number): Vec2 {
    const { cx, cy, u, v } = this.locate(x, y);
    const c = this.corners(cx, cy);
    return u >= v ? { x: c.se - c.sw, y: c.ne - c.se } : { x: c.ne - c.nw, y: c.nw - c.sw };
  }

  heightAt(x: number, y: number): number {
    const { cx, cy, u, v } = this.locate(x, y);
    const c = this.corners(cx, cy);
    return u >= v ? c.sw + u * (c.se - c.sw) + v * (c.ne - c.se) : c.sw + v * (c.nw - c.sw) + u * (c.ne - c.nw);
  }

  /** 朝上的單位法線。剛好在對角線上時，使用下三角的法線。 */
  normalAt(x: number, y: number): Vec3 {
    const g = this.gradient(x, y);
    const len = Math.sqrt(g.x * g.x + g.y * g.y + 1);
    return { x: -g.x / len, y: -g.y / len, z: 1 / len };
  }

  /** 每個高度點的位置；畫面用它建立模型 */
  vertexAt(index: number): Vec3 {
    const z = this.h[index];
    if (z === undefined) throw new RangeError(`vertex ${index}`);
    return { x: index % this.cols, y: Math.floor(index / this.cols), z };
  }

  /** 一格的兩個三角形；畫面和測試都從這裡取得切法 */
  trianglesOfCell(cx: number, cy: number): readonly [TriangleIndices, TriangleIndices] {
    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) throw new RangeError(`cell ${cx},${cy}`);
    const sw = this.index(cx, cy);
    const se = this.index(cx + 1, cy);
    const ne = this.index(cx + 1, cy + 1);
    const nw = this.index(cx, cy + 1);
    return [
      [sw, se, ne],
      [sw, ne, nw],
    ];
  }

  /**
   * 線段第一次從上方碰到地形的位置；沒碰到就回傳 null。
   *
   * 沿線每次跨過格線或對角線，就切成一小段。每一小段都只在同一個三角形上方，
   * 「線的高度減地面高度」會呈直線變化，只要比較兩端就能找到碰撞點，
   * 不會從三角形的接縫漏過去。
   *
   * 起點在地圖內的地面下：立刻算碰到。
   * 從地圖側面的地面下進入：先忽略，直到線段回到地面上方。
   */
  raycast(from: Vec3, to: Vec3): TerrainHit | null {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const range = this.clip(from, dx, dy);
    if (!range) return null;

    const ts = [range.t0, range.t1];
    addCrossings(ts, from.x, dx, range.t0, range.t1);
    addCrossings(ts, from.y, dy, range.t0, range.t1);
    addCrossings(ts, from.x - from.y, dx - dy, range.t0, range.t1);
    ts.sort((p, q) => p - q);

    let prevT = range.t0;
    let prev = from.z + dz * prevT - this.heightAt(from.x + dx * prevT, from.y + dy * prevT);
    if (prev < 0 && this.contains(from.x, from.y)) return this.hitAt(from, dx, dy, prevT);
    for (const t of ts) {
      if (t <= prevT) continue;
      const cur = from.z + dz * t - this.heightAt(from.x + dx * t, from.y + dy * t);
      if ((prev > 0 && cur <= 0) || (prev === 0 && cur < 0)) {
        return this.hitAt(from, dx, dy, prevT + (t - prevT) * (prev / (prev - cur)));
      }
      prevT = t;
      prev = cur;
    }
    return null;
  }

  private hitAt(from: Vec3, dx: number, dy: number, t: number): TerrainHit {
    const x = clamp(from.x + dx * t, 0, this.width);
    const y = clamp(from.y + dy * t, 0, this.height);
    return { t, point: { x, y, z: this.heightAt(x, y) }, normal: this.normalAt(x, y) };
  }

  /** 線段落在地圖範圍內的部分 */
  private clip(from: Vec3, dx: number, dy: number): { t0: number; t1: number } | null {
    let t0 = 0;
    let t1 = 1;
    const axes = [
      [from.x, dx, this.width],
      [from.y, dy, this.height],
    ] as const;
    for (const [p, d, max] of axes) {
      if (d === 0) {
        if (p < 0 || p > max) return null;
        continue;
      }
      const a = (0 - p) / d;
      const b = (max - p) / d;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    return t0 <= t1 ? { t0, t1 } : null;
  }
}

/** 加入 p + d·t 經過整數時的所有 t（只取 t0 和 t1 之間） */
function addCrossings(out: number[], p: number, d: number, t0: number, t1: number): void {
  if (d === 0) return;
  const a = p + d * t0;
  const b = p + d * t1;
  const last = Math.floor(Math.max(a, b));
  for (let k = Math.ceil(Math.min(a, b)); k <= last; k++) {
    const t = (k - p) / d;
    if (t > t0 && t < t1) out.push(t);
  }
}
