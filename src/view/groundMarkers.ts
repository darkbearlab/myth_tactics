import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import type { Vec2 } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { toThree } from './coords';

/** 標記離地面的距離（公尺），避免和地形重疊閃爍 */
const LIFT = 0.07;
const UP = new Vector3(0, 1, 0);

export interface GroundMark {
  readonly pos: Vec2;
  /** 平面上的角度；不需要方向時可以省略 */
  readonly angle?: number;
  /** 水平縮放；大型單位的標記比較大 */
  readonly scale?: number;
  /** 這一個標記的顏色；省略時用整組的顏色 */
  readonly color?: number;
}

/**
 * 貼在地面上的一組相同標記，只用一次繪製。
 * 模型要平放在水平面上，並朝向 +x。
 */
export class GroundMarkers {
  readonly mesh: InstancedMesh;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly tilt = new Quaternion();
  private readonly spin = new Quaternion();
  private readonly size = new Vector3();
  private readonly tint = new Color();

  constructor(
    geometry: BufferGeometry,
    color: number,
    private readonly capacity: number,
  ) {
    this.mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ color }), capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  set(marks: readonly GroundMark[], terrain: TerrainQuery): void {
    const n = Math.min(marks.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const { pos, angle = 0, scale = 1 } = marks[i]!;
      const normal = toThree(terrain.normalAt(pos.x, pos.y));
      toThree({ x: pos.x, y: pos.y, z: terrain.heightAt(pos.x, pos.y) }, this.position).addScaledVector(normal, LIFT);
      this.tilt.setFromUnitVectors(UP, normal);
      this.spin.setFromAxisAngle(UP, angle);
      this.matrix.compose(this.position, this.tilt.multiply(this.spin), this.size.set(scale, 1, scale));
      this.mesh.setMatrixAt(i, this.matrix);
      // 各自的顏色會乘上材質顏色，所以用到這個欄位的那一組，材質要設成白色
      const own = marks[i]!.color;
      if (own !== undefined) this.mesh.setColorAt(i, this.tint.setHex(own));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
