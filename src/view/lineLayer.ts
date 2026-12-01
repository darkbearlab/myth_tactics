import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import type { Vec2, Vec3 } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { toThree } from './coords';

/** 線離地面的距離，以及每隔多遠貼合一次地面（公尺） */
const LIFT = 0.2;
const STEP = 1;

/** 內容固定的線段 */
export function staticLines(points: readonly Vec3[], color: number, lift: number, opacity: number): LineSegments {
  const data = new Float32Array(points.length * 3);
  const v = new Vector3();
  points.forEach((p, i) => toThree({ x: p.x, y: p.y, z: p.z + lift }, v).toArray(data, i * 3));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data, 3));
  return new LineSegments(geometry, new LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

/** 每幀重畫、沿著地面起伏的線；超過容量的部分不畫 */
export class LineLayer {
  readonly mesh: LineSegments;
  private readonly positions: BufferAttribute;
  private count = 0;
  private readonly v = new Vector3();

  constructor(color: number, private readonly capacity: number) {
    this.positions = new BufferAttribute(new Float32Array(capacity * 2 * 3), 3);
    this.positions.setUsage(DynamicDrawUsage);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setDrawRange(0, 0);
    this.mesh = new LineSegments(geometry, new LineBasicMaterial({ color }));
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.count = 0;
  }

  add(a: Vec2, b: Vec2, terrain: TerrainQuery): void {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP));
    for (let k = 0; k < n && this.count < this.capacity * 2; k++) {
      for (const t of [k / n, (k + 1) / n]) {
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        toThree({ x, y, z: terrain.heightAt(x, y) + LIFT }, this.v);
        this.positions.setXYZ(this.count++, this.v.x, this.v.y, this.v.z);
      }
    }
  }

  addPath(points: readonly Vec2[], terrain: TerrainQuery): void {
    for (let i = 1; i < points.length; i++) this.add(points[i - 1]!, points[i]!, terrain);
  }

  end(): void {
    this.mesh.geometry.setDrawRange(0, this.count);
    this.positions.needsUpdate = true;
  }
}
