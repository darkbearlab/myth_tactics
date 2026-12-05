import { BoxGeometry, Color, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { DT } from '../../sim/constants';
import type { UnitDef } from '../../sim/data/units';
import type { SimEvent } from '../../sim/events';
import type { TerrainQuery } from '../../sim/terrain/heightfield';
import type { UnitView } from '../../sim/unit';
import { toThree } from '../coords';
import { unitPose } from '../unitPose';
import { COLORS } from '../viewConfig';
import { CAPTAIN_FIGURE_SCALE, PAINT } from './figureSpec';
import type { Paint } from './figureSpec';
import { KITS } from './kits';
import type { Part } from './kits';
import type { FigureKind, FigureState } from './pose';
import { animateFigure, cycleLength, makeScratch, motionMode } from './motion';
import { BONE_COUNT, makeBones } from './pose';

const HIDDEN = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);
/**
 * 被打中、盾擋下時的反應長度，被撲倒和爬起來的時間，換動作時淡入淡出的時間（秒）；
 * 飛撲動作的進度隨衝過的距離接近終點（leap 公尺），壓住後落地的動作播 land 秒。只是畫面
 */
const REACT = { flinch: 0.35, block: 0.25, pinDown: 0.25, getUp: 0.5, blend: 0.18, leap: 3, land: 0.6 } as const;
/** 弓手瞄準的仰角上限，和 sim 的 pitchLimit 一致（±45°） */
const MAX_PITCH = Math.PI / 4;

export const isFigureKind = (k: string): k is FigureKind => k in KITS;

/** 方塊人的身高（加上頭盔）是 1.8 m；巨人、壯漢和怪物依 sim 的身高整個放大縮小，不改比例 */
const FIGURE_HEIGHT = 1.8;
export const figureScale = (def: UnitDef): number => def.bodyHeight / FIGURE_HEIGHT;

/** 每塊方塊在骨頭座標裡的固定矩陣（位置、旋轉、大小） */
function partMatrix(p: Part): Matrix4 {
  const q = p.turn ? new Quaternion().setFromEuler(new Euler(p.turn[0], p.turn[1], p.turn[2])) : new Quaternion();
  return new Matrix4().compose(new Vector3(...p.at), q, new Vector3(...p.size));
}

interface Figure {
  readonly index: number;
  readonly kind: FigureKind;
  readonly parts: readonly Part[];
  readonly local: readonly Matrix4[];
  /** 這個人的第一塊方塊在 InstancedMesh 裡的位置 */
  readonly first: number;
  /** 依身高放大縮小的倍數 */
  readonly size: number;
  stride: number;
  /** 撲擊目前這一段開始的時間 */
  pounceAt: number;
  pouncePhase: string;
  last: Vector3 | null;
  hitAt: number;
  blockAt: number;
  diedAt: number | null;
  lying: number;
  /** 動作的種類；改變時從上一個畫面的姿勢淡入 */
  mode: string;
  blendAt: number;
  /** 上一個畫面的骨頭和淡入的起點 */
  readonly shown: Matrix4[];
  readonly from: Matrix4[];
  /** 目前顏色對應的狀態；改變時才重新上色 */
  look: string;
}

/**
 * 所有兵種的方塊人（SPEC §10）：所有人的所有方塊用一個 InstancedMesh、一次繪製。
 * 只讀單位的公開狀態和事件，不改任何東西。
 */
export class FigureLayer {
  readonly mesh: InstancedMesh;
  private readonly figures: Figure[] = [];
  private readonly byId = new Map<number, Figure>();
  private readonly bones = makeBones();
  private readonly scratch = makeScratch();
  private readonly pa = new Vector3();
  private readonly pb = new Vector3();
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly sa = new Vector3();
  private readonly sb = new Vector3();
  private readonly unit = new Matrix4();
  private readonly tmp = new Matrix4();
  private readonly pos = new Vector3();
  private readonly quat = new Quaternion();
  private readonly scale = new Vector3();
  private readonly color = new Color();
  private time = 0;

  /** indices 是 everyone 裡要畫成方塊人的人 */
  constructor(everyone: readonly UnitView[], indices: readonly number[]) {
    let count = 0;
    for (const index of indices) {
      const u = everyone[index]!;
      const kind = u.def.kind as FigureKind;
      const parts = KITS[kind];
      this.figures.push({
        index, kind, parts, local: parts.map(partMatrix), first: count, size: figureScale(u.def), pounceAt: -99, pouncePhase: '',
        stride: (u.id * 0.37) % 1, last: null, hitAt: -99, blockAt: -99,
        diedAt: u.status === 'dead' ? -99 : null, lying: u.status === 'dead' ? 1 : 0, look: '',
        mode: '', blendAt: -99, shown: makeBones(), from: makeBones(),
      });
      count += parts.length;
    }
    for (const f of this.figures) this.byId.set(everyone[f.index]!.id, f);
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: 0xffffff }), Math.max(1, count));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    if (count === 0) this.mesh.setMatrixAt(0, HIDDEN);
    for (const f of this.figures) this.paint(f, everyone[f.index]!);
  }

  /** 被打中和盾擋下的反應 */
  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'damage') {
        const f = this.byId.get(e.targetId);
        if (f) f.hitAt = this.time;
      } else if (e.type === 'blocked') {
        const f = this.byId.get(e.targetId);
        if (f) f.blockAt = this.time;
      }
    }
  }

  private paint(f: Figure, u: UnitView): void {
    const dead = u.status === 'dead';
    const look = `${dead}|${u.routed}`;
    if (f.look === look) return;
    f.look = look;
    const team = new Color(COLORS.team[u.team]);
    if (u.captain) team.lerp(new Color(COLORS.captain), 0.35);
    if (u.routed) team.lerp(new Color(COLORS.routed), 0.8);
    const corpse = new Color(COLORS.corpse);
    f.parts.forEach((p, i) => {
      this.color.set(p.paint === 'team' ? team : PAINT[p.paint as Exclude<Paint, 'team'>]);
      if (dead) this.color.lerp(corpse, 0.55);
      this.mesh.setColorAt(f.first + i, this.color);
    });
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private state(f: Figure, u: UnitView, everyone: readonly UnitView[], alpha: number, foot: Vector3, dt: number): FigureState {
    // 步伐跟著實際走過的距離前進，腳步才不會和位移對不上
    // 人物座標裡的速度：放大的人步伐也大，同樣的速度看起來走得比較慢
    const speed = u.status === 'active' ? Math.hypot(u.pos.x - u.prevPos.x, u.pos.y - u.prevPos.y) / DT / f.size : 0;
    if (f.last) f.stride = (f.stride + Math.hypot(foot.x - f.last.x, foot.z - f.last.z) / (f.size * cycleLength(f.kind, speed))) % 1;
    f.last = (f.last ?? new Vector3()).copy(foot);
    const a = u.action;
    const action = a ? { kind: a.kind, phase: a.phase, progress: Math.min(1, Math.max(0, 1 - (a.ticksLeft - alpha) / a.ticksTotal)) } : null;
    const pounce = this.pounce(f, u);
    let aimPitch = 0.05;
    if (a?.kind === 'shoot') {
      const t = everyone.find((o) => o.id === a.targetId);
      if (t) {
        const d = Math.hypot(t.pos.x - u.pos.x, t.pos.y - u.pos.y);
        const rise = (t.def.bodyHeight * 0.65 - (u.def.ranged?.launchHeight ?? 1.5)) + (this.heightOf(t) - this.heightOf(u));
        aimPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(rise, Math.max(1, d))));
      }
    }
    // 陣亡：播倒地的動作；被撲倒：很快躺下，放開後慢慢爬起來
    const dead = u.status === 'dead';
    if (dead) {
      if (f.diedAt === null) f.diedAt = this.time;
      f.lying = 0;
    } else {
      const down = u.pinnedBy !== null;
      f.lying = down ? Math.min(1, f.lying + dt / REACT.pinDown) : Math.max(0, f.lying - dt / REACT.getUp);
    }
    return {
      kind: f.kind,
      stride: f.stride,
      speed: f.lying > 0 ? 0 : speed,
      ready: u.foe !== null && !u.routed,
      action: dead || f.lying > 0.5 ? null : action,
      pounce: dead ? null : pounce,
      aimPitch,
      flinch: Math.max(0, 1 - (this.time - f.hitAt) / REACT.flinch),
      block: Math.max(0, 1 - (this.time - f.blockAt) / REACT.block),
      fallen: f.lying,
      dead,
      // 每個人的呼吸錯開，不會整隊一起動
      time: this.time + u.id * 1.7,
      // 載入時就已陣亡的人直接躺好
      diedFor: dead ? this.time - (f.diedAt ?? this.time) : 0,
    };
  }

  /** 撲倒者的撲擊：蓄力照剩下的拍數，飛撲照衝過的距離，壓住照經過的時間 */
  private pounce(f: Figure, u: UnitView): FigureState['pounce'] {
    const p = u.pounce;
    const def = u.def.pounce;
    if (!p || !def || p.phase === 'cooldown') {
      f.pouncePhase = '';
      return null;
    }
    if (p.phase !== f.pouncePhase) {
      f.pouncePhase = p.phase;
      f.pounceAt = this.time;
    }
    const progress = p.phase === 'windup'
      ? 1 - p.ticks / Math.max(1, Math.round(def.windup / DT))
      : p.phase === 'leap' ? 1 - Math.exp(-p.travelled / REACT.leap) : (this.time - f.pounceAt) / REACT.land;
    return { phase: p.phase, progress: Math.min(1, Math.max(0, progress)) };
  }

  /** bones = from 和 bones 依 k 混合（位置、旋轉、縮放分開內插） */
  private blend(from: readonly Matrix4[], bones: Matrix4[], k: number): void {
    for (let i = 0; i < BONE_COUNT; i++) {
      from[i]!.decompose(this.pa, this.qa, this.sa);
      bones[i]!.decompose(this.pb, this.qb, this.sb);
      bones[i]!.compose(this.pa.lerp(this.pb, k), this.qa.slerp(this.qb, k), this.sa.lerp(this.sb, k));
    }
  }

  private terrain: TerrainQuery | null = null;
  private heightOf(u: UnitView): number {
    return this.terrain ? this.terrain.heightAt(u.pos.x, u.pos.y) : 0;
  }

  /** seconds 是這一幀經過的戰鬥秒數（暫停時是 0、慢速時較小）；自己累加成動作時鐘 */
  update(everyone: readonly UnitView[], terrain: TerrainQuery, alpha: number, visible: (id: number) => boolean, seconds: number): void {
    const dt = Math.max(0, Math.min(0.25, seconds));
    this.time += dt;
    this.terrain = terrain;
    for (const f of this.figures) {
      const u = everyone[f.index]!;
      if (u.status === 'pending' || (u.status === 'active' && !visible(u.id))) {
        for (let i = 0; i < f.parts.length; i++) this.mesh.setMatrixAt(f.first + i, HIDDEN);
        continue;
      }
      this.paint(f, u);
      const pose = unitPose(u, terrain, u.status === 'dead' ? 1 : alpha);
      toThree(pose.foot, this.pos);
      const s = this.state(f, u, everyone, alpha, this.pos, dt);
      const mode = motionMode(s);
      if (mode !== f.mode) {
        // 換動作時，從上一個畫面的姿勢淡入（第一次出現時不用）
        if (f.mode !== '') {
          for (let i = 0; i < BONE_COUNT; i++) f.from[i]!.copy(f.shown[i]!);
          f.blendAt = this.time;
        }
        f.mode = mode;
      }
      animateFigure(s, this.bones, this.scratch);
      const k = (this.time - f.blendAt) / REACT.blend;
      if (k < 1) this.blend(f.from, this.bones, k * k * (3 - 2 * k));
      for (let i = 0; i < BONE_COUNT; i++) f.shown[i]!.copy(this.bones[i]!);
      // sim 的角度從東往北增加，正好等於繞 Three.js 的 Y 軸旋轉
      const size = f.size * (u.captain ? CAPTAIN_FIGURE_SCALE : 1);
      this.unit.compose(this.pos, this.quat.setFromAxisAngle(UP, pose.facing), this.scale.set(size, size, size));
      f.parts.forEach((p, i) => {
        this.tmp.multiplyMatrices(this.unit, this.bones[p.bone]!).multiply(f.local[i]!);
        this.mesh.setMatrixAt(f.first + i, this.tmp);
      });
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
