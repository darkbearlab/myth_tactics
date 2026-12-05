import { Color } from 'three';
import type { Object3D } from 'three';
import { Rng } from '../../sim/rng';
import type { SimEvent } from '../../sim/events';
import type { Vec3 } from '../../sim/math';
import type { TerrainQuery } from '../../sim/terrain/heightfield';
import type { UnitView } from '../../sim/unit';
import { GORE } from './goreConfig';
import type { Range } from './goreConfig';
import { Particles } from './particles';
import type { ParticleKind } from './particles';
import { Stains } from './stains';

/** 流黑褐色血的兵種（殭屍和食屍鬼） */
const MONSTERS: ReadonlySet<string> = new Set(['grunt', 'hulk', 'runner', 'pouncer']);
export const bloodOf = (u: UnitView): 'blood' | 'ichor' => (MONSTERS.has(u.def.kind) ? 'ichor' : 'blood');

/** 殘肢和斷口噴血時用的介面（sim 座標） */
export interface BloodSink {
  bleed(kind: 'blood' | 'ichor', at: Vec3, velocity: Vec3): void;
}

/**
 * 血跡和戰場痕跡（SPEC §10）：被打中噴血、陣亡後的血泊、爆炸的火花、煙和泥土、盾擋下的火花。
 * 只讀 sim 的事件和公開狀態，不影響戰鬥結果；隨機用畫面自己的種子亂數。
 */
export class GoreFx implements BloodSink {
  readonly objects: readonly Object3D[];
  readonly particles: Particles;
  readonly stains: Stains;
  private readonly rng = new Rng(0x9e3779b1);
  private queue: SimEvent[] = [];
  private fuseDrops = 0;
  private auraDrops = 0;
  private readonly color = new Color();
  private readonly dark = new Color(GORE.colors.bloodDark);

  constructor(private readonly terrain: TerrainQuery) {
    this.stains = new Stains(terrain);
    this.particles = new Particles((kind, at, size) => this.landed(kind, at, size));
    this.objects = [this.stains.mesh, ...this.particles.objects];
  }

  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'damage' || e.type === 'death' || e.type === 'explosion' || e.type === 'blocked') this.queue.push(e);
    }
  }

  /** seconds 是畫面經過的戰鬥秒數（暫停時是 0） */
  update(everyone: readonly UnitView[], seconds: number): void {
    if (this.queue.length > 0) {
      const byId = new Map(everyone.map((u) => [u.id, u]));
      let blast: Vec3 | null = null;
      for (const e of this.queue) {
        if (e.type === 'explosion') {
          blast = e.point;
          this.explode(e.point, e.radius);
        } else if (e.type === 'blocked') this.sparks('steel', e.point, GORE.block.sparks, 3, 0.25);
        else if (e.type === 'damage') {
          const target = byId.get(e.targetId);
          if (!target) continue;
          const from = e.by === 'blast' ? blast : e.by === 'projectile' ? (e.origin ?? null) : (byId.get(e.sourceId)?.pos ?? null);
          this.spray(target, e.point, from, e.amount);
        } else if (e.type === 'death') {
          const u = byId.get(e.unitId);
          if (u) this.pool(u);
        }
      }
      this.queue = [];
    }
    this.particles.update(seconds, this.terrain);
    this.stains.update(seconds);
  }

  /** 燒著的引信（地上的炸藥、飛行中的榴彈）冒出小火花；每秒 GORE.fuse 顆 */
  fuses(points: readonly Vec3[], seconds: number): void {
    this.fuseDrops += seconds * GORE.fuse * points.length;
    for (; this.fuseDrops >= 1; this.fuseDrops--) {
      const at = points[Math.floor(this.rng.next() * points.length)]!;
      const a = this.rng.range(0, Math.PI * 2);
      this.particles.emit('ember', at, { x: Math.cos(a) * 0.5, y: Math.sin(a) * 0.5, z: this.rng.range(0.6, 1.4) }, 0.025, this.rng.range(0.2, 0.4));
    }
    if (points.length === 0) this.fuseDrops = 0;
  }

  /** 技能效果中的人（隊長奮戰）身邊不斷冒出往上飄的火星；points 是腳底的位置 */
  aura(points: readonly Vec3[], seconds: number): void {
    this.auraDrops += seconds * GORE.aura * points.length;
    for (; this.auraDrops >= 1; this.auraDrops--) {
      const p = points[Math.floor(this.rng.next() * points.length)]!;
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0.2, 0.45);
      const at = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r, z: p.z + this.rng.range(0.1, 1.5) };
      this.particles.emit('ember', at, { x: 0, y: 0, z: this.rng.range(0.8, 1.8) }, 0.035, this.rng.range(0.4, 0.8));
    }
    if (points.length === 0) this.auraDrops = 0;
  }

  bleed(kind: 'blood' | 'ichor', at: Vec3, velocity: Vec3): void {
    this.particles.emit(kind, at, velocity, this.pick(GORE.spray.size), 2);
  }

  private pick(r: Range): number {
    return this.rng.range(r[0], r[1]);
  }

  /** 被打中：血從傷口往遠離攻擊者的方向噴出 */
  private spray(target: UnitView, point: Vec3, from: { x: number; y: number } | null, amount: number): void {
    const S = GORE.spray;
    const n = Math.round(Math.min(S.max, Math.max(S.min, (amount / target.def.maxHp) * S.perHp)));
    let dx = from ? point.x - from.x : 0;
    let dy = from ? point.y - from.y : 0;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      dx /= len;
      dy /= len;
    }
    const kind = bloodOf(target);
    for (let i = 0; i < n; i++) {
      // 沒有方向時往四周噴；有方向時集中在前方，越偏的越慢；少數往側後方濺出
      const off = this.rng.range(-1, 1);
      const a = len > 1e-6 ? Math.atan2(dy, dx) + off * Math.abs(off) * S.spread + (this.rng.next() < 0.15 ? Math.PI * this.rng.range(0.5, 1) * Math.sign(off) : 0) : this.rng.range(0, Math.PI * 2);
      const v = this.pick(S.speed) * (1 - 0.4 * Math.abs(off));
      this.particles.emit(kind, point, { x: Math.cos(a) * v, y: Math.sin(a) * v, z: this.pick(S.up) }, this.pick(S.size), 2);
    }
  }

  /** 陣亡：屍體下面慢慢擴大的血泊，由幾塊大小不同的方形疊成 */
  private pool(u: UnitView): void {
    const P = GORE.pool;
    const k = u.def.bodyHeight / 1.8;
    for (let i = 0; i < P.blots; i++) {
      const r = this.pick(P.radius) * k * (i === 0 ? 1 : 0.6);
      const a = this.rng.range(0, Math.PI * 2);
      const d = i === 0 ? 0 : this.rng.range(0.2, 0.5) * k;
      const at = { x: u.pos.x + Math.cos(a) * d, y: u.pos.y + Math.sin(a) * d, z: 0 };
      this.stains.add(at, r * 2, this.rng.range(0, Math.PI), this.bloodColor(bloodOf(u)), P.seconds * this.rng.range(0.7, 1.2));
    }
  }

  /** 爆炸：火花和火星往外飛，煙往上飄，泥土塊飛出去落在四周 */
  private explode(point: Vec3, radius: number): void {
    const B = GORE.blast;
    const k = radius / 3;
    this.sparks('spark', point, Math.round(B.sparks * k), 9 * k, 0.45);
    this.sparks('ember', point, Math.round(B.sparks * 0.4 * k), 5 * k, 1.1);
    for (let i = 0; i < Math.round(B.smoke * k); i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(0.3, 1.6) * k;
      const at = { x: point.x + Math.cos(a) * 0.4 * k, y: point.y + Math.sin(a) * 0.4 * k, z: point.z + this.rng.range(0, 0.6) };
      this.particles.emit('smoke', at, { x: Math.cos(a) * v, y: Math.sin(a) * v, z: this.rng.range(0.8, 2) }, this.rng.range(0.35, 0.6) * k, this.rng.range(1.6, 2.6), this.rng.range(-1, 1));
    }
    for (let i = 0; i < Math.round(B.dirt * k); i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(1.5, 5.5) * k;
      this.particles.emit('dirt', point, { x: Math.cos(a) * v, y: Math.sin(a) * v, z: this.rng.range(3, 7) }, this.rng.range(0.05, 0.13), 3, this.rng.range(-8, 8));
    }
    // 炸開的地面：中心附近一圈翻起的泥土
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + this.rng.range(-0.4, 0.4);
      const d = radius * B.dirtRing * this.rng.range(0.3, 1);
      this.stains.add({ x: point.x + Math.cos(a) * d, y: point.y + Math.sin(a) * d, z: 0 }, this.rng.range(0.4, 0.8) * k, this.rng.range(0, Math.PI), GORE.colors.dirt);
    }
  }

  private sparks(kind: ParticleKind, at: Vec3, n: number, speed: number, life: number): void {
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const up = this.rng.range(0.1, 1);
      const v = speed * this.rng.range(0.4, 1);
      const flat = Math.sqrt(1 - up * up);
      this.particles.emit(kind, at, { x: Math.cos(a) * flat * v, y: Math.sin(a) * flat * v, z: up * v }, this.rng.range(0.03, 0.06), life * this.rng.range(0.6, 1.2));
    }
  }

  /** 血滴落地變成血跡，泥土塊落地變成泥土 */
  private landed(kind: ParticleKind, at: Vec3, size: number): void {
    if (kind === 'dirt') this.stains.add(at, size * 2.2, this.rng.range(0, Math.PI), GORE.colors.dirt);
    else this.stains.add(at, size * this.rng.range(2.5, 4.5), this.rng.range(0, Math.PI), this.bloodColor(kind === 'ichor' ? 'ichor' : 'blood'));
  }

  private bloodColor(kind: 'blood' | 'ichor'): number {
    if (kind === 'ichor') return this.color.set(GORE.colors.ichor).offsetHSL(0, 0, this.rng.range(-0.04, 0.03)).getHex();
    return this.color.set(GORE.colors.blood).lerp(this.dark, this.rng.range(0, 0.7)).getHex();
  }
}
