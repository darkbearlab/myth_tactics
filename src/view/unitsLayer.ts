import {
  BoxGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial,
  Quaternion, SphereGeometry, Vector3,
} from 'three';
import type { BufferGeometry, Object3D } from 'three';
import type { UnitDef, UnitKind } from '../sim/data/units';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { UnitView } from '../sim/unit';
import type { SimEvent } from '../sim/events';
import { toThree } from './coords';
import { FigureLayer, isFigureKind } from './figures/figureLayer';
import { CAPTAIN_FIGURE_SCALE } from './figures/figureSpec';
import type { FigureKind } from './figures/pose';
import { unitPose } from './unitPose';
import { COLORS } from './viewConfig';

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(0, 0, 1);
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/** 隊長頭上的倒三角標記：大小和離頭頂的高度（公尺） */
const CREST = { radius: 0.42, height: 0.7, lift: 0.75 } as const;
/** 隊長的身體和裝備畫得比較大；只是畫面效果，碰撞大小不變 */
const CAPTAIN_SCALE = new Vector3(1.2, 1.3, 1.2);
const NORMAL_SCALE = new Vector3(1, 1, 1);

/** 出手時身體前後移動的距離（公尺）；只是畫面效果 */
const PULL_BACK = 0.15;
const LUNGE = 0.35;

/** 各兵種的裝備外形。原點在腳底、面向 +x；+z 是單位的右側。 */
const GEAR: Readonly<Record<Exclude<UnitKind, FigureKind>, (d: UnitDef) => BufferGeometry>> = {
  // 兩側短刃
  skirmisher: (d) => new BoxGeometry(0.8, 0.07, 0.95).translate(0.3, d.bodyHeight * 0.45, 0),
  // 肩上扛著粗重的長棍
  giant: (d) => new CylinderGeometry(0.26, 0.13, 2.6, 7).rotateZ(-0.9).translate(0.7, d.bodyHeight * 0.75, 0.75),
  // 背上的方形炸藥包
  sapper: (d) => new BoxGeometry(0.34, 0.7, 0.62).translate(-d.radius - 0.1, d.bodyHeight * 0.6, 0),
  // 右手舉著圓形榴彈
  grenadier: (d) => new SphereGeometry(0.2, 8, 6).translate(0.3, d.bodyHeight * 0.95, 0.5),
  // 基礎怪（SPEC §4.4）：雜兵拿短棍、壯漢有大拳頭、疾行者頭上一根尖角、撲倒者前伸的爪子
  grunt: (d) => new BoxGeometry(0.6, 0.08, 0.08).translate(0.35, d.bodyHeight * 0.5, 0.35),
  hulk: (d) => new SphereGeometry(0.32, 8, 6).translate(d.radius + 0.15, d.bodyHeight * 0.45, 0),
  runner: (d) => new ConeGeometry(0.12, 0.5, 5).translate(0, d.bodyHeight + 0.2, 0),
  pouncer: (d) => new ConeGeometry(0.16, 0.6, 5).rotateZ(-Math.PI / 2).translate(d.radius + 0.3, d.bodyHeight * 0.55, 0),
};

/** 相同兵種合併繪製；members 是 everyone 裡的位置 */
interface KindLayer {
  readonly body: InstancedMesh;
  readonly nose: InstancedMesh;
  readonly gear: InstancedMesh;
  readonly members: readonly number[];
}

/** 出手動作造成的前後位移 */
function lunge(u: UnitView): number {
  const a = u.action;
  if (!a || a.kind !== 'melee') return 0;
  const done = 1 - a.ticksLeft / a.ticksTotal;
  return a.phase === 'windup' ? -PULL_BACK * done : LUNGE * Math.max(0, 1 - done * 2.5);
}

/** 所有單位：每個兵種的身體、面向和裝備各用一次繪製；陣亡者會變成躺下的灰色身體 */
export class UnitsLayer {
  readonly objects: readonly Object3D[];
  private readonly layers: KindLayer[] = [];
  private readonly fallen = new Set<number>();
  /** 目前畫成潰散顏色的人 */
  private readonly faded = new Set<number>();
  /** 隊長頭上的標記；captains 是 everyone 裡的位置 */
  private readonly crest: InstancedMesh;
  /** 盾衛、長柄手、弓手畫成方塊人（figures/） */
  private readonly figures: FigureLayer;
  private readonly captains: readonly number[];
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly tilt = new Quaternion();

  /** everyone 要包含陣亡和還沒進場的人，順序不會改變 */
  constructor(everyone: readonly UnitView[]) {
    const color = new Color();
    this.figures = new FigureLayer(everyone, everyone.flatMap((u, i) => (isFigureKind(u.def.kind) ? [i] : [])));
    for (const kind of Object.keys(GEAR) as Exclude<UnitKind, FigureKind>[]) {
      const members = everyone.flatMap((u, i) => (u.def.kind === kind ? [i] : []));
      const def = members.length > 0 ? everyone[members[0]!]!.def : null;
      if (!def) continue;
      const n = members.length;
      const body = new CapsuleGeometry(def.radius, def.bodyHeight - def.radius * 2, 4, 10).translate(0, def.bodyHeight / 2, 0);
      const nose = new BoxGeometry(def.radius * 1.3, 0.14, 0.2).translate(def.radius * 1.1, def.bodyHeight * 0.82, 0);
      const layer = {
        body: this.layer(body, 0xffffff, n),
        nose: this.layer(nose, COLORS.gear, n),
        gear: this.layer(GEAR[kind](def), COLORS.gear, n),
        members,
      };
      members.forEach((i, k) => {
        const u = everyone[i]!;
        color.setHex(COLORS.team[u.team]);
        // 隊長的身體帶一點金色
        if (u.captain) color.lerp(new Color(COLORS.captain), 0.35);
        layer.body.setColorAt(k, color);
      });
      this.layers.push(layer);
    }
    this.captains = everyone.flatMap((u, i) => (u.captain ? [i] : []));
    const cone = new ConeGeometry(CREST.radius, CREST.height, 4).rotateX(Math.PI);
    this.crest = this.layer(cone, COLORS.captain, Math.max(1, this.captains.length));
    if (this.captains.length === 0) this.crest.setMatrixAt(0, HIDDEN);
    this.objects = [...this.layers.flatMap((l) => [l.body, l.nose, l.gear]), this.figures.mesh, this.crest];
  }

  private layer(geometry: BufferGeometry, color: number, count: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ color }), count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // 單位分散在整張地圖上，不值得每幀重算整體範圍
    mesh.frustumCulled = false;
    return mesh;
  }

  /** 被打中、盾擋下的事件，給方塊人做反應動作 */
  onEvents(events: readonly SimEvent[]): void {
    this.figures.onEvents(events);
  }

  /**
   * visible 是 false 的人不畫（戰爭迷霧中的敵人）；陣亡的人照樣畫。
   * seconds 是這一幀經過的戰鬥秒數（暫停時是 0），用來播放方塊人的動作
   */
  update(everyone: readonly UnitView[], terrain: TerrainQuery, alpha: number, visible: (id: number) => boolean = () => true, seconds = 0): void {
    this.figures.update(everyone, terrain, alpha, visible, seconds);
    for (const l of this.layers) {
      l.members.forEach((i, k) => {
        const u = everyone[i]!;
        if (u.status === 'active' && !visible(u.id)) for (const mesh of [l.body, l.nose, l.gear]) mesh.setMatrixAt(k, HIDDEN);
        else this.place(u, l, k, terrain, alpha);
      });
      for (const mesh of [l.body, l.nose, l.gear]) mesh.instanceMatrix.needsUpdate = true;
    }
    this.captains.forEach((i, k) => {
      const u = everyone[i]!;
      if (u.status !== 'active') {
        this.crest.setMatrixAt(k, HIDDEN);
        return;
      }
      const pose = unitPose(u, terrain, alpha);
      toThree(pose.foot, this.position);
      this.position.y += u.def.bodyHeight * (isFigureKind(u.def.kind) ? CAPTAIN_FIGURE_SCALE : CAPTAIN_SCALE.y) + CREST.lift;
      this.crest.setMatrixAt(k, this.matrix.makeTranslation(this.position.x, this.position.y, this.position.z));
    });
    this.crest.instanceMatrix.needsUpdate = true;
  }

  /** 潰散的人身體變淡；投靠其他分組後恢復 */
  private tint(u: UnitView, l: KindLayer, k: number): void {
    if (u.routed === this.faded.has(u.id)) return;
    if (u.routed) this.faded.add(u.id);
    else this.faded.delete(u.id);
    const base = new Color(COLORS.team[u.team]);
    l.body.setColorAt(k, u.routed ? base.lerp(new Color(COLORS.routed), 0.8) : base);
    if (l.body.instanceColor) l.body.instanceColor.needsUpdate = true;
  }

  private place(u: UnitView, l: KindLayer, k: number, terrain: TerrainQuery, alpha: number): void {
    if (u.status === 'pending') {
      for (const mesh of [l.body, l.nose, l.gear]) mesh.setMatrixAt(k, HIDDEN);
      return;
    }
    const pose = unitPose(u, terrain, u.status === 'dead' ? 1 : alpha);
    toThree(pose.foot, this.position);
    // sim 的角度從東往北增加，正好等於繞 Three.js 的 Y 軸旋轉
    this.rotation.setFromAxisAngle(UP, pose.facing);
    if (u.status === 'dead') {
      this.position.y += u.def.radius;
      this.rotation.multiply(this.tilt.setFromAxisAngle(SIDE, Math.PI / 2));
      l.body.setMatrixAt(k, this.matrix.makeRotationFromQuaternion(this.rotation).setPosition(this.position));
      l.nose.setMatrixAt(k, HIDDEN);
      l.gear.setMatrixAt(k, HIDDEN);
      if (!this.fallen.has(u.id)) {
        this.fallen.add(u.id);
        l.body.setColorAt(k, new Color(COLORS.team[u.team]).lerp(new Color(COLORS.corpse), 0.75));
        if (l.body.instanceColor) l.body.instanceColor.needsUpdate = true;
      }
      return;
    }
    this.tint(u, l, k);
    const push = lunge(u);
    this.position.x += Math.cos(pose.facing) * push;
    this.position.z -= Math.sin(pose.facing) * push;
    this.matrix.compose(this.position, this.rotation, u.captain ? CAPTAIN_SCALE : NORMAL_SCALE);
    for (const mesh of [l.body, l.nose, l.gear]) mesh.setMatrixAt(k, this.matrix);
  }
}
