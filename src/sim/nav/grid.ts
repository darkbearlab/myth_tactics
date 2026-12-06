import { SLOPE } from '../data/movement';
import { PATHING } from '../data/pathing';
import type { Vec2 } from '../math';
import { clamp } from '../math';
import type { TerrainQuery } from '../terrain/heightfield';
import type { Obstacle } from '../terrain/mapData';

/** 格子狀態：可以走、被障礙物或地圖邊界擋住、坡太陡 */
export const CELL_OPEN = 0;
export const CELL_BLOCKED = 1;
export const CELL_STEEP = 2;

const CELL = PATHING.cell;

/** 坡度對速度的影響；slope 是高度變化 ÷ 水平距離，上坡是正值 */
export function slopeFactor(slope: number): number {
  return slope >= 0
    ? Math.max(SLOPE.minFactor, 1 - SLOPE.uphillLoss * slope)
    : Math.min(SLOPE.maxFactor, 1 - SLOPE.downhillGain * slope);
}

/**
 * 尋路格。只有「整格任何一點都能站」的格子才算可以走，
 * 所以單位中心只要在可走的格子裡，就不會碰到障礙物、邊界或過陡的坡。
 */
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly state: Uint8Array;
  /** 相連區域的編號；不能走的格子是 -1 */
  readonly component: Int32Array;
  /** 格子中心的地面高度 */
  readonly heights: Float64Array;
  /** 到最近不能走的格子大約有多遠（公尺） */
  readonly clearance: Float64Array;
  /** 不算門等可以改變的障礙物時的格子狀態（SPEC §22） */
  private readonly base: Uint8Array;

  constructor(
    readonly terrain: TerrainQuery,
    obstacles: readonly Obstacle[],
    readonly radius: number,
    /** 不能進入的深水（SPEC §3.8）；沒有時一律可以 */
    private readonly deep: ((x: number, y: number) => boolean) | null = null,
  ) {
    this.cols = Math.round(terrain.width / CELL);
    this.rows = Math.round(terrain.height / CELL);
    const n = this.cols * this.rows;
    this.state = new Uint8Array(n);
    this.component = new Int32Array(n).fill(-1);
    this.heights = new Float64Array(n);
    this.clearance = new Float64Array(n);
    const minNormalZ = Math.cos((SLOPE.maxDegrees * Math.PI) / 180);
    for (let i = 0; i < n; i++) {
      const c = this.center(i);
      this.heights[i] = terrain.heightAt(c.x, c.y);
      if (this.touchesObstacle(i, obstacles) || this.touchesDeep(i)) this.state[i] = CELL_BLOCKED;
      else if (this.steepest(c) < minNormalZ) this.state[i] = CELL_STEEP;
    }
    this.base = this.state.slice();
    this.labelComponents();
    this.computeClearance();
  }

  /**
   * 換掉會改變的障礙物（關著的門，SPEC §22）：重新計算格子、相連區域和離障礙物的距離。
   * 只在門打開、關上或破掉時呼叫，結果只看障礙物，不看呼叫的時間。
   */
  setDynamic(extra: readonly Obstacle[]): void {
    for (let i = 0; i < this.state.length; i++) {
      this.state[i] = this.base[i] !== CELL_OPEN ? this.base[i]! : this.touchesBox(i, extra) ? CELL_BLOCKED : CELL_OPEN;
    }
    this.component.fill(-1);
    this.labelComponents();
    this.computeClearance();
  }

  private touchesObstacle(i: number, obstacles: readonly Obstacle[]): boolean {
    const x0 = (i % this.cols) * CELL;
    const y0 = Math.floor(i / this.cols) * CELL;
    const r = this.radius;
    if (x0 < r || y0 < r || this.terrain.width - (x0 + CELL) < r || this.terrain.height - (y0 + CELL) < r) return true;
    return this.touchesBox(i, obstacles);
  }

  private touchesBox(i: number, obstacles: readonly Obstacle[]): boolean {
    const x0 = (i % this.cols) * CELL;
    const y0 = Math.floor(i / this.cols) * CELL;
    const r = this.radius;
    return obstacles.some((o) => {
      const dx = Math.max(o.x - (x0 + CELL), 0, x0 - (o.x + o.w));
      const dy = Math.max(o.y - (y0 + CELL), 0, y0 - (o.y + o.h));
      return dx * dx + dy * dy < r * r;
    });
  }

  /** 格子周圍一個身體半徑內有深水，就不能站：檢查格子四角往外推半徑的點，以及格子中心 */
  private touchesDeep(i: number): boolean {
    if (!this.deep) return false;
    const x0 = (i % this.cols) * CELL;
    const y0 = Math.floor(i / this.cols) * CELL;
    const r = this.radius;
    for (const x of [x0 - r, x0 + CELL / 2, x0 + CELL + r]) {
      for (const y of [y0 - r, y0 + CELL / 2, y0 + CELL + r]) if (this.deep(x, y)) return true;
    }
    return false;
  }

  /** 格子可能被地形的對角線切開，所以兩側都要檢查，取較陡的一側 */
  private steepest(c: Vec2): number {
    const e = CELL / 8;
    return Math.min(this.terrain.normalAt(c.x + e, c.y - e).z, this.terrain.normalAt(c.x - e, c.y + e).z);
  }

  private labelComponents(): void {
    let label = 0;
    for (let s = 0; s < this.state.length; s++) {
      if (this.state[s] !== CELL_OPEN || this.component[s]! >= 0) continue;
      const stack = [s];
      this.component[s] = label;
      while (stack.length > 0) {
        const i = stack.pop()!;
        const x = i % this.cols;
        // 斜走時兩側也要能走，所以只看上下左右就能判斷是否相連
        const around = [x > 0 ? i - 1 : -1, x < this.cols - 1 ? i + 1 : -1, i - this.cols, i + this.cols];
        for (const j of around) {
          if (j < 0 || j >= this.state.length || this.state[j] !== CELL_OPEN || this.component[j]! >= 0) continue;
          this.component[j] = label;
          stack.push(j);
        }
      }
      label++;
    }
  }

  /** 來回各掃描一次，算出大約的距離 */
  private computeClearance(): void {
    const { cols, rows, clearance: d } = this;
    const diag = CELL * Math.SQRT2;
    for (let i = 0; i < d.length; i++) d[i] = this.state[i] === CELL_OPEN ? Infinity : 0;
    const relax = (x: number, y: number, dx: number, dy: number): void => {
      const nx = x + dx;
      const ny = y + dy;
      const outside = nx < 0 || ny < 0 || nx >= cols || ny >= rows;
      const from = outside ? 0 : d[ny * cols + nx]!;
      const i = y * cols + x;
      d[i] = Math.min(d[i]!, from + (dx !== 0 && dy !== 0 ? diag : CELL));
    };
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) for (const [dx, dy] of [[-1, 0], [-1, -1], [0, -1], [1, -1]] as const) relax(x, y, dx, dy);
    }
    for (let y = rows - 1; y >= 0; y--) {
      for (let x = cols - 1; x >= 0; x--) for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1]] as const) relax(x, y, dx, dy);
    }
  }

  /** 點所在的格子；超出地圖時是 -1 */
  indexAt(x: number, y: number): number {
    if (!this.terrain.contains(x, y)) return -1;
    const cx = Math.min(Math.floor(x / CELL), this.cols - 1);
    const cy = Math.min(Math.floor(y / CELL), this.rows - 1);
    return cy * this.cols + cx;
  }

  center(i: number): Vec2 {
    return { x: ((i % this.cols) + 0.5) * CELL, y: (Math.floor(i / this.cols) + 0.5) * CELL };
  }

  isOpenCell(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows && this.state[cy * this.cols + cx] === CELL_OPEN;
  }

  isWalkable(x: number, y: number): boolean {
    const i = this.indexAt(x, y);
    return i >= 0 && this.state[i] === CELL_OPEN;
  }

  /** 在 radius 公尺內找最近、而且屬於指定相連區域的格子中心 */
  nearestOpen(p: Vec2, component: number, radius: number): Vec2 | null {
    if (this.componentAt(p.x, p.y) === component) return p;
    const cx = Math.floor(p.x / CELL);
    const cy = Math.floor(p.y / CELL);
    let best: Vec2 | null = null;
    let bestD = radius * radius;
    for (let ring = 0; ring <= Math.ceil(radius / CELL); ring++) {
      if (best && ((ring - 1) * CELL) ** 2 > bestD) break;
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring || !this.isOpenCell(cx + dx, cy + dy)) continue;
          const i = (cy + dy) * this.cols + cx + dx;
          const c = this.center(i);
          const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
          if (d >= bestD || this.component[i] !== component) continue;
          best = c;
          bestD = d;
        }
      }
    }
    return best;
  }

  componentAt(x: number, y: number): number {
    const i = this.indexAt(x, y);
    return i < 0 ? -1 : this.component[i]!;
  }

  clearanceAt(x: number, y: number): number {
    const i = this.indexAt(x, y);
    return i < 0 ? 0 : this.clearance[i]!;
  }

  /** 沿著某個方向走的坡度（方向的長度要是 1） */
  slopeAlong(x: number, y: number, dirX: number, dirY: number): number {
    const n = this.terrain.normalAt(x, y);
    return -(n.x * dirX + n.y * dirY) / n.z;
  }

  /** 兩點之間的直線經過的格子是否全都能走；剛好穿過格角時，兩側都要能走 */
  lineWalkable(a: Vec2, b: Vec2): boolean {
    if (!this.isWalkable(a.x, a.y) || !this.isWalkable(b.x, b.y)) return false;
    const x0 = a.x / CELL;
    const y0 = a.y / CELL;
    const dx = b.x / CELL - x0;
    const dy = b.y / CELL - y0;
    let cx = Math.floor(x0);
    let cy = Math.floor(y0);
    const ex = Math.floor(b.x / CELL);
    const ey = Math.floor(b.y / CELL);
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const stepX = sx === 0 ? Infinity : Math.abs(1 / dx);
    const stepY = sy === 0 ? Infinity : Math.abs(1 / dy);
    let tx = sx === 0 ? Infinity : (sx > 0 ? cx + 1 - x0 : x0 - cx) * stepX;
    let ty = sy === 0 ? Infinity : (sy > 0 ? cy + 1 - y0 : y0 - cy) * stepY;
    const limit = Math.abs(ex - cx) + Math.abs(ey - cy) + 2;
    for (let k = 0; k < limit && (cx !== ex || cy !== ey); k++) {
      if (Math.min(tx, ty) > 1 + 1e-9) break;
      if (Math.abs(tx - ty) < 1e-9) {
        if (!this.isOpenCell(cx + sx, cy) || !this.isOpenCell(cx, cy + sy)) return false;
        cx += sx;
        cy += sy;
        tx += stepX;
        ty += stepY;
      } else if (tx < ty) {
        cx += sx;
        tx += stepX;
      } else {
        cy += sy;
        ty += stepY;
      }
      if (!this.isOpenCell(cx, cy)) return false;
    }
    return true;
  }

  /** 沿著直線從 from 走向 to，回傳最後一個能走的位置（每 0.25 m 檢查一次） */
  clampToward(from: Vec2, to: Vec2): Vec2 {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const steps = Math.ceil(Math.sqrt(dx * dx + dy * dy) / (CELL / 2));
    let last = from;
    for (let k = 1; k <= steps; k++) {
      const p = { x: from.x + (dx * k) / steps, y: from.y + (dy * k) / steps };
      if (!this.isWalkable(p.x, p.y)) break;
      last = p;
    }
    return last;
  }

  /**
   * 走完一段直線的成本（以平地速度 1 m/s 計算的秒數）。
   * occupied 標出有人站著的格子，經過時要增加成本。
   */
  segmentCost(a: Vec2, b: Vec2, occupied: Uint8Array | null): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) return 0;
    const n = Math.ceil(len / CELL);
    const d = len / n;
    let cost = 0;
    let h = this.terrain.heightAt(a.x, a.y);
    for (let k = 1; k <= n; k++) {
      const next = this.terrain.heightAt(a.x + (dx * k) / n, a.y + (dy * k) / n);
      cost += d / slopeFactor((next - h) / d);
      h = next;
      if (occupied) {
        const m = (k - 0.5) / n;
        const i = this.indexAt(a.x + dx * m, a.y + dy * m);
        if (i >= 0 && occupied[i] !== 0) cost += d * PATHING.occupiedCostPerMeter;
      }
    }
    return cost;
  }

  /** 標出圓形範圍碰到的格子；只碰到一部分也算，才不會把走不過去的縫隙當成路 */
  markDisc(out: Uint8Array, x: number, y: number, r: number): void {
    const x0 = clamp(Math.floor((x - r) / CELL), 0, this.cols - 1);
    const x1 = clamp(Math.floor((x + r) / CELL), 0, this.cols - 1);
    const y0 = clamp(Math.floor((y - r) / CELL), 0, this.rows - 1);
    const y1 = clamp(Math.floor((y + r) / CELL), 0, this.rows - 1);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const dx = Math.max(cx * CELL - x, 0, x - (cx + 1) * CELL);
        const dy = Math.max(cy * CELL - y, 0, y - (cy + 1) * CELL);
        if (dx * dx + dy * dy < r * r) out[cy * this.cols + cx] = 1;
      }
    }
  }
}
