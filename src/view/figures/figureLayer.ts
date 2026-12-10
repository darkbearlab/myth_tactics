import { BoxGeometry, Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { DT } from '../../sim/constants';
import { POISE_RULES } from '../../sim/data/combat';
import type { UnitDef } from '../../sim/data/units';
import type { SimEvent } from '../../sim/events';
import type { TerrainQuery } from '../../sim/terrain/heightfield';
import type { UnitView } from '../../sim/unit';
import { Rng } from '../../sim/rng';
import type { Vec3 } from '../../sim/math';
import { toSim, toThree } from '../coords';
import { bloodOf } from '../fx/gore';
import type { BloodSink } from '../fx/gore';
import { GORE } from '../fx/goreConfig';
import { unitPose } from '../unitPose';
import { COLORS, OCCLUSION } from '../viewConfig';
import { silhouetteMaterial } from '../occlusion';
import { figureMaterial } from './figurePaint';
import { MESH_FIGURES, MeshFigure, meshTemplate, modelFor, ownWeapon } from './meshFigure';
import { CAPTAIN_FIGURE_SCALE, PAINT } from './figureSpec';
import type { Paint } from './figureSpec';
import { KITS } from './kits';
import type { Part } from './kits';
import type { HeroLook } from './heroKits';
import { HERO_COLORS, HERO_KITS } from './heroKits';
import type { FigureKind, FigureState } from './pose';
import type { FallChoice } from './deathFall';
import { chooseFall } from './deathFall';
import { animateFigure, cycleLength, makeScratch, motionMode } from './motion';
import { BONE, BONE_COUNT, makeBones } from './pose';
import { chunkMatrix, makeChunk, stepChunk } from './gibs';
import type { Chunk } from './gibs';
import { cutGroups, decideCut, stumpBone } from './severing';
import type { Cut } from './severing';

const HIDDEN = new Matrix4().makeScale(0, 0, 0);
/** 每個人衣服亮度的差異（±）【暫定】 */
const CLOTH_SHADE = 0.05;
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
  /** 失衡（SPEC §7.6）：踉蹌和被擊倒的時間 */
  staggerAt: number;
  knockAt: number;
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
  /** 陣亡時怎麼死；cutDone 是已經斷開了 */
  cut: Cut;
  cutDone: boolean;
  /** 致命一擊從哪裡來（攻擊者或爆炸的位置，sim 座標） */
  cutFrom: Vec3 | null;
  /** 近戰的攻擊者；斷開時才查他的位置 */
  cutSource: number | null;
  /** 致命一擊（陣亡那一刻記下），以及依它決定的倒法；載入時就已陣亡的人沒有 */
  killBlow: Blow | null;
  fall: FallChoice | null;
  readonly maxHp: number;
  /** 每塊方塊屬於哪一塊殘肢（-1 是還在身上） */
  chunkOf: number[];
  chunks: Chunk[];
  /** 英雄用自己的造型，不換成模型 */
  readonly hero: HeroLook | null;
  /** 模型人物（SPEC §10.4）：有模型、設定開著時用它取代方塊人 */
  model: MeshFigure | null;
  /** 目前的派系色（給模型用） */
  readonly team: Color;
  dead: boolean;
  stumpUntil: number;
  stumpDrops: number;
}

/** 最近一次被打中的傷害，陣亡時用來決定怎麼死 */
interface Blow {
  readonly by: 'melee' | 'projectile' | 'blast' | 'burn';
  readonly amount: number;
  readonly sourceId: number;
  readonly blast: Vec3 | null;
}

/**
 * 所有兵種的方塊人（SPEC §10）：所有人的所有方塊用一個 InstancedMesh、一次繪製。
 * 只讀單位的公開狀態和事件，不改任何東西。
 */
export class FigureLayer {
  readonly mesh: InstancedMesh;
  /** 被建築擋住時的剪影：和 mesh 共用每個方塊的位置，顏色是隊伍顏色（SPEC §10） */
  readonly silhouette: InstancedMesh;
  /** 模型人物（SPEC §10.4）放在這裡 */
  readonly models = new Group();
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
  private readonly blows = new Map<number, Blow>();
  private lastBlast: Vec3 | null = null;
  private readonly worldPos = new Vector3();

  /** indices 是 everyone 裡要畫成方塊人的人；sink 接收斷口和殘肢噴出的血（沒有就不噴） */
  /** looks：單位編號 → 英雄造型；沒有的人用兵種的造型 */
  constructor(everyone: readonly UnitView[], indices: readonly number[], private readonly sink: BloodSink | null = null, looks: ReadonlyMap<number, HeroLook> = new Map()) {
    let count = 0;
    for (const index of indices) {
      const u = everyone[index]!;
      const kind = u.def.kind as FigureKind;
      const hero = looks.get(u.id);
      const parts = hero ? HERO_KITS[hero] : KITS[kind];
      this.figures.push({
        index, kind, parts, local: parts.map(partMatrix), first: count, size: figureScale(u.def), pounceAt: -99, pouncePhase: '',
        stride: (u.id * 0.37) % 1, last: null, hitAt: -99, blockAt: -99, staggerAt: -99, knockAt: -99,
        diedAt: u.status === 'dead' ? -99 : null, lying: u.status === 'dead' ? 1 : 0, look: '',
        mode: '', blendAt: -99, shown: makeBones(), from: makeBones(),
        cut: null, cutDone: false, cutFrom: null, cutSource: null, killBlow: null, fall: null, maxHp: u.def.maxHp, chunkOf: parts.map(() => -1), chunks: [], hero: hero ?? null, model: null, team: new Color(), dead: false, stumpUntil: -99, stumpDrops: 0,
      });
      count += parts.length;
    }
    for (const f of this.figures) this.byId.set(everyone[f.index]!.id, f);
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), figureMaterial(), Math.max(1, count));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    if (count === 0) this.mesh.setMatrixAt(0, HIDDEN);
    this.silhouette = new InstancedMesh(this.mesh.geometry, silhouetteMaterial(), Math.max(1, count));
    this.silhouette.instanceMatrix = this.mesh.instanceMatrix;
    this.silhouette.frustumCulled = false;
    // 在其他半透明的東西（霧片、火）之後畫
    this.silhouette.renderOrder = 20;
    for (const f of this.figures) this.paint(f, everyone[f.index]!);
  }

  /** 被打中和盾擋下的反應；陣亡時依致命一擊決定要不要斷肢、炸碎 */
  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'explosion') this.lastBlast = e.point;
      else if (e.type === 'damage') {
        const f = this.byId.get(e.targetId);
        if (f) f.hitAt = this.time;
        this.blows.set(e.targetId, { by: e.by, amount: e.amount, sourceId: e.sourceId, blast: e.by === 'blast' ? this.lastBlast : null });
      } else if (e.type === 'death') {
        const f = this.byId.get(e.unitId);
        const blow = this.blows.get(e.unitId) ?? null;
        this.blows.delete(e.unitId);
        if (f && f.diedAt === null) {
          f.cut = decideCut(e.unitId, f.maxHp, blow);
          f.cutFrom = blow?.blast ?? null;
          f.cutSource = blow && !blow.blast ? blow.sourceId : null;
          f.killBlow = blow;
        }
      } else if (e.type === 'blocked') {
        const f = this.byId.get(e.targetId);
        if (f) f.blockAt = this.time;
      } else if (e.type === 'staggered') {
        const f = this.byId.get(e.unitId);
        if (f) f.staggerAt = this.time;
      } else if (e.type === 'knockedDown') {
        const f = this.byId.get(e.unitId);
        if (f) f.knockAt = this.time;
      }
    }
  }

  private paint(f: Figure, u: UnitView): void {
    const dead = u.status === 'dead';
    const look = `${dead}|${u.routed}`;
    if (f.look === look) return;
    f.look = look;
    // 每個人的衣服深淺差一點，整隊看起來不會一模一樣
    const shade = (((u.id * 2654435761) >>> 0) / 4294967296 - 0.5) * 2 * CLOTH_SHADE;
    const team = new Color(COLORS.team[u.team]).offsetHSL(0, 0, shade);
    const trim = new Color(COLORS.accent[u.team]);
    if (u.captain) team.lerp(new Color(COLORS.captain), 0.35);
    if (u.routed) {
      team.lerp(new Color(COLORS.routed), 0.8);
      trim.lerp(new Color(COLORS.routed), 0.8);
    }
    f.team.copy(team);
    f.dead = dead;
    const corpse = new Color(COLORS.corpse);
    // 陣亡的人不畫剪影（黑色會被丟掉）
    const outline = new Color(dead ? 0 : OCCLUSION.silhouette[u.team === 'player' ? 'player' : 'enemy']);
    f.parts.forEach((p, i) => {
      this.color.set(p.paint === 'team' ? team : p.paint === 'trim' ? trim : PAINT[p.paint as Exclude<Paint, 'team' | 'trim'>]);
      if (dead) this.color.lerp(corpse, 0.55);
      this.mesh.setColorAt(f.first + i, this.color);
      this.silhouette.setColorAt(f.first + i, outline);
    });
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.silhouette.instanceColor) this.silhouette.instanceColor.needsUpdate = true;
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
      if (!f.fall) f.fall = this.fallOf(f, u, everyone);
    } else {
      // 被擊倒：往後倒下躺著，之後花 rise 秒爬起來（和 sim 的時間一致）
      const knocked = this.time - f.knockAt < POISE_RULES.down;
      const rising = !knocked && this.time - f.knockAt < POISE_RULES.down + POISE_RULES.rise;
      const down = u.pinnedBy !== null || knocked;
      const getUp = rising ? POISE_RULES.rise : REACT.getUp;
      f.lying = down ? Math.min(1, f.lying + dt / REACT.pinDown) : Math.max(0, f.lying - dt / getUp);
    }
    return {
      kind: f.kind,
      stride: f.stride,
      speed: f.lying > 0 ? 0 : speed,
      ready: u.foe !== null && !u.routed,
      action: dead || f.lying > 0.5 ? null : action,
      pounce: dead ? null : pounce,
      aimPitch,
      // 踉蹌時受擊的反應拉長到踉蹌結束
      flinch: Math.max(0, 1 - (this.time - f.hitAt) / REACT.flinch, 1 - (this.time - f.staggerAt) / (POISE_RULES.stumble + 0.15)),
      block: Math.max(0, 1 - (this.time - f.blockAt) / REACT.block),
      fallen: f.lying,
      dead,
      // 每個人的呼吸錯開，不會整隊一起動
      time: this.time + u.id * 1.7,
      // 載入時就已陣亡的人直接躺好
      diedFor: dead ? this.time - (f.diedAt ?? this.time) : 0,
      ...(dead && f.fall ? { fall: f.fall.fall } : {}),
    };
  }

  /** 依致命一擊的方向決定往哪裡倒（只影響畫面） */
  private fallOf(f: Figure, u: UnitView, everyone: readonly UnitView[]): FallChoice {
    const b = f.killBlow;
    const source = b && !b.blast ? everyone.find((o) => o.id === b.sourceId) : undefined;
    const from = b?.blast ?? source?.pos ?? null;
    return chooseFall(u.id, f.maxHp, u.pos, u.facing, b ? { by: b.by, amount: b.amount, from } : null);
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
        if (f.model) f.model.visible = false;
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
      // 被擊飛的人轉身面向打來的方向，往後飛才是遠離
      const facing = u.status === 'dead' && f.fall?.facing != null ? f.fall.facing : pose.facing;
      this.unit.compose(this.pos, this.quat.setFromAxisAngle(UP, facing), this.scale.set(size, size, size));
      const model = this.modelOf(f);
      if (f.cut && !f.cutDone) this.sever(f, u, everyone);
      if (f.chunks.length > 0) this.moveChunks(f, u, dt);
      if (model) {
        model.look(this.modelColor(f), f.dead);
        model.pose(this.unit, this.bones);
        model.movePieces();
        model.visible = true;
        // 身體的方塊不畫；武器、盾和弓仍是方塊，平移到模型的手上（用模型自己武器的人連武器也不畫）
        const own = ownWeapon(f.kind, modelFor(f.kind, f.hero !== null)!);
        f.parts.forEach((p, i) => {
          if (p.bone <= BONE.footR || (own && p.bone === BONE.weapon)) {
            this.mesh.setMatrixAt(f.first + i, HIDDEN);
            return;
          }
          const c = f.chunkOf[i]!;
          if (c >= 0) {
            const chunk = f.chunks[c]!;
            chunkMatrix(chunk, chunk.parts.indexOf(i), this.tmp);
          } else {
            const shift = p.bone === BONE.weapon ? model.shiftR : model.shiftL;
            this.tmp.makeTranslation(shift.x, shift.y, shift.z).multiply(this.bones[p.bone]!).multiply(f.local[i]!).premultiply(this.unit);
          }
          this.mesh.setMatrixAt(f.first + i, this.tmp);
        });
        if (this.time < f.stumpUntil) this.bleedStump(f, u, dt);
        continue;
      }
      if (f.model) f.model.visible = false;
      f.parts.forEach((p, i) => {
        const c = f.chunkOf[i]!;
        if (c >= 0) {
          const chunk = f.chunks[c]!;
          chunkMatrix(chunk, chunk.parts.indexOf(i), this.tmp);
        } else this.tmp.multiplyMatrices(this.unit, this.bones[p.bone]!).multiply(f.local[i]!);
        this.mesh.setMatrixAt(f.first + i, this.tmp);
      });
      if (this.time < f.stumpUntil) this.bleedStump(f, u, dt);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 陣亡的這一刻：把斷下來的部位從目前的姿勢分開，往遠離攻擊者（或爆炸）的方向飛出去 */
  private sever(f: Figure, u: UnitView, everyone: readonly UnitView[]): void {
    f.cutDone = true;
    const groups = cutGroups(f.cut, BONE_COUNT);
    const members = new Map<number, number[]>();
    f.parts.forEach((p, i) => {
      const g = groups[p.bone]!;
      if (g < 0) return;
      const list = members.get(g) ?? [];
      list.push(i);
      members.set(g, list);
    });
    const rng = new Rng(u.id * 7919 + 17);
    const G = GORE.gib;
    const pick = (r: readonly [number, number]): number => rng.range(r[0], r[1]);
    const source = f.cutSource === null ? null : everyone.find((o) => o.id === f.cutSource) ?? null;
    const from = f.cutFrom ? toThree(f.cutFrom, new Vector3()) : source ? toThree({ ...source.pos, z: 0 }, new Vector3()) : null;
    const gib = f.cut === 'gib';
    for (const [g, parts] of [...members.entries()].sort((a, b) => a[0] - b[0])) {
      const worlds = parts.map((i) => new Matrix4().multiplyMatrices(this.unit, this.bones[f.parts[i]!.bone]!).multiply(f.local[i]!));
      const center = worlds.reduce((sum, w) => sum.add(this.worldPos.setFromMatrixPosition(w)), new Vector3()).divideScalar(worlds.length);
      // 水平方向：從爆炸點或攻擊者往外，加上一點隨機
      const away = from ? new Vector3(center.x - from.x, 0, center.z - from.z) : new Vector3();
      if (away.lengthSq() < 1e-6) away.set(1, 0, 0).applyAxisAngle(UP, rng.range(0, Math.PI * 2));
      away.normalize().applyAxisAngle(UP, rng.range(-0.6, 0.6));
      // 盾、武器（第 1、2 塊）只是掉下來
      const k = !gib && g > 0 ? 0.35 : 1;
      const vel = away.multiplyScalar(pick(gib ? G.blastSpeed : G.cutSpeed) * k).setY(pick(gib ? G.blastUp : G.cutUp) * k);
      const spin = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize().multiplyScalar(pick(G.spin) * k);
      f.chunks.push(makeChunk(parts, worlds, vel, spin));
      for (const i of parts) f.chunkOf[i] = f.chunks.length - 1;
    }
    // 模型人物：殘肢用模型的部位
    const model = this.modelOf(f);
    if (model) {
      const boneChunk = new Map<number, number>();
      f.parts.forEach((p, i) => {
        if (!boneChunk.has(p.bone)) boneChunk.set(p.bone, f.chunkOf[i]!);
      });
      model.sever((bone) => boneChunk.get(bone) ?? -1, f.chunks);
    }
    if (stumpBone(f.cut) !== null) f.stumpUntil = this.time + GORE.stump.seconds;
  }

  /** 這個人現在要不要畫成模型；要的話（模型載好時）建立 */
  private modelOf(f: Figure): MeshFigure | null {
    if (!MESH_FIGURES.on) return null;
    const id = modelFor(f.kind, f.hero !== null);
    if (!id) return null;
    if (f.model) return f.model;
    const template = meshTemplate(id);
    if (!template) return null;
    f.model = new MeshFigure(template, this.models, ownWeapon(f.kind, id));
    return f.model;
  }

  /** 模型布料的顏色：小兵是派系色，英雄是個人主色（草藥婦、湖的化身用她們方塊人的主色） */
  private modelColor(f: Figure): Color {
    const main = f.hero ? HERO_COLORS[f.hero][0] : f.kind === 'herbalist' ? 'tan' : f.kind === 'maiden' ? 'white' : null;
    return main ? this.color.set(PAINT[main as Exclude<Paint, 'team' | 'trim'>]) : f.team;
  }

  /** 殘肢在空中留下血滴，彈跳、停在地上 */
  private moveChunks(f: Figure, u: UnitView, dt: number): void {
    const terrain = this.terrain;
    if (!terrain) return;
    const kind = bloodOf(u);
    for (const c of f.chunks) {
      if (c.resting) continue;
      stepChunk(c, dt, (x, z) => terrain.heightAt(x, -z));
      if (!this.sink) continue;
      c.trail += dt * GORE.trail.rate;
      for (; c.trail >= 1; c.trail--) this.sink.bleed(kind, toSim(c.pos), { x: c.vel.x * 0.2, y: -c.vel.z * 0.2, z: -0.5 });
    }
  }

  /** 斷口（脖子、肩膀）往上噴血，越來越少 */
  private bleedStump(f: Figure, u: UnitView, dt: number): void {
    const bone = stumpBone(f.cut);
    if (bone === null || !this.sink) return;
    const left = (f.stumpUntil - this.time) / GORE.stump.seconds;
    f.stumpDrops += dt * GORE.stump.rate * left;
    if (f.stumpDrops < 1) return;
    this.worldPos.setFromMatrixPosition(this.tmp.multiplyMatrices(this.unit, this.bones[bone]!));
    const at = toSim(this.worldPos);
    const kind = bloodOf(u);
    // 用時間做角度，不用亂數
    for (; f.stumpDrops >= 1; f.stumpDrops--) {
      const a = (this.time * 23.1 + f.stumpDrops * 2.4) % (Math.PI * 2);
      this.sink.bleed(kind, at, { x: Math.cos(a) * 0.9, y: Math.sin(a) * 0.9, z: 1.2 + 1.6 * left });
    }
  }
}
