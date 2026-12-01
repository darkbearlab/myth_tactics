import type { Vec3 } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';

/**
 * 計算等高線，每兩個點是一條線段。
 * 直接使用 sim 的三角形，所以線會貼在實際地面上。
 */
export function contourSegments(terrain: TerrainQuery, step: number): Vec3[] {
  const out: Vec3[] = [];
  for (let cy = 0; cy < terrain.height; cy++) {
    for (let cx = 0; cx < terrain.width; cx++) {
      for (const triangle of terrain.trianglesOfCell(cx, cy)) {
        const p = triangle.map((i) => terrain.vertexAt(i));
        const low = Math.min(...p.map((v) => v.z));
        const high = Math.max(...p.map((v) => v.z));
        for (let k = Math.floor(low / step) + 1; k * step < high; k++) {
          const points = crossings(p, k * step);
          if (points) out.push(...points);
        }
      }
    }
  }
  return out;
}

/** 三角形的兩條邊和指定高度的交點 */
function crossings(p: readonly Vec3[], z: number): [Vec3, Vec3] | null {
  const found: Vec3[] = [];
  for (let i = 0; i < 3; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % 3]!;
    // 剛好通過頂點時，只算其中一條邊，避免重複
    if (a.z < z === b.z < z) continue;
    const t = (z - a.z) / (b.z - a.z);
    found.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z });
  }
  return found.length === 2 ? [found[0]!, found[1]!] : null;
}
