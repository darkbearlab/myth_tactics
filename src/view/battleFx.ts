import {
  BoxGeometry, BufferAttribute, CircleGeometry, BufferGeometry, DynamicDrawUsage, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3,
} from 'three';
import type { Object3D } from 'three';
import type { BattleView } from '../sim/battle';
import type { SimEvent } from '../sim/events';
import type { Vec3 } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { toThree } from './coords';
import { arrowModel, chargeModel, grenadeModel } from './fx/blockModels';
import { HealFx } from './fx/healFx';
import { unitPose } from './unitPose';
import { COLORS } from './viewConfig';
import { actionBar } from './actionBar';
import type { ActionBarKind } from './actionBar';

const MAX_ARROWS = 200;
const MAX_STUCK = 300;
const MAX_BARS = 200;
const MAX_SPARKS = 80;
const MAX_GRENADES = 60;
const MAX_CHARGES = 40;
const MAX_BURSTS = 20;
const MAX_SCORCH = 60;
/** 爆炸效果顯示多久（秒） */
const BURST_SECONDS = 0.5;
/** 尾跡相當於幾秒的飛行距離 */
const TRAIL_SECONDS = 0.12;
/** 命中提示和誤傷線顯示多久（秒） */
const SPARK_SECONDS = 0.45;
const FRIENDLY_SECONDS = 3;
const MAX_FRIENDLY_LINES = 20;
const BAR = { width: 0.9, height: 0.11, lift: 0.45 } as const;
const X_AXIS = new Vector3(1, 0, 0);
/**
 * 動作條（SPEC §7.6）：生命條下面，gap 是和生命條的間距；倒地的斜紋用一段一段的亮紅表示（dash 寬、period 間隔）。
 * 只是畫面【暫定】
 */
const ACT = { height: 0.06, dash: 0.05, period: 0.1 } as const;
const MAX_DASHES = MAX_BARS * 10;

function instanced(geometry: BufferGeometry, color: number, count: number): InstancedMesh {
  return setup(new InstancedMesh(geometry, new MeshBasicMaterial({ color }), count));
}

/** 方塊模型（顏色在頂點上），受光照 */
function model(geometry: BufferGeometry, count: number): InstancedMesh {
  return setup(new InstancedMesh(geometry, new MeshLambertMaterial({ vertexColors: true }), count));
}

function setup(mesh: InstancedMesh): InstancedMesh {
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
  // 箭、榴彈和炸藥都是方塊模型（設計師在 2026-12-05 要求）
  private readonly arrows = model(arrowModel(), MAX_ARROWS);
  private readonly stuck = model(arrowModel(), MAX_STUCK);
  private readonly grenades = model(grenadeModel(), MAX_GRENADES);
  private readonly charges = model(chargeModel(), MAX_CHARGES);
  private readonly bursts = instanced(new SphereGeometry(1, 14, 10), COLORS.explosion, MAX_BURSTS);
  private readonly scorch = instanced(new CircleGeometry(1, 20).rotateX(-Math.PI / 2), COLORS.scorch, MAX_SCORCH);
  private burstList: { point: Vec3; radius: number; age: number }[] = [];
  private scorchNext = 0;
  private readonly trails = new AirLines(COLORS.trail, MAX_ARROWS);
  private readonly friendlyLines = new AirLines(COLORS.friendly, MAX_FRIENDLY_LINES, true);
  private readonly barBack = instanced(new PlaneGeometry(BAR.width, BAR.height), COLORS.healthBack, MAX_BARS);
  private readonly bars = {
    player: instanced(new PlaneGeometry(1, BAR.height * 0.7), COLORS.health.player, MAX_BARS),
    enemy: instanced(new PlaneGeometry(1, BAR.height * 0.7), COLORS.health.enemy, MAX_BARS),
  };
  private readonly actBack = instanced(new PlaneGeometry(BAR.width, ACT.height + 0.03), COLORS.healthBack, MAX_BARS);
  private readonly actFill: Readonly<Record<ActionBarKind | 'flash', InstancedMesh>> = {
    windup: instanced(new PlaneGeometry(1, ACT.height), COLORS.action.windup, MAX_BARS),
    recovery: instanced(new PlaneGeometry(1, ACT.height), COLORS.action.recovery, MAX_BARS),
    stumble: instanced(new PlaneGeometry(1, ACT.height), COLORS.action.stumble, MAX_BARS),
    down: instanced(new PlaneGeometry(1, ACT.height), COLORS.action.downDark, MAX_BARS),
    flash: instanced(new PlaneGeometry(1, ACT.height), COLORS.action.flash, MAX_BARS),
  };
  private readonly actDash = instanced(new PlaneGeometry(ACT.dash, ACT.height), COLORS.action.stumble, MAX_DASHES);
  private readonly sparkMeshes: Readonly<Record<SparkKind, InstancedMesh>> = {
    hit: instanced(new SphereGeometry(0.16, 8, 6), COLORS.hit, MAX_SPARKS),
    blocked: instanced(new BoxGeometry(0.3, 0.3, 0.06), COLORS.blocked, MAX_SPARKS),
    friendly: instanced(new SphereGeometry(0.28, 8, 6), COLORS.friendly, MAX_SPARKS),
  };
  private sparks: { kind: SparkKind; point: Vec3; age: number }[] = [];
  private friendly: { from: Vec3; to: Vec3; age: number }[] = [];
  private stuckNext = 0;
  /** 回血的綠色數字和光 */
  private readonly heal = new HealFx();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly direction = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();

  constructor() {
    this.objects = [
      this.arrows,
      this.stuck,
      this.grenades,
      this.charges,
      this.bursts,
      this.scorch,
      this.trails.mesh,
      this.friendlyLines.mesh,
      this.barBack,
      this.bars.player,
      this.bars.enemy,
      this.actBack,
      ...Object.values(this.actFill),
      this.actDash,
      ...Object.values(this.sparkMeshes),
      this.heal.root,
    ];
    const burst = this.bursts.material as MeshBasicMaterial;
    burst.transparent = true;
    burst.opacity = 0.55;
    burst.depthWrite = false;
    // 血條要畫在底色前面
    this.bars.player.renderOrder = 1;
    this.bars.enemy.renderOrder = 1;
    for (const m of Object.values(this.actFill)) m.renderOrder = 1;
    this.actDash.renderOrder = 2;
  }

  /**
   * 厚塗濾鏡（SPEC §10.2）分開畫的三類：地上的東西跟著世界畫，飛行中的東西跟著人物畫，
   * 血條、動作條、命中標記、軌跡和回血數字是遊戲標記，不套濾鏡
   */
  paintGroups(): { readonly world: readonly Object3D[]; readonly moving: readonly Object3D[]; readonly marks: readonly Object3D[] } {
    return {
      world: [this.stuck, this.scorch],
      moving: [this.arrows, this.grenades, this.charges, this.bursts],
      marks: [
        this.trails.mesh,
        this.friendlyLines.mesh,
        this.barBack,
        this.bars.player,
        this.bars.enemy,
        this.actBack,
        ...Object.values(this.actFill),
        this.actDash,
        ...Object.values(this.sparkMeshes),
        this.heal.root,
      ],
    };
  }

  /** 處理這一拍發生的事 */
  onEvents(events: readonly SimEvent[]): void {
    this.heal.onEvents(events);
    for (const e of events) {
      if (e.type === 'arrowLanded') this.stick(e.point, e.velocity);
      else if (e.type === 'explosion') this.burst(e.point, e.radius);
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

  /** 爆炸只顯示一下；離地面夠近時，會在地上留下焦痕 */
  private burst(point: Vec3, radius: number): void {
    this.burstList.push({ point, radius, age: 0 });
    if (this.burstList.length > MAX_BURSTS) this.burstList.shift();
    const i = this.scorchNext++ % MAX_SCORCH;
    this.rotation.identity();
    this.matrix.compose(toThree({ ...point, z: point.z - 0.16 }, this.position), this.rotation, this.scale.set(0.45, 1, 0.45));
    this.scorch.setMatrixAt(i, this.matrix);
    this.scorch.count = Math.min(this.scorchNext, MAX_SCORCH);
    this.scorch.instanceMatrix.needsUpdate = true;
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
  /** soldierBars：我方小兵也顯示動作條（設定，預設關閉）；敵人和英雄一律顯示 */
  /** ground：人站的高度，在橋上時是橋面 */
  update(view: BattleView, ground: TerrainQuery, alpha: number, seconds: number, camera: Quaternion, showBars: (id: number) => boolean, soldierBars = false): void {
    this.drawArrows(view, alpha);
    this.drawCharges(view);
    this.drawBursts(seconds);
    this.drawBars(view, ground, alpha, camera, showBars, soldierBars);
    this.drawSparks(seconds, camera);
    this.heal.update(view, ground, alpha, seconds);
  }

  private drawArrows(view: BattleView, alpha: number): void {
    this.trails.begin();
    let n = 0;
    let grenades = 0;
    for (const a of view.arrows) {
      const at = {
        x: a.prevPos.x + (a.pos.x - a.prevPos.x) * alpha,
        y: a.prevPos.y + (a.pos.y - a.prevPos.y) * alpha,
        z: a.prevPos.z + (a.pos.z - a.prevPos.z) * alpha,
      };
      if (a.blast) {
        if (grenades < MAX_GRENADES) this.grenades.setMatrixAt(grenades++, this.orient(at, a.velocity));
      } else if (n < MAX_ARROWS) this.arrows.setMatrixAt(n++, this.orient(at, a.velocity));
      const v = a.velocity;
      this.trails.add(at, { x: at.x - v.x * TRAIL_SECONDS, y: at.y - v.y * TRAIL_SECONDS, z: at.z - v.z * TRAIL_SECONDS });
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
    this.grenades.count = grenades;
    this.grenades.instanceMatrix.needsUpdate = true;
    this.trails.end();
  }

  private drawCharges(view: BattleView): void {
    const list = view.charges.slice(0, MAX_CHARGES);
    this.rotation.identity();
    list.forEach((c, i) => {
      this.matrix.compose(toThree(c.pos, this.position), this.rotation, this.scale.set(1, 1, 1));
      this.charges.setMatrixAt(i, this.matrix);
    });
    this.charges.count = list.length;
    this.charges.instanceMatrix.needsUpdate = true;
  }

  /** 快速擴大到實際爆炸半徑，再縮小消失 */
  private drawBursts(seconds: number): void {
    for (const b of this.burstList) b.age += seconds;
    this.burstList = this.burstList.filter((b) => b.age < BURST_SECONDS);
    this.rotation.identity();
    this.burstList.forEach((b, i) => {
      const t = b.age / BURST_SECONDS;
      const size = b.radius * Math.max(0.01, t < 0.3 ? t / 0.3 : (1 - t) / 0.7);
      this.matrix.compose(toThree(b.point, this.position), this.rotation, this.scale.set(size, size, size));
      this.bursts.setMatrixAt(i, this.matrix);
    });
    this.bursts.count = this.burstList.length;
    this.bursts.instanceMatrix.needsUpdate = true;
  }

  private drawBars(view: BattleView, ground: TerrainQuery, alpha: number, camera: Quaternion, show: (id: number) => boolean, soldierBars: boolean): void {
    let back = 0;
    const fill = { player: 0, enemy: 0 };
    const right = this.direction.set(1, 0, 0).applyQuaternion(camera).clone();
    const up = new Vector3(0, 1, 0).applyQuaternion(camera);
    const acts = { back: 0, windup: 0, recovery: 0, stumble: 0, down: 0, flash: 0, dash: 0 };
    for (const u of view.units) {
      // 看不到的敵人不畫；有頭頂標記的我方（分組和潰散的人）由介面顯示，不重複畫
      if (back >= MAX_BARS || !view.visible(u.id) || (u.team === 'player' && (u.band !== null || u.routed))) continue;
      // 我方只有英雄（隊長和同行者）一定顯示動作條，小兵看設定
      const bar = u.team === 'enemy' || u.captain || soldierBars ? actionBar(u, view.tick) : null;
      const health = u.hp < u.def.maxHp || show(u.id);
      if (!health && !bar) continue;
      const { foot } = unitPose(u, ground, alpha);
      const top = toThree({ ...foot, z: foot.z + u.def.bodyHeight + BAR.lift }, this.position).clone();
      // 緊貼在生命條下面
      if (bar) this.drawAction(bar, top.clone().addScaledVector(up, -(BAR.height + ACT.height + 0.03) / 2), right, camera, acts);
      if (!health) continue;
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
    this.actBack.count = acts.back;
    this.actDash.count = acts.dash;
    for (const kind of ['windup', 'recovery', 'stumble', 'down', 'flash'] as const) this.actFill[kind].count = acts[kind];
    for (const m of [this.actBack, this.actDash, ...Object.values(this.actFill)]) m.instanceMatrix.needsUpdate = true;
  }

  /** 一條動作條：底色，加上依狀態上色的進度；倒地另外疊一段一段的亮紅 */
  private drawAction(
    bar: NonNullable<ReturnType<typeof actionBar>>, at: Vector3, right: Vector3, camera: Quaternion,
    acts: Record<ActionBarKind | 'flash' | 'back' | 'dash', number>,
  ): void {
    if (acts.back >= MAX_BARS) return;
    this.matrix.compose(at, camera, this.scale.set(1, 1, 1));
    this.actBack.setMatrixAt(acts.back++, this.matrix);
    const full = BAR.width - 0.06;
    const width = Math.max(0.01, full * bar.fill);
    const left = at.clone().addScaledVector(right, -full / 2);
    const center = left.clone().addScaledVector(right, width / 2);
    const kind = bar.flash ? 'flash' : bar.kind;
    this.matrix.compose(center, camera, this.scale.set(width, 1, 1));
    this.actFill[kind].setMatrixAt(acts[kind]++, this.matrix);
    if (kind !== 'down') return;
    for (let x = ACT.dash / 2; x + ACT.dash / 2 <= width && acts.dash < MAX_DASHES; x += ACT.period) {
      this.matrix.compose(left.clone().addScaledVector(right, x), camera, this.scale.set(1, 1, 1));
      this.actDash.setMatrixAt(acts.dash++, this.matrix);
    }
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
