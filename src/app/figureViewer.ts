import type { DeathFall } from '../view/figures/deathFall';
import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, DynamicDrawUsage, Euler, HemisphereLight, InstancedMesh, Matrix4, Mesh,
  Group, MeshLambertMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import type { Camera } from 'three';
import { UNIT_DEFS } from '../sim/data/units';
import { TEXT } from '../ui/text';
import { BODY, PAINT, RATIO, STATURE } from '../view/figures/figureSpec';
import type { Paint } from '../view/figures/figureSpec';
import { HEROES } from '../roster/data/heroes';
import type { HeroLook } from '../view/figures/heroKits';
import { HERO_KITS } from '../view/figures/heroKits';
import type { Part } from '../view/figures/kits';
import { KITS } from '../view/figures/kits';
import type { FigureKind, FigureState } from '../view/figures/pose';
import { animateFigure, cycleLength, makeScratch } from '../view/figures/motion';
import { BONE, PROCEDURAL_KINDS, makeBones, poseFigure } from '../view/figures/pose';
import { MESH_FIGURES, MeshFigure, meshTemplate, modelFor, ownWeapon } from '../view/figures/meshFigure';
import { COLORS } from '../view/viewConfig';

type PoseId = keyof typeof TEXT.figures.poses;
type ViewId = keyof typeof TEXT.figures.views;
type GroupId = keyof typeof TEXT.figures.groups;
/** 一個展示的人：動作用的兵種和造型（英雄有自己的造型） */
interface Entry {
  readonly kind: FigureKind;
  readonly parts: readonly Part[];
  /** 英雄的造型（模型用） */
  readonly look: HeroLook | null;
}
const plain = (kind: FigureKind): Entry => ({ kind, parts: KITS[kind], look: null });
const hero = (look: HeroLook): Entry => ({ kind: HEROES[look].kind, parts: HERO_KITS[look], look });
const GROUPS: Readonly<Record<GroupId, readonly Entry[]>> = {
  first: ['guard', 'polearm', 'archer'].map((k) => plain(k as FigureKind)),
  soldiers: ['skirmisher', 'sapper', 'grenadier', 'giant'].map((k) => plain(k as FigureKind)),
  monsters: ['grunt', 'hulk', 'runner', 'pouncer'].map((k) => plain(k as FigureKind)),
  draft: ['greatsword', 'militia', 'herbalist', 'maiden'].map((k) => plain(k as FigureKind)),
  knights: (['champion', 'witness', 'pure', 'sun', 'hothead'] as const).map(hero),
  knights2: (['hunter', 'elder', 'steward', 'youth', 'sail'] as const).map(hero),
};
const ENTRIES = Object.values(GROUPS).flat();
const FALL_ORDER: readonly DeathFall[] = ['fly', 'fwd', 'left', 'right', 'back', 'classic'];
/** 各姿勢的移動速度（公尺／秒，實際的速度；放大的人步伐也大） */
const SPEED: Partial<Record<PoseId, number>> = { walk: 1.4, jog: 2.8, run: 4.4 };
/** 相鄰兩人之間的空隙（公尺），再加上兩人各自的身寬 */
const GAP = 0.9;
/** 出手循環：準備、恢復、停一下（秒） */
const CYCLE = { windup: 1.1, recovery: 0.9, rest: 0.6 } as const;
/** 只有模型的兵種沒有 sim 資料，用一般人的身高 */
const heightOf = (kind: FigureKind): number => UNIT_DEFS[kind].bodyHeight;
const scaleOf = (kind: FigureKind): number => heightOf(kind) / 1.8;

/**
 * 外觀檢視（網址加上 ?figures）：把一組方塊人（三組：最早的三種、其他士兵、怪物）放在一起，用正交鏡頭從正面、側面看，
 * 旁邊畫出 Drillis & Contini 比例的關節高度線，用來和參考照片比對比例。不載入任何戰鬥。
 */
export class FigureViewer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly meshes: InstancedMesh[] = [];
  private readonly bones = makeBones();
  private readonly scratch = makeScratch();
  private readonly labels: { el: HTMLElement; y: number }[] = [];
  private pose: PoseId = 'stand';
  private view: ViewId = 'front';
  private camera: Camera = new OrthographicCamera();
  private group: GroupId = 'first';
  private team: keyof typeof TEXT.figures.teams = 'player';
  private readonly stride = new Map<Entry, number>();
  private clock = 0;
  private last = performance.now();
  private paused = false;
  /** 比較用：改回只用程式產生的舊動作 */
  private procedural = false;
  /** 畫成模型（SPEC §10.4）；預設跟著設定，可以切回方塊人比較 */
  private useModels = MESH_FIGURES.on;
  private readonly modelGroup = new Group();
  private readonly models = new Map<Entry, MeshFigure>();

  constructor(canvas: HTMLCanvasElement, private readonly overlay: HTMLElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.scene.background = new Color(0xdfe4e6);
    this.scene.add(new HemisphereLight(0xdde8f0, 0x6b6550, 1.2), new AmbientLight(0xffffff, 0.35));
    const sun = new DirectionalLight(0xfff2dd, 2.2);
    sun.position.set(4, 8, 3);
    this.scene.add(sun);
    const ground = new Mesh(new PlaneGeometry(40, 40), new MeshLambertMaterial({ color: 0x8c9a72 }));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    this.addRuler();
    this.scene.add(this.modelGroup);
    for (const entry of ENTRIES) {
      const parts = entry.parts;
      this.stride.set(entry, 0);
      const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: 0xffffff }), parts.length);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
    this.recolor();
    this.buildUi();
    this.setGroup('first');
    this.setView('front');
    window.addEventListener('resize', () => this.setView(this.view));
    requestAnimationFrame(this.frame);
  }

  /** 身後的關節高度線（Drillis & Contini 的比例乘上身高） */
  private addRuler(): void {
    const L = TEXT.figures.lines;
    const rows: [number, string, number][] = [
      [STATURE, L.top, 0x202020],
      [BODY.chinY, L.chin, 0x6a4c93],
      [BODY.shoulderY, L.shoulder, 0x1f6fb2],
      [RATIO.shoulder * STATURE - BODY.upperArm, L.elbow, 0x2a9d8f],
      [BODY.hipY, L.hip, 0xc0503f],
      [0.485 * STATURE, L.wrist, 0x8d6e2f],
      [RATIO.knee * STATURE, L.knee, 0xd97706],
    ];
    for (const [y, text, color] of rows) {
      const line = new Mesh(new BoxGeometry(0.004, 0.006, 6), new MeshLambertMaterial({ color, emissive: color }));
      line.position.set(-0.6, y, 0);
      const side = line.clone();
      side.rotation.y = Math.PI / 2;
      side.position.set(0, y, -0.6);
      this.scene.add(line, side);
      const el = document.createElement('div');
      el.textContent = text;
      el.style.cssText = `position:absolute;font:12px sans-serif;color:#${color.toString(16).padStart(6, '0')};pointer-events:none`;
      this.overlay.append(el);
      this.labels.push({ el, y });
    }
  }

  /** 依目前看的是我方還是敵方上色（衣服和跳色） */
  private recolor(): void {
    ENTRIES.forEach((entry, k) => {
      const mesh = this.meshes[k]!;
      entry.parts.forEach((p, i) => {
        const color = p.paint === 'team' ? COLORS.team[this.team] : p.paint === 'trim' ? COLORS.accent[this.team] : PAINT[p.paint as Exclude<Paint, 'team' | 'trim'>];
        mesh.setColorAt(i, new Color(color));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }

  /** 這個人的模型；還沒載好或沒有模型時是 null */
  private modelOf(entry: Entry): MeshFigure | null {
    const have = this.models.get(entry);
    if (have) return have;
    const id = modelFor(entry.kind, entry.look);
    const template = id ? meshTemplate(id) : null;
    if (!id || !template) return null;
    const model = new MeshFigure(template, this.modelGroup, ownWeapon(entry.kind, id));
    this.models.set(entry, model);
    return model;
  }

  private buildUi(): void {
    const T = TEXT.figures;
    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;left:8px;top:8px;font:13px sans-serif;color:#222;background:rgba(255,255,255,.9);padding:6px 8px;border-radius:4px;max-width:520px';
    const title = document.createElement('div');
    title.innerHTML = `<b>${T.title}</b><br><small>${T.hint}</small>`;
    const back = document.createElement('a');
    back.href = window.location.pathname;
    back.textContent = T.back;
    back.dataset.id = 'figures-back';
    bar.append(back, title);
    const row = <K extends string>(items: Record<K, string>, pick: (k: K) => void, attr: string): void => {
      const div = document.createElement('div');
      div.style.marginTop = '4px';
      for (const [id, label] of Object.entries(items) as [K, string][]) {
        const b = document.createElement('button');
        b.textContent = label;
        b.dataset[attr] = id;
        b.style.marginRight = '4px';
        b.onclick = () => pick(id);
        div.append(b);
      }
      bar.append(div);
    };
    row(T.groups, (g) => this.setGroup(g), 'group');
    row(T.poses, (p) => { this.pose = p; this.clock = 0; }, 'pose');
    row(T.views, (v) => this.setView(v), 'view');
    row(T.teams, (t) => { this.team = t; this.recolor(); }, 'team');
    row({ pause: T.pause }, () => { this.paused = !this.paused; }, 'toggle');
    row({ motion: T.motion.data }, () => this.toggleMotion(), 'toggle');
    row({ model: this.useModels ? T.model.on : T.model.off }, () => this.toggleModels(), 'toggle');
    this.overlay.append(bar);
  }

  private setGroup(g: GroupId): void {
    this.group = g;
    ENTRIES.forEach((e, i) => { this.meshes[i]!.visible = GROUPS[g].includes(e); });
    this.setView(this.view);
  }

  /** 這一組每個人的位置：依身寬排開，置中 */
  private offsets(): number[] {
    const kinds = GROUPS[this.group].map((e) => e.kind);
    const width = kinds.map((k) => 0.7 * scaleOf(k));
    const total = width.reduce((a, b) => a + b, 0) + GAP * (kinds.length - 1);
    let at = -total / 2;
    return width.map((w) => {
      const mid = at + w / 2;
      at += w + GAP;
      return mid;
    });
  }

  private toggleMotion(): void {
    this.procedural = !this.procedural;
    this.clock = 0;
    const button = this.overlay.querySelector<HTMLButtonElement>('[data-toggle="motion"]')!;
    button.textContent = this.procedural ? TEXT.figures.motion.procedural : TEXT.figures.motion.data;
  }

  private toggleModels(): void {
    this.useModels = !this.useModels;
    const button = this.overlay.querySelector<HTMLButtonElement>('[data-toggle="model"]')!;
    button.textContent = this.useModels ? TEXT.figures.model.on : TEXT.figures.model.off;
  }

  private setView(v: ViewId): void {
    this.view = v;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    const aspect = w / h;
    // 整組人加上兩邊的空間；最高的人（巨人 3.2 m）也要放得下
    const kinds = GROUPS[this.group].map((e) => e.kind);
    const offsets = this.offsets();
    const wide = 2 * Math.max(...offsets.map(Math.abs)) + 2.4;
    const tall = Math.max(...kinds.map(heightOf));
    const half = Math.max(1.15, tall * 0.62, wide / 2 / aspect);
    const mid = Math.max(1, half * 0.85);
    if (v === 'front' || v === 'side') {
      const cam = new OrthographicCamera(-half * aspect, half * aspect, half, -half, 0.1, 50);
      if (v === 'front') cam.position.set(10, mid, 0);
      else cam.position.set(0, mid, 10);
      cam.lookAt(0, mid, 0);
      this.camera = cam;
    } else {
      const cam = new PerspectiveCamera(v === 'game' ? 30 : 35, aspect, 0.1, 200);
      // 遊戲距離：大約是戰鬥中鏡頭拉遠時的距離和俯角
      const far = Math.max(1, half / 1.15);
      if (v === 'game') cam.position.set(22, 26, 14);
      else if (v === 'close') cam.position.set(3.2 * far, 1.4 * far, 1.4 * far);
      else cam.position.set(4.5 * far, 3.2 * far, 3.5 * far);
      cam.lookAt(0, (v === 'close' ? 0.75 : 0.9) * far, 0);
      this.camera = cam;
    }
    for (const l of this.labels) l.el.style.display = v === 'front' || v === 'side' ? '' : 'none';
  }

  private state(entry: Entry): FigureState {
    const kind = entry.kind;
    // 仰角約 20°，接近參考照片裡弓手放箭的角度
    const base = {
      kind, stride: this.stride.get(entry)!, speed: 0, ready: false, action: null, pounce: null, aimPitch: 0.35, flinch: 0, block: 0, fallen: 0, dead: false, time: this.clock, diedFor: 0,
    };
    const speed = (SPEED[this.pose] ?? 0) / scaleOf(kind);
    switch (this.pose) {
      case 'walk':
      case 'jog':
      case 'run': return { ...base, speed };
      case 'ready': return { ...base, ready: true };
      // 每 1.5 秒被打一下，踉蹌的程度慢慢淡出
      case 'hurt': return { ...base, ready: true, flinch: Math.max(0, 1 - (this.clock % 1.5) / 0.9) };
      case 'fall': return { ...base, fallen: this.procedural ? Math.min(1, (this.clock / 0.6) ** 2) : 0, dead: true, diedFor: this.clock };
      // 每個人示範一種倒法（被擊飛、往前、往左、往右、往後兩種），每 4 秒重播
      case 'falls': return { ...base, dead: true, diedFor: this.clock % 4, fall: FALL_ORDER[Math.max(0, GROUPS[this.group].indexOf(entry)) % FALL_ORDER.length]! };
      case 'act': {
        const t = this.clock % (CYCLE.windup + CYCLE.recovery + CYCLE.rest);
        // 撲倒者示範撲擊：蓄力、飛撲、壓住
        if (kind === 'pouncer') {
          const phase = t < CYCLE.windup * 0.5 ? 'windup' as const : t < CYCLE.windup + CYCLE.recovery * 0.5 ? 'leap' as const : 'pin' as const;
          const from = phase === 'windup' ? 0 : phase === 'leap' ? CYCLE.windup * 0.5 : CYCLE.windup + CYCLE.recovery * 0.5;
          const span = phase === 'windup' ? CYCLE.windup * 0.5 : phase === 'leap' ? CYCLE.windup * 0.5 + CYCLE.recovery * 0.5 : CYCLE.recovery * 0.5 + CYCLE.rest;
          return { ...base, ready: true, pounce: { phase, progress: Math.min(1, (t - from) / span) } };
        }
        const what = kind === 'archer' || kind === 'grenadier' ? 'shoot' as const : kind === 'sapper' ? 'plant' as const : 'melee' as const;
        const action = t < CYCLE.windup
          ? { kind: what, phase: 'windup' as const, progress: t / CYCLE.windup }
          : t < CYCLE.windup + CYCLE.recovery
            ? { kind: what, phase: 'recovery' as const, progress: (t - CYCLE.windup) / CYCLE.recovery }
            : null;
        return { ...base, ready: true, action };
      }
      default: return base;
    }
  }

  private readonly frame = (now: number): void => {
    const dt = this.paused ? 0 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.clock += dt;
    const root = new Matrix4();
    const local = new Matrix4();
    const m = new Matrix4();
    const entries = GROUPS[this.group];
    const offsets = this.offsets();
    entries.forEach((entry, k) => {
      const kind = entry.kind;
      const size = scaleOf(kind);
      const speed = (SPEED[this.pose] ?? 0) / size;
      const old = this.procedural && PROCEDURAL_KINDS.includes(kind);
      const cycle = old ? 2 * (0.6 + 0.17 * speed) : cycleLength(kind, speed);
      this.stride.set(entry, (this.stride.get(entry)! + (speed * dt) / cycle) % 1);
      if (old) poseFigure(this.state(entry), this.bones);
      else animateFigure(this.state(entry), this.bones, this.scratch);
      // 正面看時左右排開；側面看時前後排開
      const at = this.view === 'side' ? new Vector3(offsets[k]!, 0, 0) : new Vector3(0, 0, offsets[k]!);
      root.compose(at, new Quaternion(), new Vector3(size, size, size));
      const mesh = this.meshes[ENTRIES.indexOf(entry)]!;
      // 模型：身體的方塊不畫；武器、盾和弓仍是方塊，平移到模型的手上（和戰鬥中相同）
      const model = this.useModels ? this.modelOf(entry) : null;
      const own = model !== null && ownWeapon(entry.kind, modelFor(entry.kind, entry.look)!);
      if (model) {
        model.look(new Color(COLORS.team[this.team]), false);
        model.pose(root, this.bones);
      }
      entry.parts.forEach((p, i) => {
        if (model && (p.bone <= BONE.footR || (own && p.bone === BONE.weapon))) {
          mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
          return;
        }
        local.compose(new Vector3(...p.at), new Quaternion().setFromEuler(new Euler(...(p.turn ?? [0, 0, 0]))), new Vector3(...p.size));
        m.multiplyMatrices(root, this.bones[p.bone]!).multiply(local);
        if (model) {
          const shift = p.bone === BONE.weapon ? model.shiftR : model.shiftL;
          m.premultiply(new Matrix4().makeTranslation(shift.x * size, shift.y * size, shift.z * size));
        }
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
    for (const [entry, model] of this.models) model.visible = this.useModels && entries.includes(entry);
    for (const l of this.labels) {
      const v = new Vector3(0, l.y, 2.6).project(this.camera);
      if (this.view === 'side') v.set(-2.6, l.y, 0).project(this.camera);
      l.el.style.left = `${((v.x + 1) / 2) * window.innerWidth + 4}px`;
      l.el.style.top = `${((1 - v.y) / 2) * window.innerHeight - 14}px`;
    }
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.frame);
  };
}
