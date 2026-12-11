import type { HeroLook } from './figures/heroKits';
import { Color, DirectionalLight, Group, HemisphereLight, PCFSoftShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { MeshLambertMaterial } from 'three';
import type { Material, Object3D } from 'three';
import type { BattleView, MovePreview } from '../sim/battle';
import type { ShotPlan } from '../sim/combat/shooting';
import { COMMAND_RULES } from '../sim/data/bands';
import type { FogStyle } from '../sim/data/levelLayouts';
import type { Zone } from '../sim/data/objectives';
import type { SimEvent } from '../sim/events';
import type { Vec2, Vec3 } from '../sim/math';
import type { TerrainHit, TerrainQuery } from '../sim/terrain/heightfield';
import { AirLines, BattleFx } from './battleFx';
import type { CameraPose } from './cameraRig';
import { contourSegments } from './contours';
import { toSim, toThree } from './coords';
import { GroundMarkers } from './groundMarkers';
import { LineLayer, staticLines } from './lineLayer';
import { unitPose } from './unitPose';
import { UnitsLayer } from './unitsLayer';
import { GoreFx } from './fx/gore';
import { FUSE_TOP } from './fx/blockModels';
import { CAMERA, COLORS, CONTOUR_STEP, LIGHT, OCCLUSION, PAINT_LAYER, PAINT_SCALES, QUALITY, SHADOW } from './viewConfig';
import type { PaintChoice, Quality } from './viewConfig';
import { bakeGround } from './groundBake';
import { GroundLook } from './groundLook';
import { PostPass } from './postPass';
import { PaintPass } from './paintPass';
import { FIGURE_PAINT_ON } from './figures/figurePaint';
import { MESH_FIGURES } from './figures/meshFigure';
import type { ModelId } from './figures/meshFigure';
import { reedMesh } from './reeds';
import { rubbleMeshes } from './rubble';
import { ResolutionScaler } from './resolution';
import { bareGround, bridgeDecks } from '../sim/terrain/bridges';
import { arrow, bridgeMeshes, cross, navPoints, obstacleMeshes, propMaterial, ring, terrainMesh } from './worldMeshes';
import { decorItems, decorMeshes } from './decorLayer';
import { FoliageLayer } from './foliageLayer';
import { buildingMesh } from './buildings';
import { FireLayer, FireLights } from './fireLayer';
import { ObjectLayer } from './objectLayer';
import { TerrainFog } from './terrainFog';
import { Cutaway } from './occlusion';
import type { CutPoint } from './occlusion';

/** 可以分別開關的畫面 */
/** center 只由介面顯示（畫面中心的十字和座標），場景不畫任何東西 */
export type OverlayId = 'contours' | 'nav' | 'paths' | 'posts' | 'braced' | 'center';

/** 最多能畫幾個地面標記 */
const MAX_MARKS = 200;
/** 隊長腳下分組顏色的圈：半徑和線寬（公尺）【暫定】；比選取圈（0.55）大一圈，兩者可以同時看到 */
const BAND_RING = { radius: 0.78, width: 0.07 } as const;
/** 散布範圍的圓分成幾段 */
const SPREAD_SEGMENTS = 32;
/** 下令標記顯示多久（秒），以及從多大擴散到多大 */
const PING_SECONDS = 0.7;
const PING_SIZE = [0.5, 2.2] as const;

/** 一般士兵的身體半徑；地面標記依體型和它的比例縮放 */
const NORMAL_RADIUS = 0.35;
/** 炸藥範圍的閃爍間隔，以及剩下多久時加快（拍） */
const BLINK_TICKS = 8;
const BLINK_FAST = 30;

/** 沿著地面畫圓；step 是 2 時每隔一段畫一段，變成虛線 */
function addCircle(layer: LineLayer, center: Vec2, radius: number, terrain: TerrainQuery, step = 1): void {
  const point = (k: number): Vec2 => {
    const a = (k / SPREAD_SEGMENTS) * Math.PI * 2;
    return { x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius };
  };
  for (let k = 0; k < SPREAD_SEGMENTS; k += step) layer.add(point(k), point(k + 1), terrain);
}

export interface ShotMark {
  readonly targetId: number;
  readonly plan: ShotPlan;
}

/** 這一幀除了戰況以外要畫的東西 */
export interface FrameMarks {
  readonly selected: readonly number[];
  readonly hover: TerrainHit | null;
  /** 滑鼠指到的敵人 */
  readonly hoverEnemy: number | null;
  readonly preview: MovePreview | null;
  /** 預覽無法執行時，標示滑鼠指到的位置 */
  readonly rejectedAt: Vec2 | null;
  readonly shots: readonly ShotMark[];
  /** 隊長腳下的圈，顏色和分組相同（設計師在 2026-12-06 要求，取代頭上的倒三角） */
  readonly bandRings: readonly { readonly id: number; readonly color: number }[];
  /** 畫面經過的時間；暫停時是 0 */
  readonly seconds: number;
  /** 實際經過的時間；暫停時也會增加 */
  readonly realSeconds: number;
}

/** 一張地圖和一場戰鬥的畫面；換場景時整組更換 */
interface Loaded {
  readonly root: Group;
  readonly units: UnitsLayer;
  readonly fx: BattleFx;
  /** 血跡、殘肢噴的血、爆炸的粒子和地上的痕跡 */
  readonly gore: GoreFx;
  /** 沒有開啟視野時是 null */
  readonly fog: TerrainFog | null;
  readonly fires: FireLayer;
  readonly contours: Object3D;
  readonly nav: Object3D;
  readonly ground: GroundLook;
  /** 建築擋住鏡頭時挖的洞 */
  readonly cutaway: Cutaway;
  readonly things: ObjectLayer;
  /** 人、血跡、地面標記和線條用的高度：在橋上時是橋面 */
}

/** Three.js 場景。只讀取 BattleView，不會改變戰鬥。 */
export class SceneView {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
  private loaded: Loaded | null = null;
  private readonly overlays: Record<OverlayId, boolean> = {
    // 等高線是開發用的圖層，預設關閉（2026-12-07 去除開發中的味道）
    contours: false,
    nav: false,
    paths: false,
    posts: false,
    braced: false,
    center: false,
  };
  private readonly marks = {
    selected: new GroundMarkers(ring(0.55, 0.05), COLORS.selected, MAX_MARKS),
    bandRing: new GroundMarkers(ring(BAND_RING.radius, BAND_RING.width), 0xffffff, MAX_MARKS),
    braced: new GroundMarkers(ring(0.72, 0.045, 4), COLORS.braced, MAX_MARKS),
    hover: new GroundMarkers(ring(0.5, 0.06), COLORS.hover, 1),
    target: new GroundMarkers(ring(0.75, 0.08), COLORS.target, MAX_MARKS),
    // 警戒中的敵人：三角形；要打倒的部隊：方框
    alerted: new GroundMarkers(ring(0.62, 0.07, 3), COLORS.alerted, MAX_MARKS),
    quarry: new GroundMarkers(ring(0.9, 0.07, 4), COLORS.quarry, MAX_MARKS),
    pingMove: new GroundMarkers(ring(1, 0.05), COLORS.pingMove, 8),
    pingAttack: new GroundMarkers(ring(1, 0.05), COLORS.pingAttack, 8),
    // 可以站：圓環；換過位置：方框；不能站：叉號。不只用顏色區分。
    slot: new GroundMarkers(ring(0.38, 0.06), COLORS.slot, MAX_MARKS),
    slotMoved: new GroundMarkers(ring(0.45, 0.06, 4), COLORS.slotMoved, MAX_MARKS),
    slotFacing: new GroundMarkers(arrow(), COLORS.slot, MAX_MARKS),
    slotBad: new GroundMarkers(cross(), COLORS.slotBad, MAX_MARKS),
    // 可能被誤傷的隊友、彈道被擋住的位置
    danger: new GroundMarkers(cross(), COLORS.friendly, MAX_MARKS),
  };
  private readonly lines = {
    path: new LineLayer(COLORS.path, 1500),
    route: new LineLayer(COLORS.route, 3000),
    post: new LineLayer(COLORS.post, 3000),
    spreadOk: new LineLayer(COLORS.shotOk, 1000),
    spreadBad: new LineLayer(COLORS.shotBad, 1000),
    chargeZone: new LineLayer(COLORS.chargeZone, 1000),
    sight: new LineLayer(COLORS.sight, 1000),
    zone: new LineLayer(COLORS.zone, 2000),
    zoneTaken: new LineLayer(COLORS.zoneTaken, 2000),
    command: new LineLayer(COLORS.captain, 1000),
    fireZone: new LineLayer(COLORS.fireZone, 3000),
    floodZone: new LineLayer(COLORS.floodZone, 3000),
  };
  private readonly arcs = { ok: new AirLines(COLORS.shotOk, 600, true), bad: new AirLines(COLORS.shotBad, 600, true) };
  private fixedSize: { width: number; height: number } | null = null;
  /** 剛才下達的指令位置；age 是已經顯示多久（秒） */
  private pings: { pos: Vec2; kind: 'move' | 'attack'; age: number }[] = [];
  private readonly sun = new DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity);
  /** 場景火光的點光源；一直放在場景裡，數量不變（SPEC §3.9） */
  private readonly fireLights = new FireLights();
  private readonly focus = new Vector3();
  private readonly post = new PostPass();
  private readonly painter = new PaintPass();
  /** 厚塗濾鏡（設定，預設關閉，SPEC §10.2）：只在有後製的畫質套用；不影響戰鬥 */
  private paintChoice: PaintChoice = 'off';
  /** 有著色器編譯失敗時，不再用厚塗濾鏡 */
  private paintBroken = false;
  private quality: Quality = 'high';

  get paint(): PaintChoice {
    return this.paintChoice;
  }

  set paint(choice: PaintChoice) {
    this.paintChoice = choice;
    this.painter.setWorld(choice !== 'off');
    if (choice !== 'off') this.painter.setScale(PAINT_SCALES[choice]);
  }

  /** 模型人物（樣品，SPEC §10.4）：有模型的兵種改畫模型 */
  get meshFigures(): boolean {
    return MESH_FIGURES.on;
  }

  set meshFigures(on: boolean) {
    MESH_FIGURES.on = on;
  }

  /** 人物色塊（樣品，SPEC §10.3）：亮暗兩階的光影在任何畫質都有；胖一點的輪廓要中、高畫質 */
  get unitBlocks(): boolean {
    return FIGURE_PAINT_ON.value > 0.5;
  }

  set unitBlocks(on: boolean) {
    FIGURE_PAINT_ON.value = on ? 1 : 0;
    this.painter.setUnitBlocks(on);
  }

  /** 我方小兵也顯示動作條（設定，預設關閉，SPEC §7.6） */
  soldierBars = false;
  private readonly scaler = new ResolutionScaler();
  private lastFrame = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    // 模板緩衝給剪影用：建築寫入，被擋住的人才畫剪影
    this.renderer = new WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    // 一幀有陰影、場景和調色好幾次繪製，效能報告要算總數
    this.renderer.info.autoReset = false;
    this.scene.background = new Color(COLORS.sky);
    toThree(LIGHT.sunFrom, this.sun.position);
    this.sun.shadow.bias = SHADOW.bias;
    this.sun.shadow.normalBias = SHADOW.normalBias;
    this.scene.add(
      new HemisphereLight(LIGHT.skyColor, LIGHT.groundColor, LIGHT.ambientIntensity),
      this.sun,
      this.sun.target,
      ...this.fireLights.lights,
      ...Object.values(this.marks).map((m) => m.mesh),
      ...Object.values(this.lines).map((l) => l.mesh),
      this.arcs.ok.mesh,
      this.arcs.bad.mesh,
    );
    // 厚塗濾鏡分層畫（SPEC §10.2）：平常相機看得到每一層；光照到每一層；人物在分開畫世界時仍投下影子
    this.camera.layers.enableAll();
    this.scene.traverse((o) => {
      if ((o as Object3D & { isLight?: boolean }).isLight) o.layers.enableAll();
    });
    this.sun.shadow.camera.layers.enable(PAINT_LAYER.moving);
    // 著色器編譯失敗時照常印出錯誤；厚塗濾鏡的著色器壞了就改回一般畫面，不會整片黑掉
    const report = this.renderer.debug.onShaderError;
    this.renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      this.paintBroken = true;
      if (report) report(gl, program, vertex, fragment);
      else console.error('著色器編譯失敗', gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment));
    };
    this.setQuality(this.quality);
  }

  /** 畫質分級（SPEC §15）：陰影、調色和畫面倍率上限；不影響戰鬥 */
  setQuality(quality: Quality): void {
    this.quality = quality;
    const q = QUALITY[quality];
    const shadows = q.shadowSize > 0;
    this.renderer.shadowMap.enabled = shadows;
    // 改變投影的光源數量會讓材質重新編譯
    this.sun.castShadow = shadows;
    if (shadows && this.sun.shadow.mapSize.x !== q.shadowSize) {
      this.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.scaler.scale = 1;
    this.scaler.reset();
    this.resize();
  }

  getQuality(): Quality {
    return this.quality;
  }

  /** 場景火光：粒子動畫和最近幾處火的點光源 */
  private updateFires(seconds: number): void {
    if (!this.loaded) return;
    this.fireTime += seconds;
    const height = this.renderer.getContext().drawingBufferHeight;
    const scale = height / (2 * Math.tan(((this.camera.fov / 2) * Math.PI) / 180));
    this.loaded.fires.update(this.fireTime, scale);
    // 鏡頭看著的地方：鏡頭前方和地面高度相交的點附近
    this.camera.getWorldDirection(this.focus);
    const dist = this.focus.y < -0.05 ? this.camera.position.y / -this.focus.y : 40;
    this.focus.multiplyScalar(dist).add(this.camera.position);
    this.fireLights.update(this.loaded.fires.spots, this.focus, this.fireTime);
  }

  private fireTime = 0;

  /** 陰影範圍剛好蓋住整張地圖；太陽方向不變，只移動位置 */
  private fitSun(terrain: TerrainQuery): void {
    const center = toThree({ x: terrain.width / 2, y: terrain.height / 2, z: 0 });
    const reach = Math.hypot(terrain.width, terrain.height);
    const dir = toThree(LIGHT.sunFrom).normalize();
    this.sun.position.copy(center).addScaledVector(dir, reach);
    this.sun.target.position.copy(center);
    this.sun.target.updateMatrixWorld();
    const cam = this.sun.shadow.camera;
    const half = reach / 2 + 4;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 1;
    cam.far = reach * 2;
    cam.updateProjectionMatrix();
  }

  /** 載入新的地圖和戰鬥，並釋放上一場使用的資源 */
  /** fogStyle 是全黑時，沒去過的地方完全看不到（SPEC §3.6） */
  /** looks：單位編號 → 英雄造型 */
  load(view: BattleView, fogStyle: FogStyle = 'dim', looks: ReadonlyMap<number, HeroLook> = new Map(), skins: ReadonlyMap<number, ModelId> = new Map()): void {
    this.unload();
    this.painter.invalidate();
    const root = new Group();
    // view.terrain 在橋上是橋面（SPEC §3.8）；地面本身、植物和地表照不含橋面的地形畫
    const bare = bareGround(view.terrain);
    const gore = new GoreFx(view.terrain);
    const units = new UnitsLayer(view.everyone, gore, looks, skins);
    const fx = new BattleFx();
    const contours = staticLines(contourSegments(bare, CONTOUR_STEP), COLORS.contour, 0.04, 0.45);
    const nav = navPoints(view);
    const ground = terrainMesh(bare);
    const look = new GroundLook(ground.material as MeshLambertMaterial, bakeGround(bare, view.surface, view.obstacles, view.foliage));
    const town = buildingMesh(view.obstacles, view.scenery);
    // 擋視線的東西會被挖洞；橋在人腳下，不挖
    // 墓碑、帳篷、水井和乾草堆的模型共用一個材質（SPEC §10.5）
    const propMat = propMaterial();
    const blockers = [...view.obstacles.flatMap((o) => obstacleMeshes(o, propMat, bare)), ...(town ? [town] : [])];
    const cutaway = new Cutaway();
    // 同一個材質只能修改一次
    for (const m of new Set(blockers.map((b) => (b as Object3D & { material: Material }).material))) cutaway.patch(m);
    const solids = [...blockers, ...bridgeMeshes(bridgeDecks(view.terrain))];
    const plants = new FoliageLayer(view.foliage, bare, view.obstacles);
    const reeds = reedMesh(bare, view.surface);
    const rubble = rubbleMeshes(bare, view.surface);
    // 填滿世界的小東西：雜物、戰場痕跡、野外的樹樁和石塊、水邊的船（SPEC §10.5）
    const decor = decorMeshes(decorItems({ terrain: bare, surface: view.surface, obstacles: view.obstacles, foliage: view.foliage, scenery: view.scenery }), bare);
    const props = [...plants.meshes, ...(reeds ? [reeds] : []), ...rubble, ...decor];
    const fires = new FireLayer(view.scenery, bare);
    // 關卡腳本的物件（SPEC §22）
    const things = new ObjectLayer(view.objects, view.terrain);
    root.add(ground, ...solids, ...props, contours, nav, ...units.objects, units.silhouette, ...fx.objects, ...gore.objects, ...fires.objects, ...things.objects);
    // 地面、障礙物、植物和單位都會投下和接收影子；標記和特效不會
    for (const o of [ground, ...solids, ...props, ...units.objects]) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
    this.fitSun(bare);
    this.scene.add(root);
    // 等高線也套用迷霧，全黑時才不會透露地形
    // 血跡和粒子也蓋在迷霧下，看不到的地方不會透露戰況
    const materials = [
      ...new Set(
        [ground, ...solids, contours, ...(reeds ? [reeds] : []), ...rubble, ...decor, ...gore.objects]
          .map((m) => (m as Object3D & { material: Material }).material)
          .concat(plants.materials, things.materials),
      ),
    ];
    // 地面畫出視野的邊界線；視野外疊兩層立體霧片
    const fog = view.fog ? new TerrainFog(view.fog, materials, fogStyle, [ground.material as Material], bare, [...plants.veiled, ...(town ? [town.material as Material] : [])], view.obstacles) : null;
    if (fog?.layers) root.add(...fog.layers.meshes);
    this.loaded = { root, units, fx, gore, contours, nav, ground: look, fog, fires, cutaway, things };
  }

  private unload(): void {
    if (!this.loaded) return;
    const { root, fog, ground } = this.loaded;
    fog?.dispose();
    ground.dispose();
    this.scene.remove(root);
    root.traverse((o) => {
      const item = o as Object3D & { geometry?: { dispose(): void }; material?: Material; dispose?: () => void };
      item.geometry?.dispose();
      item.material?.dispose();
      item.dispose?.();
    });
    this.loaded = null;
  }

  /** 在地上短暫標出剛才下令的位置 */
  ping(pos: Vec2, kind: 'move' | 'attack'): void {
    this.pings.push({ pos: { x: pos.x, y: pos.y }, kind, age: 0 });
    if (this.pings.length > 8) this.pings.shift();
  }

  onEvents(events: readonly SimEvent[]): void {
    this.loaded?.fx.onEvents(events);
    this.loaded?.units.onEvents(events);
    this.loaded?.gore.onEvents(events);
    this.loaded?.things.onEvents(events);
  }

  isOverlayOn(id: OverlayId): boolean {
    return this.overlays[id];
  }

  setOverlay(id: OverlayId, on: boolean): void {
    this.overlays[id] = on;
  }

  /** 畫布實際顯示的縮放倍率（固定版面縮放舞台時）；畫面解析度跟著實際大小，不浪費也不模糊 */
  private displayScale = 1;

  setDisplayScale(scale: number): void {
    this.displayScale = scale;
    this.resize();
  }

  /** 固定畫面解析度（效能測試用）；傳入 null 就恢復成視窗大小 */
  setFixedSize(size: { width: number; height: number } | null): void {
    this.fixedSize = size;
    this.resize();
  }

  resize(): void {
    const width = this.fixedSize?.width ?? Math.max(1, this.canvas.clientWidth);
    const height = this.fixedSize?.height ?? Math.max(1, this.canvas.clientHeight);
    // 效能測試固定倍率 1；平常依畫質上限和動態解析度決定
    const ratio = this.fixedSize ? 1 : Math.min(window.devicePixelRatio, QUALITY[this.quality].maxPixelRatio) * this.displayScale * this.scaler.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    const gl = this.renderer.getContext();
    this.post.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight);
    this.painter.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight);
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
   * 使用 sim 的地形碰撞計算，和單位腳底、箭是同一套。
   */
  pickGround(x: number, y: number, terrain: TerrainQuery): TerrainHit | null {
    const ndcX = (x / this.canvas.clientWidth) * 2 - 1;
    const ndcY = 1 - (y / this.canvas.clientHeight) * 2;
    const from = this.camera.position;
    const dir = new Vector3(ndcX, ndcY, 0.5).unproject(this.camera).sub(from).normalize();
    return terrain.raycast(toSim(from), toSim(from.clone().addScaledVector(dir, CAMERA.far)));
  }

  /** 每個在場單位在畫面上的腳底和頭頂位置（像素）；在鏡頭後方的不列入 */
  screenUnits(view: BattleView, alpha: number): { id: number; foot: Vec2; head: Vec2 }[] {
    const out: { id: number; foot: Vec2; head: Vec2 }[] = [];
    for (const u of view.units) {
      // 戰爭迷霧中的敵人點不到
      if (!view.visible(u.id)) continue;
      const { foot } = unitPose(u, view.terrain, alpha);
      const a = this.project(foot);
      const b = this.project({ ...foot, z: foot.z + u.def.bodyHeight });
      if (a && b) out.push({ id: u.id, foot: a, head: b });
    }
    return out;
  }

  /**
   * 厚塗濾鏡的三層（SPEC §10.2）：人物、飛行中的東西和噴出的血是第 1 層；
   * 選取圈、線條、血條等遊戲標記是第 2 層，不套濾鏡；其他（地面、植物、建築、霧、地上的血跡）是世界（第 0 層）
   */
  private assignPaintLayers(): void {
    if (!this.loaded) return;
    const { units, fx, gore, contours, nav } = this.loaded;
    const groups = fx.paintGroups();
    const moving = [...units.objects, units.silhouette, ...groups.moving, ...gore.particles.objects];
    const marks = [
      ...Object.values(this.marks).map((m) => m.mesh),
      ...Object.values(this.lines).map((l) => l.mesh),
      this.arcs.ok.mesh,
      this.arcs.bad.mesh,
      ...groups.marks,
      contours,
      nav,
    ];
    for (const o of moving) o.traverse((c) => c.layers.set(PAINT_LAYER.moving));
    for (const o of marks) o.traverse((c) => c.layers.set(PAINT_LAYER.marks));
  }

  private project(p: Vec3): Vec2 | null {
    const v = toThree(p).project(this.camera);
    if (v.z < -1 || v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - v.y) / 2) * this.canvas.clientHeight };
  }

  render(view: BattleView, alpha: number, frame: FrameMarks): void {
    if (!this.loaded) return;
    this.renderer.info.reset();
    const { units, fx, contours, nav } = this.loaded;
    units.update(view.everyone, view.terrain, alpha, (id) => view.visible(id), frame.seconds);
    this.loaded.gore.update(view.everyone, frame.seconds);
    // 地上的炸藥和飛行中的榴彈，引信冒火星（看不到的地方不畫）
    const fuses = [
      ...view.charges.map((c) => ({ ...c.pos, z: c.pos.z + FUSE_TOP })),
      ...view.arrows.filter((a) => a.blast).map((a) => a.pos),
    ];
    this.loaded.gore.fuses(fuses, frame.seconds);
    // 只有隊長技能冒火星；破陣等打中時掛上的效果不算
    const buffed = view.everyone.filter((u) => u.status === 'active' && u.effects.some((e) => e.source === u.skill) && view.visible(u.id));
    this.loaded.gore.aura(buffed.map((u) => ({ ...u.pos, z: view.terrain.heightAt(u.pos.x, u.pos.y) })), frame.seconds);
    this.loaded.fog?.update(view, frame.realSeconds);
    this.loaded.ground.update(frame.realSeconds);
    this.loaded.things.update(frame.realSeconds);
    this.updateFires(frame.realSeconds);
    const selected = new Set(frame.selected);
    fx.update(view, view.terrain, alpha, frame.seconds, this.camera.quaternion, (id) => selected.has(id) || id === frame.hoverEnemy, this.soldierBars);
    this.drawMarks(view, alpha, frame);
    this.drawPings(view, frame.realSeconds);
    this.drawLines(view);
    this.drawShots(view, frame.shots);
    this.drawCharges(view, alpha);
    this.drawZones(view);
    this.drawCommand(view, selected);
    this.drawGroundEffects(view);
    this.drawSight(view, frame.hoverEnemy);
    this.updateCutaway(view, alpha, frame);
    contours.visible = this.overlays.contours;
    nav.visible = this.overlays.nav;
    if (QUALITY[this.quality].post && (this.paintChoice !== 'off' || this.unitBlocks) && !this.paintBroken) {
      this.assignPaintLayers();
      this.painter.render(this.renderer, this.scene, this.camera, frame.realSeconds);
    } else if (QUALITY[this.quality].post) this.post.render(this.renderer, this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
    this.adaptResolution();
  }

  /**
   * 建築擋住鏡頭時挖洞的位置（SPEC §10）：選取的人、其他我方的人、滑鼠指到的地面、看得到的敵人，依序最多 OCCLUSION.maxHoles 個。
   * 洞開在人的身體中間；建築要比那一點離鏡頭近，才會被挖。
   */
  private updateCutaway(view: BattleView, alpha: number, frame: FrameMarks): void {
    if (!this.loaded) return;
    const points: CutPoint[] = [];
    const add = (id: number): void => {
      const u = view.unit(id);
      if (!u || u.status !== 'active' || !view.visible(id)) return;
      const { foot } = unitPose(u, view.terrain, alpha);
      points.push({ pos: { ...foot, z: foot.z + u.def.bodyHeight * 0.5 }, radius: OCCLUSION.unitRadius * Math.max(1, u.def.bodyHeight / 1.8) });
    };
    const selected = new Set(frame.selected);
    for (const id of frame.selected) add(id);
    for (const u of view.units) if (u.team === 'player' && !selected.has(u.id)) add(u.id);
    if (frame.hover) points.push({ pos: { ...frame.hover.point, z: frame.hover.point.z + 1 }, radius: OCCLUSION.cursorRadius });
    for (const u of view.units) if (u.team !== 'player') add(u.id);
    const gl = this.renderer.getContext();
    this.loaded.cutaway.update(points, this.camera, gl.drawingBufferWidth, gl.drawingBufferHeight);
  }

  /** 依每幀實際花的時間調整畫面倍率；效能測試時不調整 */
  private adaptResolution(): void {
    const now = performance.now();
    const ms = now - this.lastFrame;
    this.lastFrame = now;
    // 切換分頁或暫停太久的那一幀不算
    if (this.fixedSize || ms <= 0 || ms > 250) return;
    if (this.scaler.push(ms)) this.resize();
  }

  /** 目前的畫面倍率（動態解析度），效能報告用 */
  resolutionScale(): number {
    return this.scaler.scale;
  }


  private drawMarks(view: BattleView, alpha: number, f: FrameMarks): void {
    const t = view.terrain;
    const at = (id: number): { pos: Vec2; scale: number }[] => {
      const u = view.unit(id);
      return u && view.visible(id) ? [{ pos: unitPose(u, t, alpha).foot, scale: u.def.radius / NORMAL_RADIUS }] : [];
    };
    const m = this.marks;
    m.selected.set(f.selected.flatMap(at), t);
    m.bandRing.set(f.bandRings.flatMap((r) => at(r.id).map((mark) => ({ ...mark, color: r.color }))), t);
    const braced = this.overlays.braced ? view.units.map((u) => u.id) : f.selected;
    m.braced.set(
      braced.filter((id) => view.unit(id)?.braced).flatMap((id) => at(id).map((mark) => ({ ...mark, angle: view.unit(id)!.facing }))),
      t,
    );
    m.hover.set(f.hover && !f.preview && f.hoverEnemy === null ? [{ pos: f.hover.point }] : [], t);
    // 選取中的單位正在攻擊的敵人，以及滑鼠指到的敵人
    const targets = new Set(f.selected.map((id) => view.unit(id)?.foe ?? null).filter((id): id is number => id !== null));
    if (f.hoverEnemy !== null) targets.add(f.hoverEnemy);
    m.target.set([...targets].flatMap(at), t);
    m.alerted.set(view.units.filter((u) => u.team === 'enemy' && view.awareness(u.id)?.alerted).flatMap((u) => at(u.id)), t);
    m.quarry.set(view.objectives.flatMap((o) => o.targets).flatMap(at), t);

    const preview = f.preview?.ok ? f.preview : null;
    const slots = preview?.slots ?? [];
    const angle = preview?.facing ?? 0;
    m.slot.set(slots.filter((s) => !s.moved).map((s) => ({ pos: s.pos })), t);
    m.slotMoved.set(slots.filter((s) => s.moved).map((s) => ({ pos: s.pos, angle })), t);
    m.slotFacing.set(slots.map((s) => ({ pos: s.pos, angle })), t);
    const bad = slots.filter((s) => s.moved && t.contains(s.wanted.x, s.wanted.y)).map((s) => ({ pos: s.wanted }));
    m.slotBad.set(f.rejectedAt ? [{ pos: f.rejectedAt }] : bad, t);
  }

  /** 下令標記用實際經過的時間，暫停時也會消失 */
  private drawPings(view: BattleView, seconds: number): void {
    for (const p of this.pings) p.age += seconds;
    this.pings = this.pings.filter((p) => p.age < PING_SECONDS);
    for (const kind of ['move', 'attack'] as const) {
      const list = this.pings.filter((p) => p.kind === kind);
      const scale = (age: number): number => PING_SIZE[0] + (PING_SIZE[1] - PING_SIZE[0]) * (age / PING_SECONDS);
      this.marks[kind === 'move' ? 'pingMove' : 'pingAttack'].set(list.map((p) => ({ pos: p.pos, scale: scale(p.age) })), view.terrain);
    }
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

  /** 彈道、散布範圍、被擋住的位置和可能被誤傷的隊友 */
  private drawShots(view: BattleView, shots: readonly ShotMark[]): void {
    const { spreadOk, spreadBad } = this.lines;
    for (const l of [spreadOk, spreadBad, this.arcs.ok, this.arcs.bad]) l.begin();
    const danger: { pos: Vec2 }[] = [];
    for (const { targetId, plan } of shots) {
      const arc = plan.ok ? this.arcs.ok : this.arcs.bad;
      for (let i = 1; i < plan.points.length; i++) arc.add(plan.points[i - 1]!, plan.points[i]!);
      for (const id of plan.allies) {
        const ally = view.unit(id);
        if (ally) danger.push({ pos: ally.pos });
      }
      if (plan.blockedAt && view.terrain.contains(plan.blockedAt.x, plan.blockedAt.y)) danger.push({ pos: plan.blockedAt });
      const target = view.unit(targetId);
      if (!target || plan.spreadRadius <= 0) continue;
      const layer = plan.ok ? spreadOk : spreadBad;
      addCircle(layer, target.pos, plan.spreadRadius, view.terrain);
      if (plan.blast) addCircle(layer, plan.blast.pos, plan.blast.radius, view.terrain);
    }
    this.marks.danger.set(danger, view.terrain);
    for (const l of [spreadOk, spreadBad, this.arcs.ok, this.arcs.bad]) l.end();
  }

  /** 目標區域：還沒完成是虛線，完成後是實線 */
  private drawZones(view: BattleView): void {
    const { zone, zoneTaken } = this.lines;
    zone.begin();
    zoneTaken.begin();
    const draw = (z: Zone, done: boolean): void => {
      for (const inset of [0, 0.15]) addCircle(done ? zoneTaken : zone, z.center, z.radius - inset, view.terrain, done ? 1 : 2);
    };
    for (const o of view.objectives) {
      if (o.def.type === 'capture') o.def.zones.forEach((z, i) => draw(z, o.zones[i]! >= 1));
      else if (o.def.type === 'escape') draw(o.def.zone, o.done);
    }
    zone.end();
    zoneTaken.end();
  }

  /** 選取的人所屬分組的隊長指揮範圍（SPEC §17.4） */
  /** 暫時地面效果：幾圈同心圓往中心收；快結束時圈數變少（只是畫面） */
  private drawGroundEffects(view: BattleView): void {
    const { fireZone, floodZone } = this.lines;
    fireZone.begin();
    floodZone.begin();
    for (const z of view.zones) {
      const layer = z.kind === 'fire' ? fireZone : floodZone;
      const rings = z.until - view.tick > 60 ? 4 : 2;
      const wave = (view.tick % 40) / 40;
      for (let i = 0; i < rings; i++) addCircle(layer, z.center, Math.max(0.2, z.radius * (1 - (i + wave) / rings)), view.terrain, 1);
    }
    fireZone.end();
    floodZone.end();
  }

  private drawCommand(view: BattleView, selected: ReadonlySet<number>): void {
    const { command } = this.lines;
    command.begin();
    const bands = new Set<number>();
    for (const id of selected) {
      const band = view.unit(id)?.band;
      if (band !== null && band !== undefined) bands.add(band);
    }
    for (const b of view.bands) {
      // 同行者沒有隊員，不畫指揮範圍
      const c = bands.has(b.id) && !b.solo ? view.unit(b.captainId) : undefined;
      if (c) addCircle(command, c.pos, COMMAND_RULES.radius, view.terrain, 2);
    }
    command.end();
  }

  /** 滑鼠指到的敵人還沒警戒時，顯示他的警戒距離 */
  private drawSight(view: BattleView, id: number | null): void {
    const { sight } = this.lines;
    sight.begin();
    const u = id === null ? undefined : view.unit(id);
    const a = u ? view.awareness(u.id) : null;
    if (u && a && !a.alerted) addCircle(sight, u.pos, a.sight, view.terrain);
    sight.end();
  }

  /** 炸藥的爆炸範圍；越接近爆炸，閃得越快 */
  private drawCharges(view: BattleView, alpha: number): void {
    const { chargeZone } = this.lines;
    chargeZone.begin();
    for (const c of view.charges) {
      const left = Math.max(0, c.ticksLeft - alpha);
      const blink = left < BLINK_FAST ? BLINK_TICKS / 2 : BLINK_TICKS;
      addCircle(chargeZone, c.pos, c.blast.radius, view.terrain);
      if (Math.floor(left / blink) % 2 === 0) addCircle(chargeZone, c.pos, c.blast.radius * 0.92, view.terrain);
    }
    chargeZone.end();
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
