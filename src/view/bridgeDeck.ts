import type { Vec3 } from '../sim/math';
import type { TerrainHit, TerrainQuery, TriangleIndices } from '../sim/terrain/heightfield';
import type { Surface } from '../sim/terrain/mapData';

/** 橋面木板比兩端和中間最高的地面高多少（中心）和厚度（公尺）；只是外觀 */
export const DECK = { lift: 0.25, thickness: 0.3 } as const;

export interface DeckSegment {
  readonly a: readonly [number, number];
  readonly b: readonly [number, number];
  readonly width: number;
  /** 木板中心的高度 */
  readonly z: number;
}

/** 每一段橋畫成一塊木板，高度取兩端和中間最高的地面再往上一點 */
export function deckSegments(surfaces: readonly Surface[], terrain: TerrainQuery): DeckSegment[] {
  const out: DeckSegment[] = [];
  for (const s of surfaces) {
    if (s.kind !== 'bridge' || !('path' in s)) continue;
    for (let i = 1; i < s.path.length; i++) {
      const [ax, ay] = s.path[i - 1]!;
      const [bx, by] = s.path[i]!;
      const z = Math.max(terrain.heightAt(ax, ay), terrain.heightAt(bx, by), terrain.heightAt((ax + bx) / 2, (ay + by) / 2)) + DECK.lift;
      out.push({ a: [ax, ay], b: [bx, by], width: s.width, z });
    }
  }
  return out;
}

/** 這一點在木板上時，木板上緣的高度；不在任何木板上是 null */
function deckTop(segments: readonly DeckSegment[], x: number, y: number): number | null {
  let top: number | null = null;
  for (const s of segments) {
    const dx = s.b[0] - s.a[0];
    const dy = s.b[1] - s.a[1];
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const along = ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / length;
    const across = Math.abs((x - s.a[0]) * dy - (y - s.a[1]) * dx) / length;
    if (along < 0 || along > length || across > s.width / 2) continue;
    const z = s.z + DECK.thickness / 2;
    top = top === null ? z : Math.max(top, z);
  }
  return top;
}

const UP: Vec3 = { x: 0, y: 0, z: 1 };

/**
 * 畫面用的地形：在橋上時高度是橋面，人、血跡、選取圈、陣型預覽和路線都站在木板上，滑鼠也點得到橋面。
 * 只是外觀；規則仍只看原本的地形（SPEC §3.8）。
 */
export class DeckedTerrain implements TerrainQuery {
  constructor(
    private readonly terrain: TerrainQuery,
    private readonly segments: readonly DeckSegment[],
  ) {}

  get width(): number {
    return this.terrain.width;
  }

  get height(): number {
    return this.terrain.height;
  }

  get vertexCount(): number {
    return this.terrain.vertexCount;
  }

  contains(x: number, y: number): boolean {
    return this.terrain.contains(x, y);
  }

  heightAt(x: number, y: number): number {
    const ground = this.terrain.heightAt(x, y);
    const top = deckTop(this.segments, x, y);
    return top !== null && top > ground ? top : ground;
  }

  normalAt(x: number, y: number): Vec3 {
    const top = deckTop(this.segments, x, y);
    return top !== null && top > this.terrain.heightAt(x, y) ? UP : this.terrain.normalAt(x, y);
  }

  vertexAt(index: number): Vec3 {
    return this.terrain.vertexAt(index);
  }

  trianglesOfCell(cx: number, cy: number): readonly [TriangleIndices, TriangleIndices] {
    return this.terrain.trianglesOfCell(cx, cy);
  }

  /** 滑鼠點在橋上時，點到的是橋面，不是橋下的地面 */
  raycast(from: Vec3, to: Vec3): TerrainHit | null {
    let hit = this.terrain.raycast(from, to);
    const dz = to.z - from.z;
    if (dz === 0) return hit;
    for (const s of this.segments) {
      const top = s.z + DECK.thickness / 2;
      const t = (top - from.z) / dz;
      if (t < 0 || t > 1 || (hit && t >= hit.t)) continue;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      if (deckTop([s], x, y) === null || top <= this.terrain.heightAt(x, y)) continue;
      hit = { t, point: { x, y, z: top }, normal: UP };
    }
    return hit;
  }
}
