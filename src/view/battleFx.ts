import {
  BoxGeometry, BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4,
  MeshBasicMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3,
} from 'three';
import type { Object3D } from 'three';
import type { BattleView } from '../sim/battle';
import type { SimEvent } from '../sim/events';
import type { Vec3 } from '../sim/math';
import { toThree } from './coords';
import { unitPose } from './unitPose';
import { COLORS } from './viewConfig';

const MAX_ARROWS = 200;
const MAX_STUCK = 300;
const MAX_BARS = 200;
const MAX_SPARKS = 80;
/** 箭的長度、尾跡相當於幾秒的飛行距離 */
const ARROW_LENGTH = 0.9;
const TRAIL_SECONDS = 0.12;
/** 命中提示和誤傷線顯示多久（秒） */
const SPARK_SECONDS = 0.45;
const FRIENDLY_SECONDS = 3;
const MAX_FRIENDLY_LINES = 20;
const BAR = { width: 0.9, height: 0.11, lift: 0.45 } as const;
const X_AXIS = new Vector3(1, 0, 0);

function instanced(geometry: BufferGeometry, color: number, count: number): InstancedMesh {
  const mesh = new InstancedMesh(geometry, new MeshBasicMaterial({ color }), count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

/** 每幀重畫的空中線段 */
export class AirLines {
  readonly mesh: LineSegments;
  private readonly positions: BufferAttribute;
  private count = 0;
  private readonly v = new Vector3();

  constructor(color: number, private readonly capacity: number, onTop = false) {
    this.positions = new BufferAttribute(new Float32Array(capacity * 6), 3);
    this.positions.setUsage(DynamicDrawUsage);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setDrawRange(0, 0);
    // onTop：不會被地形遮住，用來顯示重要提示
    this.mesh = new LineSegments(geometry, new LineBasicMaterial({ color, depthTest: !onTop }));
    this.mesh.frustumCulled = false;
    // 不檢查深度的線必須最後才畫，否則會被之後畫的地形蓋掉
    if (onTop) this.mesh.renderOrder = 2;
  }

  begin(): void {
    this.count = 0;
  }

  add(a: Vec3, b: Vec3): void {
    if (this.count >= this.capacity * 2) return;
    for (const p of [a, b]) {
      toThree(p, this.v);
      this.positions.setXYZ(this.count++, this.v.x, this.v.y, this.v.z);
    }
  }

  end(): void {
    this.mesh.geometry.setDrawRange(0, this.count);
    this.positions.needsUpdate = true;
  }
}

type SparkKind = 'hit' | 'blocked' | 'friendly';

/** 箭、血條、命中提示和誤傷線。只顯示 sim 已經發生的事，不影響結果。 */
export class BattleFx {
  readonly objects: readonly Object3D[];
  private readonly arrows = instanced(new BoxGeometry(ARROW_LENGTH, 0.05, 0.05), COLORS.arrow, MAX_ARROWS);
  private readonly stuck = instanced(new BoxGeometry(ARROW_LENGTH, 0.05, 0.05), COLORS.arrow, MAX_STUCK);
  private readonly trails = new AirLines(COLORS.trail, MAX_ARROWS);
  private readonly friendlyLines = new AirLines(COLORS.friendly, MAX_FRIENDLY_LINES, true);
  private readonly barBack = instanced(new PlaneGeometry(BAR.width, BAR.height), COLORS.healthBack, MAX_BARS);
  private readonly bars = {
    player: instanced(new PlaneGeometry(1, BAR.height * 0.7), COLORS.health.player, MAX_BARS),
    enemy: instanced(new PlaneGeometry(1, BAR.height * 0.7), COLORS.health.enemy, MAX_BARS),
  };
  private readonly sparkMeshes: Readonly<Record<SparkKind, InstancedMesh>> = {
    hit: instanced(new SphereGeometry(0.16, 8, 6), COLORS.hit, MAX_SPARKS),
    blocked: instanced(new BoxGeometry(0.3, 0.3, 0.06), COLORS.blocked, MAX_SPARKS),
    friendly: instanced(new SphereGeometry(0.28, 8, 6), COLORS.friendly, MAX_SPARKS),
  };
  private sparks: { kind: SparkKind; point: Vec3; age: number }[] = [];
  private friendly: { from: Vec3; to: Vec3; age: number }[] = [];
  private stuckNext = 0;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly direction = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();

  constructor() {
    this.objects = [
      this.arrows,
      this.stuck,
      this.trails.mesh,
      this.friendlyLines.mesh,
      this.barBack,
      this.bars.player,
      this.bars.enemy,
      ...Object.values(this.sparkMeshes),
    ];
    // 血條要畫在底色前面
    this.bars.player.renderOrder = 1;
    this.bars.enemy.renderOrder = 1;
  }

  /** 處理這一拍發生的事 */
  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'arrowLanded') this.stick(e.point, e.velocity);
      else if (e.type === 'blocked') this.spark('blocked', e.point);
      else if (e.type === 'damage') {
        this.spark(e.friendly ? 'friendly' : 'hit', e.point);
        if (e.friendly && e.origin) {
          this.friendly.push({ from: e.origin, to: e.point, age: 0 });
          if (this.friendly.length > MAX_FRIENDLY_LINES) this.friendly.shift();
        }
      }
    }
  }

  private spark(kind: SparkKind, point: Vec3): void {
    this.sparks.push({ kind, point, age: 0 });
    if (this.sparks.length > MAX_SPARKS) this.sparks.shift();
  }

  private orient(at: Vec3, velocity: Vec3): Matrix4 {
    toThree(velocity, this.direction).normalize();
    this.rotation.setFromUnitVectors(X_AXIS, this.direction);
    return this.matrix.compose(toThree(at, this.position), this.rotation, this.scale.set(1, 1, 1));
  }

  /** 插在地上或障礙物上的箭；超過上限時，從最舊的開始取代 */
  private stick(point: Vec3, velocity: Vec3): void {
    const i = this.stuckNext++ % MAX_STUCK;
    this.stuck.setMatrixAt(i, this.orient(point, velocity));
    this.stuck.count = Math.min(this.stuckNext, MAX_STUCK);
    this.stuck.instanceMatrix.needsUpdate = true;
  }

  /** seconds 是畫面經過的時間；暫停時傳入 0 */
  update(view: BattleView, alpha: number, seconds: number, camera: Quaternion, showBars: (id: number) => boolean): void {
    this.drawArrows(view, alpha);
    this.drawBars(view, alpha, camera, showBars);
    this.drawSparks(seconds, camera);
  }

  private drawArrows(view: BattleView, alpha: number): void {
    this.trails.begin();
    let n = 0;
    for (const a of view.arrows.slice(0, MAX_ARROWS)) {
      const at = {
        x: a.prevPos.x + (a.pos.x - a.prevPos.x) * alpha,
        y: a.prevPos.y + (a.pos.y - a.prevPos.y) * alpha,
        z: a.prevPos.z + (a.pos.z - a.prevPos.z) * alpha,
      };
      this.arrows.setMatrixAt(n++, this.orient(at, a.velocity));
      const v = a.velocity;
      this.trails.add(at, { x: at.x - v.x * TRAIL_SECONDS, y: at.y - v.y * TRAIL_SECONDS, z: at.z - v.z * TRAIL_SECONDS });
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
    this.trails.end();
  }

  private drawBars(view: BattleView, alpha: number, camera: Quaternion, show: (id: number) => boolean): void {
    let back = 0;
    const fill = { player: 0, enemy: 0 };
    const right = this.direction.set(1, 0, 0).applyQuaternion(camera).clone();
    for (const u of view.units) {
      if ((u.hp >= u.def.maxHp && !show(u.id)) || back >= MAX_BARS) continue;
      const { foot } = unitPose(u, view.terrain, alpha);
      const top = toThree({ ...foot, z: foot.z + u.def.bodyHeight + BAR.lift }, this.position).clone();
      this.matrix.compose(top, camera, this.scale.set(1, 1, 1));
      this.barBack.setMatrixAt(back++, this.matrix);
      const ratio = Math.max(0.02, u.hp / u.def.maxHp);
      const width = (BAR.width - 0.06) * ratio;
      top.addScaledVector(right, -(BAR.width - 0.06 - width) / 2);
      this.matrix.compose(top, camera, this.scale.set(width, 1, 1));
      this.bars[u.team].setMatrixAt(fill[u.team]++, this.matrix);
    }
    this.barBack.count = back;
    this.bars.player.count = fill.player;
    this.bars.enemy.count = fill.enemy;
    for (const m of [this.barBack, this.bars.player, this.bars.enemy]) m.instanceMatrix.needsUpdate = true;
  }

  private drawSparks(seconds: number, camera: Quaternion): void {
    const count: Record<SparkKind, number> = { hit: 0, blocked: 0, friendly: 0 };
    for (const s of this.sparks) s.age += seconds;
    this.sparks = this.sparks.filter((s) => s.age < SPARK_SECONDS);
    for (const s of this.sparks) {
      const k = 1 - s.age / SPARK_SECONDS;
      this.matrix.compose(toThree(s.point, this.position), camera, this.scale.set(k, k, k));
      this.sparkMeshes[s.kind].setMatrixAt(count[s.kind]++, this.matrix);
    }
    for (const kind of Object.keys(count) as SparkKind[]) {
      this.sparkMeshes[kind].count = count[kind];
      this.sparkMeshes[kind].instanceMatrix.needsUpdate = true;
    }
    this.friendlyLines.begin();
    for (const f of this.friendly) f.age += seconds;
    this.friendly = this.friendly.filter((f) => f.age < FRIENDLY_SECONDS);
    for (const f of this.friendly) this.friendlyLines.add(f.from, f.to);
    this.friendlyLines.end();
  }
}
