import { BoxGeometry, Color, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import type { Material } from 'three';
import type { Vec3 } from '../../sim/math';
import type { TerrainQuery } from '../../sim/terrain/heightfield';
import { toThree } from '../coords';
import { GORE } from './goreConfig';

/** 血、怪物的血、泥土、煙用一般材質；火花、火星、金屬火花會發光 */
export type ParticleKind = 'blood' | 'ichor' | 'dirt' | 'smoke' | 'spark' | 'ember' | 'steel';
const GLOW: ReadonlySet<ParticleKind> = new Set(['spark', 'ember', 'steel']);

interface Particle {
  kind: ParticleKind;
  /** sim 座標（z 往上） */
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number;
  life: number;
  size: number;
  spin: number;
}

/** 每種粒子：重力倍數（煙是負的，往上飄）、空氣阻力、顏色 */
const LOOK: Readonly<Record<ParticleKind, { gravity: number; drag: number; color: number }>> = {
  blood: { gravity: 1, drag: 0.6, color: GORE.colors.blood },
  ichor: { gravity: 1, drag: 0.6, color: GORE.colors.ichor },
  dirt: { gravity: 1, drag: 0.4, color: GORE.colors.dirt },
  smoke: { gravity: -0.06, drag: 1.6, color: GORE.colors.smoke },
  spark: { gravity: 0.5, drag: 1.2, color: GORE.colors.spark },
  ember: { gravity: 0.25, drag: 0.8, color: GORE.colors.ember },
  steel: { gravity: 0.7, drag: 1.5, color: GORE.colors.steel },
};

/** 落地的粒子：血和泥土在地上留下痕跡 */
export type LandFn = (kind: ParticleKind, at: Vec3, size: number) => void;

/** 一群粒子：一個 InstancedMesh，滿了就從最舊的開始取代 */
class Pool {
  readonly mesh: InstancedMesh;
  readonly list: Particle[] = [];
  private next = 0;

  constructor(material: Material, private readonly capacity: number) {
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    // 先建立顏色資料，之後每顆粒子各自上色
    this.mesh.setColorAt(0, new Color());
  }

  add(p: Particle): void {
    if (this.list.length < this.capacity) this.list.push(p);
    else this.list[this.next++ % this.capacity] = p;
  }
}

/**
 * 粒子特效（SPEC §10）：受重力和空氣阻力影響的小方塊。只是畫面，不影響戰鬥結果。
 * 隨機用畫面自己的種子亂數，不動 sim 的亂數。
 */
export class Particles {
  readonly objects: readonly InstancedMesh[];
  private readonly lit = new Pool(new MeshLambertMaterial({ color: 0xffffff }), GORE.maxParticles);
  private readonly glow = new Pool(new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), GORE.maxGlow);
  private readonly matrix = new Matrix4();
  private readonly pos = new Vector3();
  private readonly quat = new Quaternion();
  private readonly euler = new Euler();
  private readonly scale = new Vector3();
  private readonly color = new Color();

  constructor(private readonly onLand: LandFn = () => {}) {
    this.objects = [this.lit.mesh, this.glow.mesh];
  }

  /** 目前還在的粒子數（測試用） */
  get count(): number {
    return this.lit.list.length + this.glow.list.length;
  }

  emit(kind: ParticleKind, at: Vec3, velocity: Vec3, size: number, life: number, spin = 0): void {
    const p: Particle = { kind, x: at.x, y: at.y, z: at.z, vx: velocity.x, vy: velocity.y, vz: velocity.z, age: 0, life, size, spin };
    (GLOW.has(kind) ? this.glow : this.lit).add(p);
  }

  /** seconds 是畫面經過的戰鬥秒數（暫停時是 0） */
  update(seconds: number, terrain: TerrainQuery): void {
    const dt = Math.min(0.1, Math.max(0, seconds));
    for (const pool of [this.lit, this.glow]) {
      const alive: Particle[] = [];
      for (const p of pool.list) {
        if (this.step(p, dt, terrain)) alive.push(p);
      }
      pool.list.length = 0;
      pool.list.push(...alive);
      this.draw(pool);
    }
  }

  /** 移動一顆粒子；回傳是否還在 */
  private step(p: Particle, dt: number, terrain: TerrainQuery): boolean {
    p.age += dt;
    if (p.age >= p.life) return false;
    const look = LOOK[p.kind];
    const drag = Math.exp(-look.drag * dt);
    p.vx *= drag;
    p.vy *= drag;
    p.vz = p.vz * drag - GORE.gravity * look.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    const ground = terrain.heightAt(p.x, p.y);
    if (p.z > ground) return true;
    // 碰到地面：血和泥土留下痕跡，其他的直接消失
    if (p.kind === 'blood' || p.kind === 'ichor' || p.kind === 'dirt') this.onLand(p.kind, { x: p.x, y: p.y, z: ground }, p.size);
    return false;
  }

  private draw(pool: Pool): void {
    pool.list.forEach((p, i) => {
      const t = p.age / p.life;
      // 煙越飄越大；其他的最後三成時間慢慢縮小
      const grow = p.kind === 'smoke' ? 1 + t * 2.5 : 1;
      const fade = t > 0.7 ? (1 - t) / 0.3 : 1;
      const s = p.size * grow * fade;
      this.euler.set(p.spin * p.age, p.spin * p.age * 0.7, 0);
      this.matrix.compose(toThree(p, this.pos), this.quat.setFromEuler(this.euler), this.scale.set(s, s, s));
      pool.mesh.setMatrixAt(i, this.matrix);
      this.color.set(LOOK[p.kind].color);
      // 煙越淡越接近天空的灰；火花越來越暗
      if (p.kind === 'smoke') this.color.offsetHSL(0, 0, t * 0.15);
      else if (GLOW.has(p.kind)) this.color.multiplyScalar(1 - t * 0.6);
      pool.mesh.setColorAt(i, this.color);
    });
    pool.mesh.count = pool.list.length;
    pool.mesh.instanceMatrix.needsUpdate = true;
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }
}
