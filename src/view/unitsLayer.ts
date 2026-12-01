import {
  BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial,
  Quaternion, TorusGeometry, Vector3,
} from 'three';
import type { BufferGeometry, Object3D } from 'three';
import type { UnitDef, UnitKind } from '../sim/data/units';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { UnitView } from '../sim/unit';
import { toThree } from './coords';
import { unitPose } from './unitPose';
import { COLORS } from './viewConfig';

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(0, 0, 1);
const ONE = new Vector3(1, 1, 1);
const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/** 出手時身體前後移動的距離（公尺）；只是畫面效果 */
const PULL_BACK = 0.15;
const LUNGE = 0.35;

/** 各兵種的裝備外形。原點在腳底、面向 +x；+z 是單位的右側。 */
const GEAR: Readonly<Record<UnitKind, (d: UnitDef) => BufferGeometry>> = {
  // 大盾：擋在正面
  guard: (d) => new BoxGeometry(0.1, 1, 0.78).translate(d.radius + 0.12, d.bodyHeight * 0.5, -0.08),
  // 長柄：從右手往前上方伸出
  polearm: (d) => new CylinderGeometry(0.045, 0.045, 3, 6).rotateZ(-0.5).translate(0.5, d.bodyHeight * 0.85, 0.42),
  // 兩側短刃
  skirmisher: (d) => new BoxGeometry(0.8, 0.07, 0.95).translate(0.3, d.bodyHeight * 0.45, 0),
  // 弓：左側的直立弧形
  archer: (d) => new TorusGeometry(0.55, 0.045, 6, 14, Math.PI).rotateZ(-Math.PI / 2).translate(0.15, d.bodyHeight * 0.6, -0.48),
};

interface GearLayer {
  readonly mesh: InstancedMesh;
  readonly members: readonly number[];
}

/** 出手動作造成的前後位移 */
function lunge(u: UnitView): number {
  const a = u.action;
  if (!a || a.kind !== 'melee') return 0;
  const done = 1 - a.ticksLeft / a.ticksTotal;
  return a.phase === 'windup' ? -PULL_BACK * done : LUNGE * Math.max(0, 1 - done * 2.5);
}

/** 所有單位：身體、面向和各兵種裝備各用一次繪製；陣亡者會變成躺下的灰色身體 */
export class UnitsLayer {
  readonly objects: readonly Object3D[];
  private readonly bodies: InstancedMesh;
  private readonly noses: InstancedMesh;
  private readonly gear: GearLayer[] = [];
  private readonly fallen = new Set<number>();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly tilt = new Quaternion();

  /** everyone 要包含陣亡和還沒進場的人，順序不會改變 */
  constructor(everyone: readonly UnitView[]) {
    const def = everyone[0]?.def;
    if (!def) throw new Error('no units');
    const body = new CapsuleGeometry(def.radius, def.bodyHeight - def.radius * 2, 4, 10).translate(0, def.bodyHeight / 2, 0);
    const nose = new BoxGeometry(def.radius * 1.3, 0.14, 0.2).translate(def.radius * 1.1, def.bodyHeight * 0.82, 0);
    this.bodies = this.layer(body, 0xffffff, everyone.length);
    this.noses = this.layer(nose, COLORS.gear, everyone.length);
    const color = new Color();
    everyone.forEach((u, i) => this.bodies.setColorAt(i, color.setHex(COLORS.team[u.team])));
    for (const kind of Object.keys(GEAR) as UnitKind[]) {
      const members = everyone.flatMap((u, i) => (u.def.kind === kind ? [i] : []));
      if (members.length > 0) this.gear.push({ mesh: this.layer(GEAR[kind](def), COLORS.gear, members.length), members });
    }
    this.objects = [this.bodies, this.noses, ...this.gear.map((g) => g.mesh)];
  }

  private layer(geometry: BufferGeometry, color: number, count: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ color }), count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // 單位分散在整張地圖上，不值得每幀重算整體範圍
    mesh.frustumCulled = false;
    return mesh;
  }

  update(everyone: readonly UnitView[], terrain: TerrainQuery, alpha: number): void {
    everyone.forEach((u, i) => this.place(u, i, terrain, alpha));
    for (const g of this.gear) {
      g.members.forEach((unitIndex, k) => {
        if (everyone[unitIndex]!.status === 'active') this.bodies.getMatrixAt(unitIndex, this.matrix);
        else this.matrix.copy(HIDDEN);
        g.mesh.setMatrixAt(k, this.matrix);
      });
      g.mesh.instanceMatrix.needsUpdate = true;
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.noses.instanceMatrix.needsUpdate = true;
  }

  private place(u: UnitView, i: number, terrain: TerrainQuery, alpha: number): void {
    if (u.status === 'pending') {
      this.bodies.setMatrixAt(i, HIDDEN);
      this.noses.setMatrixAt(i, HIDDEN);
      return;
    }
    const pose = unitPose(u, terrain, u.status === 'dead' ? 1 : alpha);
    toThree(pose.foot, this.position);
    // sim 的角度從東往北增加，正好等於繞 Three.js 的 Y 軸旋轉
    this.rotation.setFromAxisAngle(UP, pose.facing);
    if (u.status === 'dead') {
      this.position.y += u.def.radius;
      this.rotation.multiply(this.tilt.setFromAxisAngle(SIDE, Math.PI / 2));
      this.matrix.compose(this.position, this.rotation, ONE);
      this.bodies.setMatrixAt(i, this.matrix);
      this.noses.setMatrixAt(i, HIDDEN);
      if (!this.fallen.has(u.id)) {
        this.fallen.add(u.id);
        this.bodies.setColorAt(i, new Color(COLORS.team[u.team]).lerp(new Color(COLORS.corpse), 0.75));
        if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
      }
      return;
    }
    const push = lunge(u);
    this.position.x += Math.cos(pose.facing) * push;
    this.position.z -= Math.sin(pose.facing) * push;
    this.matrix.compose(this.position, this.rotation, ONE);
    this.bodies.setMatrixAt(i, this.matrix);
    this.noses.setMatrixAt(i, this.matrix);
  }
}
