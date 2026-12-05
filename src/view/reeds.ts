import { ConeGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { SurfaceMap } from '../sim/terrain/surface';
import type { Vec2 } from '../sim/math';
import { toThree } from './coords';
import { REEDS } from './viewConfig';

/** 固定的雜湊，只用來排列外觀；同一張地圖每次都一樣 */
function hash(x: number, y: number, k: number): number {
  let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(k, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 蘆葦的位置：沼澤（和看起來像沼澤的淺灘）裡，每隔一段距離有一定機會長一叢 */
export function reedSpots(terrain: TerrainQuery, surface: SurfaceMap): (Vec2 & { size: number; turn: number })[] {
  const out: (Vec2 & { size: number; turn: number })[] = [];
  const step = REEDS.spacing;
  for (let gy = 0; gy * step < terrain.height; gy++) {
    for (let gx = 0; gx * step < terrain.width; gx++) {
      if (hash(gx, gy, 1) > REEDS.chance) continue;
      const x = (gx + 0.2 + hash(gx, gy, 2) * 0.6) * step;
      const y = (gy + 0.2 + hash(gx, gy, 3) * 0.6) * step;
      const s = surface.lookAt(x, y, true);
      if (!s || s.look !== 'swamp' || s.kind === 'deep' || !terrain.contains(x, y)) continue;
      out.push({ x, y, size: 0.7 + hash(gx, gy, 4) * 0.6, turn: hash(gx, gy, 5) * Math.PI * 2 });
    }
  }
  return out;
}

/** 一叢蘆葦：幾根細長的錐，往不同方向稍微傾斜 */
function clump(): ConeGeometry {
  const blades = [0, 1, 2, 3, 4].map((i) => {
    const a = (i / 5) * Math.PI * 2;
    const h = REEDS.height * (0.75 + 0.1 * i);
    return new ConeGeometry(0.05, h, 3)
      .translate(0, h / 2, 0)
      .rotateZ(0.18 * Math.cos(a))
      .rotateX(0.18 * Math.sin(a))
      .translate(0.18 * Math.cos(a), 0, 0.18 * Math.sin(a));
  });
  return mergeGeometries(blades) as ConeGeometry;
}

/** 沼澤裡的蘆葦（只是外觀，不遮視線也不影響移動）；沒有沼澤時是 null */
export function reedMesh(terrain: TerrainQuery, surface: SurfaceMap): InstancedMesh | null {
  const spots = reedSpots(terrain, surface);
  if (spots.length === 0) return null;
  const mesh = new InstancedMesh(clump(), new MeshLambertMaterial({ color: REEDS.color }), spots.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  spots.forEach((p, i) => {
    const at = toThree({ x: p.x, y: p.y, z: terrain.heightAt(p.x, p.y) });
    mesh.setMatrixAt(i, m.compose(at, q.setFromAxisAngle(up, p.turn), new Vector3(p.size, p.size, p.size)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
