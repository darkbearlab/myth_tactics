import { Vector3 } from 'three';
import type { Vec3 } from '../sim/math';

/**
 * 座標轉換只放在這裡（SPEC §2.4）。
 * sim：x 往東、y 往北、z 往上。Three.js：x 往東、y 往上、z 往南。
 * 這只是旋轉，不會鏡像，所以三角形的正反面不變。
 */
export function toThree(p: Vec3, out: Vector3 = new Vector3()): Vector3 {
  return out.set(p.x, p.z, -p.y);
}

export function toSim(v: Vector3): Vec3 {
  return { x: v.x, y: -v.z, z: v.y };
}
