import { BoxGeometry, CapsuleGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import type { BufferGeometry, Object3D } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { UnitView } from '../sim/unit';
import { toThree } from './coords';
import { unitPose } from './unitPose';
import { COLORS } from './viewConfig';

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

/** 所有色塊只用兩次繪製：身體（膠囊）和面向（前方的小方塊） */
export class UnitsLayer {
  readonly objects: readonly Object3D[];
  private readonly bodies: InstancedMesh;
  private readonly noses: InstancedMesh;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();

  constructor(units: readonly UnitView[], groupSize: number) {
    const def = units[0]?.def;
    if (!def) throw new Error('no units');
    // 模型原點放在腳底，位置就等於 sim 的地面位置
    const body = new CapsuleGeometry(def.radius, def.bodyHeight - def.radius * 2, 4, 10);
    body.translate(0, def.bodyHeight / 2, 0);
    const nose = new BoxGeometry(def.radius * 1.4, 0.16, 0.22);
    nose.translate(def.radius * 1.2, def.bodyHeight * 0.72, 0);

    this.bodies = this.layer(body, new MeshLambertMaterial({ color: 0xffffff }), units.length);
    this.noses = this.layer(nose, new MeshLambertMaterial({ color: COLORS.facing }), units.length);
    const color = new Color();
    units.forEach((_, i) => {
      color.setHex(COLORS.groups[Math.floor(i / groupSize) % COLORS.groups.length]!);
      this.bodies.setColorAt(i, color);
    });
    this.objects = [this.bodies, this.noses];
  }

  private layer(geometry: BufferGeometry, material: MeshLambertMaterial, count: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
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
    this.bodies.instanceMatrix.needsUpdate = true;
    this.noses.instanceMatrix.needsUpdate = true;
  }
}
