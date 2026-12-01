import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshLambertMaterial,
  PerspectiveCamera, Points, PointsMaterial, Scene, TorusGeometry, Vector3, WebGLRenderer,
} from 'three';
import type { BattleView, MovePreview } from '../sim/battle';
import type { Vec2, Vec3 } from '../sim/math';
import type { TerrainHit, TerrainQuery } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import type { CameraPose } from './cameraRig';
import { contourSegments } from './contours';
import { toSim, toThree } from './coords';
import { GroundMarkers } from './groundMarkers';
import { LineLayer, staticLines } from './lineLayer';
import { buildTerrainGeometry } from './terrainGeometry';
import { unitPose } from './unitPose';
import { UnitsLayer } from './unitsLayer';
import { CAMERA, COLORS, CONTOUR_STEP, LIGHT } from './viewConfig';

/** 可以分別開關的畫面 */
export type OverlayId = 'contours' | 'nav' | 'paths' | 'posts' | 'braced';

/** 最多能畫幾個地面標記 */
const MAX_MARKS = 200;

/** 這一幀除了單位以外要畫的東西 */
export interface FrameMarks {
  readonly selected: readonly number[];
  readonly hover: TerrainHit | null;
  readonly preview: MovePreview | null;
  /** 預覽無法執行時，標示滑鼠指到的位置 */
  readonly rejectedAt: Vec2 | null;
}

function terrainMesh(terrain: TerrainQuery): Mesh {
  const geometry = buildTerrainGeometry(terrain);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < terrain.vertexCount; i++) {
    const { z } = terrain.vertexAt(i);
    min = Math.min(min, z);
    max = Math.max(max, z);
  }
  // 依高度上色；搭配明暗，比較容易看出坡度
  const colors = new Float32Array(terrain.vertexCount * 3);
  const low = new Color(COLORS.terrainLow);
  const high = new Color(COLORS.terrainHigh);
  const c = new Color();
  for (let i = 0; i < terrain.vertexCount; i++) {
    c.lerpColors(low, high, (terrain.vertexAt(i).z - min) / Math.max(max - min, 1e-6)).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

function obstacleMesh(o: Obstacle): Mesh {
  const mesh = new Mesh(new BoxGeometry(o.w, o.top - o.bottom, o.h), new MeshLambertMaterial({ color: COLORS.obstacle }));
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: (o.top + o.bottom) / 2 }, mesh.position);
  return mesh;
}

/** 不能走的格子：紅點是障礙物或邊界，紫點是坡太陡 */
function navPoints(view: BattleView): Group {
  const group = new Group();
  for (const [state, color] of [[1, COLORS.navBlocked], [2, COLORS.navSteep]] as const) {
    const data: number[] = [];
    for (let i = 0; i < view.nav.cols * view.nav.rows; i++) {
      if (view.nav.stateAt(i) !== state) continue;
      const c = view.nav.center(i);
      data.push(...toThree({ x: c.x, y: c.y, z: view.terrain.heightAt(c.x, c.y) + 0.12 }).toArray());
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(data), 3));
    group.add(new Points(geometry, new PointsMaterial({ color, size: 0.28 })));
  }
  return group;
}

/** 平放的圓環；segments 是 4 時會變成方框 */
function ring(radius: number, tube: number, segments = 28): BufferGeometry {
  return new TorusGeometry(radius, tube, 5, segments).rotateX(-Math.PI / 2);
}

/** 平放的箭頭，指向 +x */
function arrow(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0.85, 0, 0, 0.45, 0, -0.2, 0.45, 0, 0.2]), 3));
  return g;
}

/** 平放的叉號 */
function cross(): BufferGeometry {
  const a = new BoxGeometry(1, 0.06, 0.16).rotateY(Math.PI / 4);
  const b = new BoxGeometry(1, 0.06, 0.16).rotateY(-Math.PI / 4);
  const g = new BufferGeometry();
  const parts = [a, b].map((x) => x.toNonIndexed().getAttribute('position').array as Float32Array);
  const merged = new Float32Array(parts[0]!.length + parts[1]!.length);
  merged.set(parts[0]!, 0);
  merged.set(parts[1]!, parts[0]!.length);
  g.setAttribute('position', new BufferAttribute(merged, 3));
  return g;
}

/** Three.js 場景。只讀取 BattleView，不會改變戰鬥。 */
export class SceneView {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
  private units: UnitsLayer;
  private readonly overlays: Record<OverlayId, boolean> = {
    contours: true,
    nav: false,
    paths: false,
    posts: false,
    braced: false,
  };
  private readonly contours;
  private readonly nav;
  private readonly marks = {
    selected: new GroundMarkers(ring(0.55, 0.05), COLORS.selected, MAX_MARKS),
    braced: new GroundMarkers(ring(0.72, 0.045, 4), COLORS.braced, MAX_MARKS),
    hover: new GroundMarkers(ring(0.5, 0.06), COLORS.hover, 1),
    // 可以站：圓環；換過位置：方框；不能站：叉號。不只用顏色區分。
    slot: new GroundMarkers(ring(0.38, 0.06), COLORS.slot, MAX_MARKS),
    slotMoved: new GroundMarkers(ring(0.45, 0.06, 4), COLORS.slotMoved, MAX_MARKS),
    slotFacing: new GroundMarkers(arrow(), COLORS.slot, MAX_MARKS),
    slotBad: new GroundMarkers(cross(), COLORS.slotBad, MAX_MARKS),
  };
  private readonly lines = {
    path: new LineLayer(COLORS.path, 1500),
    route: new LineLayer(COLORS.route, 3000),
    post: new LineLayer(COLORS.post, 3000),
  };
  private fixedSize: { width: number; height: number } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    view: BattleView,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene.background = new Color(COLORS.sky);
    const sun = new DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity);
    toThree(LIGHT.sunFrom, sun.position);
    this.contours = staticLines(contourSegments(view.terrain, CONTOUR_STEP), COLORS.contour, 0.04, 0.45);
    this.nav = navPoints(view);
    this.units = new UnitsLayer(view.units);
    this.scene.add(
      new HemisphereLight(LIGHT.skyColor, LIGHT.groundColor, LIGHT.ambientIntensity),
      sun,
      terrainMesh(view.terrain),
      ...view.obstacles.map(obstacleMesh),
      this.contours,
      this.nav,
      ...Object.values(this.marks).map((m) => m.mesh),
      ...Object.values(this.lines).map((l) => l.mesh),
      ...this.units.objects,
    );
    this.resize();
  }

  /** 換場景時只更換單位；所有 P2 場景都使用同一張地圖 */
  setUnits(view: BattleView): void {
    this.scene.remove(...this.units.objects);
    this.units.dispose();
    this.units = new UnitsLayer(view.units);
    this.scene.add(...this.units.objects);
  }

  isOverlayOn(id: OverlayId): boolean {
    return this.overlays[id];
  }

  setOverlay(id: OverlayId, on: boolean): void {
    this.overlays[id] = on;
  }

  /** 固定畫面解析度（效能測試用）；傳入 null 就恢復成視窗大小 */
  setFixedSize(size: { width: number; height: number } | null): void {
    this.fixedSize = size;
    this.resize();
  }

  resize(): void {
    const width = this.fixedSize?.width ?? Math.max(1, this.canvas.clientWidth);
    const height = this.fixedSize?.height ?? Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(this.fixedSize ? 1 : window.devicePixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setCamera(pose: CameraPose): void {
    toThree(pose.position, this.camera.position);
    this.camera.lookAt(toThree(pose.lookAt));
    this.camera.updateMatrixWorld();
  }

  /**
   * 畫面上的位置（像素）對應到地面的位置。
   * 使用 sim 的地形碰撞計算，和單位腳底、之後的箭是同一套。
   */
  pickGround(x: number, y: number, terrain: TerrainQuery): TerrainHit | null {
    const ndcX = (x / this.canvas.clientWidth) * 2 - 1;
    const ndcY = 1 - (y / this.canvas.clientHeight) * 2;
    const from = this.camera.position;
    const dir = new Vector3(ndcX, ndcY, 0.5).unproject(this.camera).sub(from).normalize();
    return terrain.raycast(toSim(from), toSim(from.clone().addScaledVector(dir, CAMERA.far)));
  }

  /** 每個單位在畫面上的腳底和頭頂位置（像素）；在鏡頭後方的不列入 */
  screenUnits(view: BattleView, alpha: number): { id: number; foot: Vec2; head: Vec2 }[] {
    const out: { id: number; foot: Vec2; head: Vec2 }[] = [];
    for (const u of view.units) {
      const { foot } = unitPose(u, view.terrain, alpha);
      const a = this.project(foot);
      const b = this.project({ ...foot, z: foot.z + u.def.bodyHeight });
      if (a && b) out.push({ id: u.id, foot: a, head: b });
    }
    return out;
  }

  private project(p: Vec3): Vec2 | null {
    const v = toThree(p).project(this.camera);
    if (v.z < -1 || v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - v.y) / 2) * this.canvas.clientHeight };
  }

  render(view: BattleView, alpha: number, frame: FrameMarks): void {
    this.units.update(view.units, view.terrain, alpha);
    this.drawMarks(view, alpha, frame);
    this.drawLines(view);
    this.contours.visible = this.overlays.contours;
    this.nav.visible = this.overlays.nav;
    this.renderer.render(this.scene, this.camera);
  }

  private drawMarks(view: BattleView, alpha: number, f: FrameMarks): void {
    const t = view.terrain;
    const at = (id: number): Vec2[] => {
      const u = view.unit(id);
      return u ? [unitPose(u, t, alpha).foot] : [];
    };
    const m = this.marks;
    m.selected.set(f.selected.flatMap(at).map((pos) => ({ pos })), t);
    const braced = this.overlays.braced ? view.units.map((u) => u.id) : f.selected;
    m.braced.set(
      braced.filter((id) => view.unit(id)?.braced).flatMap((id) => at(id).map((pos) => ({ pos, angle: view.unit(id)!.facing }))),
      t,
    );
    m.hover.set(f.hover && !f.preview ? [{ pos: f.hover.point }] : [], t);

    const preview = f.preview?.ok ? f.preview : null;
    const slots = preview?.slots ?? [];
    const angle = preview?.facing ?? 0;
    m.slot.set(slots.filter((s) => !s.moved).map((s) => ({ pos: s.pos })), t);
    m.slotMoved.set(slots.filter((s) => s.moved).map((s) => ({ pos: s.pos, angle })), t);
    m.slotFacing.set(slots.map((s) => ({ pos: s.pos, angle })), t);
    const bad = slots.filter((s) => s.moved && t.contains(s.wanted.x, s.wanted.y)).map((s) => ({ pos: s.wanted }));
    m.slotBad.set(f.rejectedAt ? [{ pos: f.rejectedAt }] : bad, t);
  }

  private drawLines(view: BattleView): void {
    const { path, route, post } = this.lines;
    for (const l of [path, route, post]) l.begin();
    if (this.overlays.paths) {
      for (const g of view.groups) if (g.path) path.addPath(g.path, view.terrain);
      for (const u of view.units) if (u.route) route.addPath([u.pos, ...u.route.slice(1)], view.terrain);
    }
    if (this.overlays.posts) for (const u of view.units) post.add(u.pos, u.post, view.terrain);
    for (const l of [path, route, post]) l.end();
  }

  /** 效能報告用的顯示卡和解析度資料 */
  info(): { gpu: string; width: number; height: number; drawCalls: number; triangles: number } {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }
}
