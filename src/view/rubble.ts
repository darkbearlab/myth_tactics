import { applySurface, SURFACE_KIND } from './surfaces';
import { BoxGeometry, Color, Euler, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { SurfaceMap } from '../sim/terrain/surface';
import { toThree } from './coords';
import { RUBBLE } from './viewConfig';

/** 固定的雜湊，只用來排列外觀；同一張地圖每次都一樣 */
function hash(x: number, y: number, k: number): number {
  let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(k, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface RubblePiece {
  readonly x: number;
  readonly y: number;
  /** 長、高、寬（公尺） */
  readonly size: readonly [number, number, number];
  readonly turn: readonly [number, number, number];
  readonly color: number;
}

const lerp = (range: readonly [number, number], t: number): number => range[0] + (range[1] - range[0]) * t;

/** 瓦礫堆裡每塊碎石和焦木的位置（SPEC §3.8）；只是外觀，不擋路也不擋視線 */
export function rubblePieces(terrain: TerrainQuery, surface: SurfaceMap): RubblePiece[] {
  const out: RubblePiece[] = [];
  const step = RUBBLE.spacing;
  for (let gy = 0; gy * step < terrain.height; gy++) {
    for (let gx = 0; gx * step < terrain.width; gx++) {
      if (hash(gx, gy, 1) > RUBBLE.chance) continue;
      const cx = (gx + 0.5) * step;
      const cy = (gy + 0.5) * step;
      if (surface.lookAt(cx, cy, true)?.look !== 'rubble' || !terrain.contains(cx, cy)) continue;
      const n = Math.round(lerp(RUBBLE.stones, hash(gx, gy, 2)));
      for (let k = 0; k < n; k++) {
        const s = lerp(RUBBLE.stone, hash(gx, gy, 10 + k));
        const x = cx + (hash(gx, gy, 20 + k) - 0.5) * step;
        const y = cy + (hash(gx, gy, 30 + k) - 0.5) * step;
        out.push({
          x,
          y,
          size: [s * (0.8 + hash(gx, gy, 40 + k) * 0.8), s * (0.45 + hash(gx, gy, 50 + k) * 0.5), s],
          turn: [(hash(gx, gy, 60 + k) - 0.5) * 0.7, hash(gx, gy, 70 + k) * Math.PI, (hash(gx, gy, 80 + k) - 0.5) * 0.7],
          color: RUBBLE.colors[Math.floor(hash(gx, gy, 90 + k) * RUBBLE.colors.length)]!,
        });
      }
      if (hash(gx, gy, 3) < RUBBLE.beamChance) {
        const t = RUBBLE.beam.thick;
        out.push({
          x: cx,
          y: cy,
          size: [lerp(RUBBLE.beam.length, hash(gx, gy, 4)), t, t],
          // 斜靠在碎石上
          turn: [0, hash(gx, gy, 5) * Math.PI, 0.12 + hash(gx, gy, 6) * 0.25],
          color: RUBBLE.charred,
        });
      }
    }
  }
  return out;
}

/** 所有瓦礫合成一次繪製；沒有瓦礫時是 null */
export function rubbleMesh(terrain: TerrainQuery, surface: SurfaceMap): InstancedMesh | null {
  const pieces = rubblePieces(terrain, surface);
  if (pieces.length === 0) return null;
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), applySurface(new MeshLambertMaterial({ color: 0xffffff }), SURFACE_KIND.rock), pieces.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const c = new Color();
  pieces.forEach((p, i) => {
    // 一半埋在土裡，看起來是堆在地上
    const at = toThree({ x: p.x, y: p.y, z: terrain.heightAt(p.x, p.y) + p.size[1] * 0.2 });
    q.setFromEuler(e.set(p.turn[0], p.turn[1], p.turn[2]));
    mesh.setMatrixAt(i, m.compose(at, q, new Vector3(p.size[0], p.size[1], p.size[2])));
    mesh.setColorAt(i, c.set(p.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
