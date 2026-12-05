import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import type { Vec3 } from '../../sim/math';
import type { TerrainQuery } from '../../sim/terrain/heightfield';
import { toThree } from '../coords';
import { GORE } from './goreConfig';

const UP = new Vector3(0, 1, 0);
/** 痕跡離地面的高度，避免和地面互相閃爍 */
const LIFT = 0.03;

interface Growing {
  readonly index: number;
  readonly at: Vec3;
  readonly turn: number;
  readonly size: number;
  readonly seconds: number;
  age: number;
}

/**
 * 留在地上的痕跡（SPEC §10）：血滴、血泊、炸開的泥土。方形的薄片順著地面傾斜，
 * 不會消失；超過上限時從最舊的開始取代。只是畫面。
 */
export class Stains {
  readonly mesh: InstancedMesh;
  private next = 0;
  private growing: Growing[] = [];
  private readonly matrix = new Matrix4();
  private readonly pos = new Vector3();
  private readonly normal = new Vector3();
  private readonly quat = new Quaternion();
  private readonly spin = new Quaternion();
  private readonly scale = new Vector3();
  private readonly color = new Color();

  constructor(private readonly terrain: TerrainQuery) {
    const material = new MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, GORE.maxStains);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new Color());
    this.mesh.receiveShadow = true;
  }

  /** 目前地上的痕跡數（測試用） */
  get count(): number {
    return this.mesh.count;
  }

  /** 一塊痕跡；seconds 大於 0 時從很小慢慢擴大（屍體下的血泊） */
  add(at: Vec3, size: number, turn: number, color: number, seconds = 0): void {
    const index = this.next++ % GORE.maxStains;
    this.mesh.count = Math.min(this.next, GORE.maxStains);
    this.growing = this.growing.filter((g) => g.index !== index);
    this.color.set(color);
    this.mesh.setColorAt(index, this.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (seconds > 0) this.growing.push({ index, at, turn, size, seconds, age: 0 });
    this.place(index, at, turn, seconds > 0 ? 0.05 * size : size);
  }

  update(seconds: number): void {
    if (this.growing.length === 0 || seconds <= 0) return;
    for (const g of this.growing) {
      g.age += seconds;
      const t = Math.min(1, g.age / g.seconds);
      // 一開始擴大得快，之後越來越慢
      this.place(g.index, g.at, g.turn, g.size * (0.05 + 0.95 * (1 - (1 - t) * (1 - t))));
    }
    this.growing = this.growing.filter((g) => g.age < g.seconds);
  }

  private place(index: number, at: Vec3, turn: number, size: number): void {
    const n = this.terrain.normalAt(at.x, at.y);
    toThree(n, this.normal);
    this.quat.setFromUnitVectors(UP, this.normal).multiply(this.spin.setFromAxisAngle(UP, turn));
    toThree({ x: at.x, y: at.y, z: this.terrain.heightAt(at.x, at.y) + LIFT }, this.pos);
    this.mesh.setMatrixAt(index, this.matrix.compose(this.pos, this.quat, this.scale.set(size, 1, size)));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
