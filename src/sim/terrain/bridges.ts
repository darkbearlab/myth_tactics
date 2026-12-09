import type { Vec3 } from '../math';
import { BRIDGE_DECK } from '../data/surface';
import type { TerrainHit, TerrainQuery, TriangleIndices } from './heightfield';
import type { Surface } from './mapData';

/** 橋面的一塊：從 a 到 b 的長方形，上緣的高度從 za 直線變到 zb */
export interface DeckPiece {
  readonly a: readonly [number, number];
  readonly b: readonly [number, number];
  readonly width: number;
  readonly za: number;
  readonly zb: number;
}

const EPS = 1e-9;

/**
 * 把每一座橋切成幾塊平面：中間是平的，兩端斜下來接回地面。
 * 高度只看原本的地形，結果只由地圖決定。
 */
export function deckPieces(surfaces: readonly Surface[], ground: TerrainQuery): DeckPiece[] {
  const out: DeckPiece[] = [];
  for (const s of surfaces) {
    if (s.kind !== 'bridge' || !('path' in s) || s.path.length < 2) continue;
    const path = s.path;
    const starts: number[] = [0];
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1]!;
      const [bx, by] = path[i]!;
      starts.push(starts[i - 1]! + Math.hypot(bx - ax, by - ay));
    }
    const total = starts[starts.length - 1]!;
    if (total <= EPS) continue;
    const flat = highestGround(path, s.width, ground) + BRIDGE_DECK.lift;
    const g0 = ground.heightAt(path[0]![0], path[0]![1]);
    const gEnd = ground.heightAt(path[path.length - 1]![0], path[path.length - 1]![1]);
    const ramp = BRIDGE_DECK.ramp;
    const up = (flat - g0) / ramp;
    const down = (flat - gEnd) / ramp;
    const top = (d: number): number => Math.min(flat, g0 + up * d, gEnd + down * (total - d));
    // 橋面高度是三條直線取最小，只會在這些位置轉折
    const breaks = [...starts, ramp, total - ramp];
    if (up + down > EPS) breaks.push((gEnd + down * total - g0) / (up + down));
    const cuts = [...new Set(breaks.filter((d) => d >= 0 && d <= total))].sort((p, q) => p - q);
    for (let k = 1; k < cuts.length; k++) {
      const d0 = cuts[k - 1]!;
      const d1 = cuts[k]!;
      if (d1 - d0 <= 1e-6) continue;
      const mid = (d0 + d1) / 2;
      let i = 1;
      while (i < path.length - 1 && starts[i]! < mid) i++;
      out.push({ a: pointAt(path, starts, i, d0), b: pointAt(path, starts, i, d1), width: s.width, za: top(d0), zb: top(d1) });
    }
  }
  return out;
}

type Path = readonly (readonly [number, number])[];

function pointAt(path: Path, starts: readonly number[], i: number, d: number): [number, number] {
  const [ax, ay] = path[i - 1]!;
  const [bx, by] = path[i]!;
  const length = starts[i]! - starts[i - 1]!;
  const f = length <= EPS ? 0 : (d - starts[i - 1]!) / length;
  return [ax + (bx - ax) * f, ay + (by - ay) * f];
}

/** 橋下（整個橋面範圍）最高的地面 */
function highestGround(path: Path, width: number, ground: TerrainQuery): number {
  const step = BRIDGE_DECK.sampleStep;
  let best = -Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1]!;
    const [bx, by] = path[i]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (length <= EPS) continue;
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const along = Math.max(1, Math.ceil(length / step));
    const across = Math.max(1, Math.ceil(width / step));
    for (let p = 0; p <= along; p++) {
      for (let q = 0; q <= across; q++) {
        const s = (length * p) / along;
        const c = -width / 2 + (width * q) / across;
        best = Math.max(best, ground.heightAt(ax + ux * s - uy * c, ay + uy * s + ux * c));
      }
    }
  }
  return best;
}

interface Piece {
  readonly ax: number;
  readonly ay: number;
  readonly ux: number;
  readonly uy: number;
  readonly length: number;
  readonly half: number;
  readonly za: number;
  /** 沿著橋走每公尺升高多少 */
  readonly k: number;
  readonly normal: Vec3;
}

function prepare(p: DeckPiece): Piece {
  const length = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
  const ux = (p.b[0] - p.a[0]) / length;
  const uy = (p.b[1] - p.a[1]) / length;
  const k = (p.zb - p.za) / length;
  const n = Math.hypot(k, 1);
  return { ax: p.a[0], ay: p.a[1], ux, uy, length, half: p.width / 2, za: p.za, k, normal: { x: k === 0 ? 0 : (-k * ux) / n, y: k === 0 ? 0 : (-k * uy) / n, z: 1 / n } };
}

/** 這一點在這塊橋面上時，橋面上緣的高度；不在上面是 null */
function topOf(p: Piece, x: number, y: number): number | null {
  const rx = x - p.ax;
  const ry = y - p.ay;
  const along = rx * p.ux + ry * p.uy;
  const across = rx * -p.uy + ry * p.ux;
  if (along < -EPS || along > p.length + EPS || Math.abs(across) > p.half + EPS) return null;
  return p.za + p.k * Math.min(Math.max(along, 0), p.length);
}

/**
 * 加上橋面的地形（SPEC §3.8）：在橋上時，橋面就是地面。
 * 高度、法線和線段碰撞都照橋面算；橋面底下到地面之間是實心的，所以箭和視線穿不過橋。
 * 規則和畫面用同一份，畫面另外用 bareGround 取得原本的地形來畫地面本身。
 */
export class BridgedTerrain implements TerrainQuery {
  private readonly prepared: readonly Piece[];

  constructor(
    readonly ground: TerrainQuery,
    readonly pieces: readonly DeckPiece[],
  ) {
    this.prepared = pieces.map(prepare);
  }

  get width(): number {
    return this.ground.width;
  }

  get height(): number {
    return this.ground.height;
  }

  get vertexCount(): number {
    return this.ground.vertexCount;
  }

  contains(x: number, y: number): boolean {
    return this.ground.contains(x, y);
  }

  /** 蓋住這一點、而且最高的那塊橋面 */
  private deckAt(x: number, y: number): { top: number; piece: Piece } | null {
    let best: { top: number; piece: Piece } | null = null;
    for (const piece of this.prepared) {
      const top = topOf(piece, x, y);
      if (top !== null && (best === null || top > best.top)) best = { top, piece };
    }
    return best;
  }

  heightAt(x: number, y: number): number {
    const ground = this.ground.heightAt(x, y);
    const deck = this.deckAt(x, y);
    return deck !== null && deck.top > ground ? deck.top : ground;
  }

  normalAt(x: number, y: number): Vec3 {
    const deck = this.deckAt(x, y);
    return deck !== null && deck.top > this.ground.heightAt(x, y) ? deck.piece.normal : this.ground.normalAt(x, y);
  }

  vertexAt(index: number): Vec3 {
    return this.ground.vertexAt(index);
  }

  trianglesOfCell(cx: number, cy: number): readonly [TriangleIndices, TriangleIndices] {
    return this.ground.trianglesOfCell(cx, cy);
  }

  raycast(from: Vec3, to: Vec3): TerrainHit | null {
    let hit = this.ground.raycast(from, to);
    for (const p of this.prepared) {
      const t = this.hitPiece(p, from, to, hit ? hit.t : 1);
      if (t === null) continue;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const top = topOf(p, x, y);
      // 那裡的地面比橋面高時，碰到的是地面，交給地形的結果
      if (top === null || top <= this.ground.heightAt(x, y)) continue;
      hit = { t, point: { x, y, z: from.z + (to.z - from.z) * t }, normal: p.normal };
    }
    return hit;
  }

  /** 線段第一次碰到這塊橋（上緣或側面）的位置；超過 limit 就不算 */
  private hitPiece(p: Piece, from: Vec3, to: Vec3, limit: number): number | null {
    const rx = from.x - p.ax;
    const ry = from.y - p.ay;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    let t0 = 0;
    let t1 = Math.min(1, limit);
    // 先把線段剪到橋面的長方形裡
    const slabs: [number, number, number, number][] = [
      [rx * p.ux + ry * p.uy, dx * p.ux + dy * p.uy, 0, p.length],
      [rx * -p.uy + ry * p.ux, dx * -p.uy + dy * p.ux, -p.half, p.half],
    ];
    for (const [start, rate, lo, hi] of slabs) {
      if (Math.abs(rate) < EPS) {
        if (start < lo || start > hi) return null;
        continue;
      }
      const ta = (lo - start) / rate;
      const tb = (hi - start) / rate;
      t0 = Math.max(t0, Math.min(ta, tb));
      t1 = Math.min(t1, Math.max(ta, tb));
      if (t0 > t1) return null;
    }
    const along0 = slabs[0]![0];
    const alongRate = slabs[0]![1];
    const above = (t: number): number => from.z + (to.z - from.z) * t - (p.za + p.k * (along0 + alongRate * t));
    const f0 = above(t0);
    if (f0 <= 0) return t0;
    const f1 = above(t1);
    if (f1 > 0) return null;
    return t0 + ((t1 - t0) * f0) / (f0 - f1);
  }
}

/** 戰鬥用的地形：有橋時加上橋面，沒有橋時就是原本的地形 */
export function withBridges(terrain: TerrainQuery, surfaces: readonly Surface[]): TerrainQuery {
  if (terrain instanceof BridgedTerrain) return terrain;
  const pieces = deckPieces(surfaces, terrain);
  return pieces.length === 0 ? terrain : new BridgedTerrain(terrain, pieces);
}

/** 不含橋面的地形，畫地面本身、植物和地表時用 */
export function bareGround(terrain: TerrainQuery): TerrainQuery {
  return terrain instanceof BridgedTerrain ? terrain.ground : terrain;
}

/** 這份地形上的橋面，畫橋的木板用 */
export function bridgeDecks(terrain: TerrainQuery): readonly DeckPiece[] {
  return terrain instanceof BridgedTerrain ? terrain.pieces : [];
}
