import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, DynamicDrawUsage, Euler, HemisphereLight, InstancedMesh, Matrix4, Mesh,
  MeshLambertMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import type { Camera } from 'three';
import { TEXT } from '../ui/text';
import { BODY, PAINT, RATIO, STATURE } from '../view/figures/figureSpec';
import type { Paint } from '../view/figures/figureSpec';
import { KITS } from '../view/figures/kits';
import type { FigureKind, FigureState } from '../view/figures/pose';
import { animateFigure, cycleLength, makeScratch } from '../view/figures/motion';
import { makeBones, poseFigure } from '../view/figures/pose';
import { COLORS } from '../view/viewConfig';

type PoseId = keyof typeof TEXT.figures.poses;
type ViewId = keyof typeof TEXT.figures.views;
const KINDS: readonly FigureKind[] = ['guard', 'polearm', 'archer'];
/** 三個人之間的距離（公尺） */
const GAP = 1.6;
/** 出手循環：準備、恢復、停一下（秒） */
const CYCLE = { windup: 1.1, recovery: 0.9, rest: 0.6 } as const;

/**
 * 外觀檢視（網址加上 ?figures）：把三種方塊人放在一起，用正交鏡頭從正面、側面看，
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
  private stride = 0;
  private clock = 0;
  private last = performance.now();
  private paused = false;
  /** 比較用：改回只用程式產生的舊動作 */
  private procedural = false;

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
    for (const kind of KINDS) {
      const parts = KITS[kind];
      const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial({ color: 0xffffff }), parts.length);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      parts.forEach((p, i) => mesh.setColorAt(i, new Color(p.paint === 'team' ? COLORS.team.player : PAINT[p.paint as Exclude<Paint, 'team'>])));
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
    this.buildUi();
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

  private buildUi(): void {
    const T = TEXT.figures;
    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;left:8px;top:8px;font:13px sans-serif;color:#222;background:rgba(255,255,255,.9);padding:6px 8px;border-radius:4px;max-width:520px';
    const title = document.createElement('div');
    title.innerHTML = `<b>${T.title}</b>：${KINDS.map((k) => T.kinds[k]).join('、')}<br><small>${T.hint}</small>`;
    bar.append(title);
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
    row(T.poses, (p) => { this.pose = p; this.clock = 0; }, 'pose');
    row(T.views, (v) => this.setView(v), 'view');
    row({ pause: T.pause }, () => { this.paused = !this.paused; }, 'toggle');
    row({ motion: T.motion.data }, () => this.toggleMotion(), 'toggle');
    this.overlay.append(bar);
  }

  private toggleMotion(): void {
    this.procedural = !this.procedural;
    this.clock = 0;
    const button = this.overlay.querySelector<HTMLButtonElement>('[data-toggle="motion"]')!;
    button.textContent = this.procedural ? TEXT.figures.motion.procedural : TEXT.figures.motion.data;
  }

  private setView(v: ViewId): void {
    this.view = v;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    const aspect = w / h;
    // 三個人加上兩邊的空間約 5.4 m 寬、2.2 m 高
    const half = Math.max(1.15, 2.7 / aspect);
    if (v === 'front' || v === 'side') {
      const cam = new OrthographicCamera(-half * aspect, half * aspect, half, -half, 0.1, 50);
      if (v === 'front') cam.position.set(10, 1, 0);
      else cam.position.set(0, 1, 10);
      cam.lookAt(0, 1, 0);
      cam.position.y = 1;
      this.camera = cam;
    } else {
      const cam = new PerspectiveCamera(v === 'game' ? 30 : 35, aspect, 0.1, 200);
      // 遊戲距離：大約是戰鬥中鏡頭拉遠時的距離和俯角
      if (v === 'game') cam.position.set(22, 26, 14);
      else cam.position.set(4.5, 3.2, 3.5);
      cam.lookAt(0, 0.9, 0);
      this.camera = cam;
    }
    for (const l of this.labels) l.el.style.display = v === 'front' || v === 'side' ? '' : 'none';
  }

  private state(kind: FigureKind): FigureState {
    // 仰角約 20°，接近參考照片裡弓手放箭的角度
    const base = { kind, stride: this.stride, speed: 0, ready: false, action: null, aimPitch: 0.35, flinch: 0, block: 0, fallen: 0, dead: false, time: this.clock, diedFor: 0 };
    switch (this.pose) {
      case 'walk': return { ...base, speed: 1.4 };
      case 'jog': return { ...base, speed: 2.8 };
      case 'ready': return { ...base, ready: true };
      case 'fall': return { ...base, fallen: this.procedural ? Math.min(1, (this.clock / 0.6) ** 2) : 0, dead: true, diedFor: this.clock };
      case 'act': {
        const t = this.clock % (CYCLE.windup + CYCLE.recovery + CYCLE.rest);
        const action = t < CYCLE.windup
          ? { kind: kind === 'archer' ? 'shoot' as const : 'melee' as const, phase: 'windup' as const, progress: t / CYCLE.windup }
          : t < CYCLE.windup + CYCLE.recovery
            ? { kind: kind === 'archer' ? 'shoot' as const : 'melee' as const, phase: 'recovery' as const, progress: (t - CYCLE.windup) / CYCLE.recovery }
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
    const speed = this.pose === 'walk' ? 1.4 : this.pose === 'jog' ? 2.8 : 0;
    this.stride = (this.stride + (speed * dt) / (this.procedural ? 2 * (0.6 + 0.17 * speed) : cycleLength(speed))) % 1;
    const root = new Matrix4();
    const local = new Matrix4();
    const m = new Matrix4();
    KINDS.forEach((kind, k) => {
      if (this.procedural) poseFigure(this.state(kind), this.bones);
      else animateFigure(this.state(kind), this.bones, this.scratch);
      const offset = (k - 1) * GAP;
      // 正面看時三個人左右排開；側面看時前後排開
      const at = this.view === 'side' ? new Vector3(offset, 0, 0) : new Vector3(0, 0, offset);
      root.makeTranslation(at.x, at.y, at.z);
      KITS[kind].forEach((p, i) => {
        local.compose(new Vector3(...p.at), new Quaternion().setFromEuler(new Euler(...(p.turn ?? [0, 0, 0]))), new Vector3(...p.size));
        this.meshes[k]!.setMatrixAt(i, m.multiplyMatrices(root, this.bones[p.bone]!).multiply(local));
      });
      this.meshes[k]!.instanceMatrix.needsUpdate = true;
    });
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
