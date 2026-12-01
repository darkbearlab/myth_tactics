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
const ONE = new Vector3(1, 1, 1);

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

/** 所有單位：身體、面向和各兵種裝備各用一次繪製 */
export class UnitsLayer {
  readonly objects: readonly Object3D[];
  private readonly bodies: InstancedMesh;
  private readonly noses: InstancedMesh;
  private readonly gear: GearLayer[] = [];
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(units: readonly UnitView[]) {
    const def = units[0]?.def;
    if (!def) throw new Error('no units');
    const body = new CapsuleGeometry(def.radius, def.bodyHeight - def.radius * 2, 4, 10).translate(0, def.bodyHeight / 2, 0);
    const nose = new BoxGeometry(def.radius * 1.3, 0.14, 0.2).translate(def.radius * 1.1, def.bodyHeight * 0.82, 0);
    this.bodies = this.layer(body, 0xffffff, units.length);
    this.noses = this.layer(nose, COLORS.gear, units.length);
    const color = new Color();
    units.forEach((u, i) => this.bodies.setColorAt(i, color.setHex(COLORS.team[u.team])));
    for (const kind of Object.keys(GEAR) as UnitKind[]) {
      const members = units.flatMap((u, i) => (u.def.kind === kind ? [i] : []));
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

  update(units: readonly UnitView[], terrain: TerrainQuery, alpha: number): void {
    units.forEach((u, i) => {
      const pose = unitPose(u, terrain, alpha);
      toThree(pose.foot, this.position);
      // sim 的角度從東往北增加，正好等於繞 Three.js 的 Y 軸旋轉
      this.rotation.setFromAxisAngle(UP, pose.facing);
      this.matrix.compose(this.position, this.rotation, ONE);
      this.bodies.setMatrixAt(i, this.matrix);
      this.noses.setMatrixAt(i, this.matrix);
    });
    for (const g of this.gear) {
      g.members.forEach((unitIndex, k) => {
        this.bodies.getMatrixAt(unitIndex, this.matrix);
        g.mesh.setMatrixAt(k, this.matrix);
      });
      g.mesh.instanceMatrix.needsUpdate = true;
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.noses.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.bodies, this.noses, ...this.gear.map((g) => g.mesh)]) {
      m.geometry.dispose();
      (m.material as MeshLambertMaterial).dispose();
      m.dispose();
    }
  }
}
