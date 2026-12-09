import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, RingGeometry, Sprite, SpriteMaterial, Vector3,
  DynamicDrawUsage, Mesh, DoubleSide,
} from 'three';
import type { BattleView } from '../../sim/battle';
import type { SimEvent } from '../../sim/events';
import type { TerrainQuery } from '../../sim/terrain/heightfield';
import { toThree } from '../coords';
import { unitPose } from '../unitPose';

/**
 * 回血的畫面（設計師在 2026-12-07 要求）：頭上冒出綠色數字，身邊升起綠色的小方塊，腳下擴散一圈綠光。
 * 包紮每拍只補一點，所以同一個人的回血先累積，最快每 FLUSH_SECONDS 秒冒一次數字。
 */
const COLOR = '#7fe39a';
const GLOW = 0x7fe39a;
const FLUSH_SECONDS = 0.6;
/** 數字只在頭上小小飄一下（設計師在 2026-12-07 要求，原本 1.3 秒、往上 1.1 m） */
const NUMBER_SECONDS = 1;
const NUMBER_RISE = 0.3;
/** 數字固定佔畫面高度的比例，鏡頭拉遠也看得清楚 */
const NUMBER_HEIGHT = 0.028;
const MOTE_SECONDS = 1.1;
const MOTES_PER_HEAL = 7;
const MAX_MOTES = 240;
const RING_SECONDS = 0.6;
const MAX_RINGS = 24;

interface Floating { readonly unitId: number; readonly sprite: Sprite; readonly at: { x: number; y: number }; age: number }
/** 同時冒出來、離得很近的數字往上疊，不重疊 */
const STACK_RADIUS = 8;
const STACK_SECONDS = 0.5;
interface Mote { readonly unitId: number; readonly dx: number; readonly dy: number; readonly lift: number; age: number }
interface Ring { readonly unitId: number; readonly mesh: Mesh; age: number }

/** 不用 Math.random：同一個人同一次回血，小方塊的位置都一樣（只是畫面，但好重現） */
const jitter = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

export class HealFx {
  readonly root = new Group();
  private readonly pending = new Map<number, number>();
  private readonly cooldown = new Map<number, number>();
  private readonly textures = new Map<string, CanvasTexture>();
  private floating: Floating[] = [];
  private motes: Mote[] = [];
  private rings: Ring[] = [];
  private serial = 0;
  private readonly moteMesh = new InstancedMesh(
    new BoxGeometry(0.11, 0.11, 0.11),
    new MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.9, depthWrite: false, blending: AdditiveBlending, toneMapped: false }),
    MAX_MOTES,
  );
  private readonly ringGeometry = new RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();

  constructor() {
    this.moteMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.moteMesh.count = 0;
    this.moteMesh.frustumCulled = false;
    this.root.add(this.moteMesh);
    // 場景換掉時一起清掉貼圖
    (this.root as Group & { dispose?: () => void }).dispose = () => this.dispose();
  }

  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) if (e.type === 'healed') this.pending.set(e.unitId, (this.pending.get(e.unitId) ?? 0) + e.amount);
  }

  /** seconds 是畫面經過的時間；暫停時傳入 0 */
  update(view: BattleView, ground: TerrainQuery, alpha: number, seconds: number): void {
    for (const [id, left] of this.cooldown) this.cooldown.set(id, left - seconds);
    for (const [id, amount] of this.pending) {
      if ((this.cooldown.get(id) ?? 0) > 0 || amount < 0.5) continue;
      this.pending.delete(id);
      this.cooldown.set(id, FLUSH_SECONDS);
      const u = view.units.find((x) => x.id === id);
      if (!u || !view.visible(id)) continue;
      this.spawn(id, Math.round(amount), u.pos);
    }

    let motes = 0;
    for (const f of this.floating) f.age += seconds;
    for (const m of this.motes) m.age += seconds;
    for (const r of this.rings) r.age += seconds;
    for (const f of this.floating.filter((x) => x.age >= NUMBER_SECONDS)) {
      this.root.remove(f.sprite);
      f.sprite.material.dispose();
    }
    for (const r of this.rings.filter((x) => x.age >= RING_SECONDS)) {
      this.root.remove(r.mesh);
      (r.mesh.material as MeshBasicMaterial).dispose();
    }
    this.floating = this.floating.filter((x) => x.age < NUMBER_SECONDS);
    this.motes = this.motes.filter((x) => x.age < MOTE_SECONDS);
    this.rings = this.rings.filter((x) => x.age < RING_SECONDS);

    const at = (id: number): { x: number; y: number; z: number; top: number } | null => {
      const u = view.units.find((x) => x.id === id);
      if (!u) return null;
      const { foot } = unitPose(u, ground, alpha);
      return { ...foot, top: foot.z + u.def.bodyHeight };
    };
    for (const f of this.floating) {
      const p = at(f.unitId);
      f.sprite.visible = p !== null;
      if (!p) continue;
      const k = f.age / NUMBER_SECONDS;
      // 先快後慢地往上飄，後半段淡出
      const rise = NUMBER_RISE * (1 - (1 - k) * (1 - k));
      toThree({ x: p.x, y: p.y, z: p.top + 0.35 + rise }, f.sprite.position);
      f.sprite.material.opacity = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
    }
    for (const m of this.motes) {
      const p = at(m.unitId);
      if (!p || motes >= MAX_MOTES) continue;
      const k = m.age / MOTE_SECONDS;
      const size = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      this.rotation.setFromAxisAngle(this.position.set(0, 1, 0), m.age * 4 + m.dx * 10);
      this.matrix.compose(toThree({ x: p.x + m.dx, y: p.y + m.dy, z: p.z + m.lift + k * 1.5 }, this.position), this.rotation, this.scale.setScalar(Math.max(0.01, size)));
      this.moteMesh.setMatrixAt(motes++, this.matrix);
    }
    this.moteMesh.count = motes;
    this.moteMesh.instanceMatrix.needsUpdate = true;
    for (const r of this.rings) {
      const p = at(r.unitId);
      r.mesh.visible = p !== null;
      if (!p) continue;
      const k = r.age / RING_SECONDS;
      toThree({ x: p.x, y: p.y, z: p.z + 0.08 }, r.mesh.position);
      r.mesh.scale.setScalar(0.35 + k * 0.9);
      (r.mesh.material as MeshBasicMaterial).opacity = 0.75 * (1 - k);
    }
  }

  private spawn(unitId: number, amount: number, at: { x: number; y: number }): void {
    const n = this.serial++;
    const sprite = new Sprite(new SpriteMaterial({ map: this.texture(`+${amount}`), transparent: true, depthTest: false, depthWrite: false, toneMapped: false, sizeAttenuation: false }));
    const tex = sprite.material.map!;
    const aspect = (tex.image as HTMLCanvasElement).width / (tex.image as HTMLCanvasElement).height;
    sprite.scale.set(NUMBER_HEIGHT * aspect, NUMBER_HEIGHT, 1);
    sprite.renderOrder = 5;
    const stack = this.floating.filter((f) => f.age < STACK_SECONDS && Math.hypot(f.at.x - at.x, f.at.y - at.y) < STACK_RADIUS).length;
    // center 是貼圖上對準位置的那一點；往下移就等於整個數字往上移，用畫面上的高度疊，不受鏡頭遠近影響
    sprite.center.set(0.5, 0.5 - stack * 1.05);
    this.root.add(sprite);
    this.floating.push({ unitId, sprite, at: { x: at.x, y: at.y }, age: 0 });
    for (let i = 0; i < MOTES_PER_HEAL; i++) {
      const angle = (i / MOTES_PER_HEAL) * Math.PI * 2 + jitter(n, i) * 0.8;
      const r = 0.25 + jitter(i, n) * 0.3;
      this.motes.push({ unitId, dx: Math.cos(angle) * r, dy: Math.sin(angle) * r, lift: 0.2 + jitter(n + 1, i) * 0.9, age: -jitter(i + 3, n) * 0.25 });
    }
    if (this.motes.length > MAX_MOTES) this.motes.splice(0, this.motes.length - MAX_MOTES);
    const mesh = new Mesh(this.ringGeometry, new MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.75, side: DoubleSide, depthWrite: false, toneMapped: false }));
    this.root.add(mesh);
    this.rings.push({ unitId, mesh, age: 0 });
    if (this.rings.length > MAX_RINGS) {
      const old = this.rings.shift()!;
      this.root.remove(old.mesh);
      (old.mesh.material as MeshBasicMaterial).dispose();
    }
  }

  /** 數字的貼圖：綠字加深色外框，同樣的數字共用一張 */
  private texture(text: string): CanvasTexture {
    let t = this.textures.get(text);
    if (t) return t;
    const canvas = document.createElement('canvas');
    const h = 64;
    const g = canvas.getContext('2d')!;
    const font = `bold ${h * 0.78}px sans-serif`;
    g.font = font;
    canvas.width = Math.ceil(g.measureText(text).width + h * 0.4);
    canvas.height = h;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = h * 0.14;
    g.strokeStyle = 'rgba(8, 24, 12, 0.9)';
    g.strokeText(text, canvas.width / 2, h / 2);
    g.fillStyle = COLOR;
    g.fillText(text, canvas.width / 2, h / 2);
    t = new CanvasTexture(canvas);
    this.textures.set(text, t);
    return t;
  }

  private dispose(): void {
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
    for (const f of this.floating) f.sprite.material.dispose();
    for (const r of this.rings) (r.mesh.material as MeshBasicMaterial).dispose();
    this.ringGeometry.dispose();
    this.moteMesh.geometry.dispose();
    (this.moteMesh.material as MeshBasicMaterial).dispose();
  }
}
