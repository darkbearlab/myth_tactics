import { SLOPE } from '../data/movement';
import { PATHING } from '../data/pathing';
import type { Vec2 } from '../math';
import type { NavGrid } from './grid';
import { CELL_OPEN, slopeFactor } from './grid';

const CELL = PATHING.cell;
const DIAG = CELL * Math.SQRT2;
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];

export type SearchStatus = 'idle' | 'running' | 'found' | 'failed';

/**
 * 可以分成多拍完成的 A*。
 * 陣列會重複使用，不必每次清空整張地圖；成本相同時，先處理先加入的格子，確保結果固定。
 */
export class PathSearch {
  status: SearchStatus = 'idle';
  /** 這次搜尋到目前為止處理了幾格 */
  expanded = 0;
  private readonly g: Float64Array;
  private readonly came: Int32Array;
  /** 等於 run 代表這次搜尋用過；closed 同理 */
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private run = 0;
  private heapNode: number[] = [];
  private heapF: number[] = [];
  private heapSeq: number[] = [];
  private seq = 0;
  private start: Vec2 = { x: 0, y: 0 };
  private goal: Vec2 = { x: 0, y: 0 };
  private startIndex = -1;
  private goalIndex = -1;
  private occupied: Uint8Array | null = null;

  constructor(private readonly grid: NavGrid) {
    const n = grid.cols * grid.rows;
    this.g = new Float64Array(n);
    this.came = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  get open(): number {
    return this.heapNode.length;
  }

  begin(start: Vec2, goal: Vec2, occupied: Uint8Array | null): void {
    this.run++;
    this.expanded = 0;
    this.seq = 0;
    this.heapNode = [];
    this.heapF = [];
    this.heapSeq = [];
    this.start = start;
    this.goal = goal;
    this.occupied = occupied;
    this.startIndex = this.grid.indexAt(start.x, start.y);
    this.goalIndex = this.grid.indexAt(goal.x, goal.y);
    const { component } = this.grid;
    const from = this.startIndex < 0 ? -1 : component[this.startIndex]!;
    const to = this.goalIndex < 0 ? -1 : component[this.goalIndex]!;
    // 不在同一個相連區域就不可能走到，不用搜尋整張地圖
    if (from < 0 || from !== to) {
      this.status = 'failed';
      return;
    }
    this.status = 'running';
    this.g[this.startIndex] = 0;
    this.came[this.startIndex] = -1;
    this.seen[this.startIndex] = this.run;
    this.push(this.startIndex, this.estimate(this.startIndex));
  }

  /** 最多處理 budget 格，回傳實際處理的格數 */
  advance(budget: number): number {
    const { grid, g, came, seen, closed, run, occupied } = this;
    const { cols, heights } = grid;
    let used = 0;
    while (this.status === 'running' && used < budget) {
      if (this.heapNode.length === 0) {
        this.status = 'failed';
        break;
      }
      const cur = this.pop();
      if (closed[cur] === run) continue;
      closed[cur] = run;
      used++;
      if (cur === this.goalIndex) {
        this.status = 'found';
        break;
      }
      const cx = cur % cols;
      const cy = (cur - cx) / cols;
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k]!;
        const ny = cy + DY[k]!;
        if (!grid.isOpenCell(nx, ny)) continue;
        // 斜走時兩側都要能走，不會切過牆角
        if (k >= 4 && (!grid.isOpenCell(nx, cy) || !grid.isOpenCell(cx, ny))) continue;
        const next = ny * cols + nx;
        if (closed[next] === run) continue;
        const d = k >= 4 ? DIAG : CELL;
        // 依實際行進方向計算坡度，所以上坡和下坡的成本不同
        let cost = g[cur]! + d / slopeFactor((heights[next]! - heights[cur]!) / d);
        if (occupied && occupied[next] !== 0) cost += d * PATHING.occupiedCostPerMeter;
        if (seen[next] === run && cost >= g[next]!) continue;
        seen[next] = run;
        g[next] = cost;
        came[next] = cur;
        this.push(next, cost + this.estimate(next));
      }
    }
    this.expanded += used;
    return used;
  }

  /** 找到路後，回傳平滑過的路徑，包含起點和終點 */
  result(): Vec2[] {
    if (this.status !== 'found') throw new Error('path not found');
    const cells: number[] = [];
    for (let i = this.goalIndex; i !== -1; i = this.came[i]!) cells.push(i);
    cells.reverse();
    const raw = [this.start, ...cells.slice(1, -1).map((i) => this.grid.center(i)), this.goal];
    return smoothPath(this.grid, raw, this.occupied);
  }

  /** 樂觀估計：一路都用最快的速度走，所以不會高估 */
  private estimate(i: number): number {
    const { cols } = this.grid;
    const dx = Math.abs((i % cols) - (this.goalIndex % cols));
    const dy = Math.abs(Math.floor(i / cols) - Math.floor(this.goalIndex / cols));
    return ((dx + dy) * CELL + (DIAG - 2 * CELL) * Math.min(dx, dy)) / SLOPE.maxFactor;
  }

  // ───────────── 最小堆積 ─────────────

  private before(a: number, b: number): boolean {
    const fa = this.heapF[a]!;
    const fb = this.heapF[b]!;
    return fa < fb || (fa === fb && this.heapSeq[a]! < this.heapSeq[b]!);
  }

  private swap(a: number, b: number): void {
    for (const h of [this.heapNode, this.heapF, this.heapSeq]) {
      const t = h[a]!;
      h[a] = h[b]!;
      h[b] = t;
    }
  }

  private push(node: number, f: number): void {
    this.heapNode.push(node);
    this.heapF.push(f);
    this.heapSeq.push(this.seq++);
    let i = this.heapNode.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.before(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }

  private pop(): number {
    const top = this.heapNode[0]!;
    this.swap(0, this.heapNode.length - 1);
    this.heapNode.pop();
    this.heapF.pop();
    this.heapSeq.pop();
    const n = this.heapNode.length;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.before(l, m)) m = l;
      if (r < n && this.before(r, m)) m = r;
      if (m === i) return top;
      this.swap(i, m);
      i = m;
    }
  }
}

/** 用同一種方式計算的整條路徑成本 */
export function pathCost(grid: NavGrid, path: readonly Vec2[], occupied: Uint8Array | null = null): number {
  let cost = 0;
  for (let i = 1; i < path.length; i++) cost += grid.segmentCost(path[i - 1]!, path[i]!, occupied);
  return cost;
}

/** 拿掉不需要的轉折。只有直線能走、而且成本不會變高時，才會改走直線。 */
export function smoothPath(grid: NavGrid, raw: readonly Vec2[], occupied: Uint8Array | null): Vec2[] {
  const first = raw[0];
  if (!first) return [];
  const total = [0];
  for (let i = 1; i < raw.length; i++) total.push(total[i - 1]! + grid.segmentCost(raw[i - 1]!, raw[i]!, occupied));
  const out = [first];
  let i = 0;
  while (i < raw.length - 1) {
    let best = i + 1;
    const last = Math.min(i + PATHING.smoothLookahead, raw.length - 1);
    for (let j = last; j > i + 1; j--) {
      if (!grid.lineWalkable(raw[i]!, raw[j]!)) continue;
      if (grid.segmentCost(raw[i]!, raw[j]!, occupied) > total[j]! - total[i]! + 1e-9) continue;
      best = j;
      break;
    }
    out.push(raw[best]!);
    i = best;
  }
  return out;
}

/** 測試用：一次算完，不限制工作量 */
export function findPathNow(grid: NavGrid, start: Vec2, goal: Vec2, occupied: Uint8Array | null = null): Vec2[] | null {
  const s = new PathSearch(grid);
  s.begin(start, goal, occupied);
  while (s.status === 'running') s.advance(1 << 20);
  return s.status === 'found' && grid.state[grid.indexAt(goal.x, goal.y)] === CELL_OPEN ? s.result() : null;
}
