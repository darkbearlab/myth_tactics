import { BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, RingGeometry, Vector3 } from 'three';
import type { Material, Object3D } from 'three';
import type { ObjectKind } from '../sim/data/script';
import { sceneAtlas, sceneModel } from './sceneModels';
import type { SceneModel, SceneModelId } from './sceneModels';
import { SCENE_PROPS } from './viewConfig';
import type { SimEvent } from '../sim/events';
import type { ObjectView } from '../sim/objects';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { toThree } from './coords';
import { plant, thicketBushes, thicketTrees } from './foliageLayer';
import { COLORS } from './viewConfig';

/** 關卡機關用的模型（SPEC §10.5）；障眼法的樹林用樹的模型 */
const MODEL_OF: Partial<Record<ObjectKind, SceneModelId>> = {
  door: 'interact_door',
  lever: 'interact_lever',
  chest: 'interact_chest',
  hatch: 'interact_hatch',
  altar: 'interact_altar',
  stone: 'interact_runestone',
  spring: 'interact_spring',
};

/**
 * 關卡腳本的物件（SPEC §22）：門、絞盤、箱子、地窖蓋和祭壇。模型載好時用素材工作階段做的模型
 * （SPEC §10.5），會動的部件照模型的轉軸轉；否則用程式產生的方塊拼成。
 * 只讀物件的狀態：門打開時轉開、破掉時變成地上的碎木；用過的絞盤、箱子和地窖蓋會換姿勢。
 * 還能互動的物件腳下有一圈淡淡的金色圓圈。顏色【暫定】，配合陰沉的整體色調。
 */
const COLOR = {
  wood: 0x4b3b2b,
  darkWood: 0x33271c,
  iron: 0x2b2b2d,
  stone: 0x6a665e,
  cloth: 0x5b2a26,
  hole: 0x0b0908,
  ring: 0xc9a45c,
  /** 符石的刻紋：還沒解除時發冷光，解除後變暗 */
  rune: 0x8fb8d8,
  runeSpent: 0x2c3438,
  /** 泉水 */
  water: 0x3d5f6e,
  heal: 0x9fd8b0,
} as const;

/** 障眼法的樹林消失要幾秒；恢復的光圈擴散要幾秒 */
const VANISH_SECONDS = 1.6;
const PULSE_SECONDS = 1.2;

/** 門打開的轉速（弧度／秒）、被打時晃動多久（秒） */
const SWING_SPEED = 3;
const SHAKE_SECONDS = 0.25;

interface Piece {
  readonly o: ObjectView;
  readonly root: Group;
  /** 會轉動的部分：門板、把手、蓋子 */
  readonly moving: Object3D | null;
  /** 雙開門的另一片，轉的方向相反 */
  readonly mirror: Object3D | null;
  /** 繞哪一軸轉（門是 y） */
  readonly axis: 'x' | 'y' | 'z';
  /** 泉水水面的高度：沒水時、滿水時多高 */
  readonly water: readonly [number, number];
  /** 門的碎木，破掉才出現 */
  readonly broken: Object3D | null;
  /** 上鎖的門閂 */
  readonly bar: Object3D | null;
  readonly ring: Mesh;
  /** 關著時的角度、打開時的角度 */
  readonly shut: number;
  readonly open: number;
  angle: number;
  lastHp: number;
  shake: number;
  /** 符石的刻紋、泉水的水面 */
  readonly glow: Mesh | null;
  /** 障眼法的樹林消失的進度（0～1）和要淡出的材質 */
  vanish: number;
  readonly fade: MeshLambertMaterial[];
}

interface Pulse {
  readonly mesh: Mesh;
  readonly radius: number;
  age: number;
}

export class ObjectLayer {
  readonly objects: Object3D[] = [];
  readonly materials: Material[] = [];
  private readonly pieces: Piece[];
  private readonly mats = new Map<number, MeshLambertMaterial>();
  private readonly pulses: Pulse[] = [];
  private readonly fx = new Group();

  constructor(
    objects: readonly ObjectView[],
    private readonly terrain: TerrainQuery,
  ) {
    this.pieces = objects.map((o) => this.build(o, terrain));
    this.objects.push(...this.pieces.map((p) => p.root), this.fx);
  }

  /** 恢復泉用過時，從泉水擴散一圈光 */
  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'areaHealed') continue;
      const p = this.pieces.find((x) => x.o.def.id === e.object);
      if (!p) continue;
      const mat = new MeshBasicMaterial({ color: COLOR.heal, transparent: true, opacity: 0.6, side: DoubleSide, depthWrite: false });
      const mesh = new Mesh(new RingGeometry(0.85, 1, 48), mat);
      mesh.rotation.x = -Math.PI / 2;
      const at = p.o.def.pos;
      toThree({ x: at.x, y: at.y, z: this.terrain.heightAt(at.x, at.y) + 0.15 }, mesh.position);
      this.fx.add(mesh);
      this.pulses.push({ mesh, radius: e.radius, age: 0 });
    }
  }

  private mat(color: number): MeshLambertMaterial {
    let m = this.mats.get(color);
    if (!m) {
      m = new MeshLambertMaterial({ color });
      this.mats.set(color, m);
      this.materials.push(m);
    }
    return m;
  }

  private box(sx: number, sy: number, sz: number, color: number, x = 0, y = 0, z = 0): Mesh {
    const mesh = new Mesh(new BoxGeometry(sx, sy, sz), this.mat(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private modelMat: MeshLambertMaterial | null = null;

  /** 模型共用的材質（貼圖集）；只交給迷霧一次 */
  private atlasMat(): MeshLambertMaterial {
    if (!this.modelMat) {
      this.modelMat = new MeshLambertMaterial({ map: sceneAtlas(), color: SCENE_PROPS.tint.prop, side: DoubleSide });
      this.materials.push(this.modelMat);
    }
    return this.modelMat;
  }

  /** 模型的一個部件：縮放算進幾何；有轉軸的話，部件放在轉軸上，幾何移到轉軸為原點 */
  private part(model: SceneModel, name: string, scale: Vector3, material?: Material): Object3D | null {
    const g = model.parts.get(name);
    if (!g) return null;
    const pivot = model.pivots.get(name)?.clone().multiply(scale) ?? new Vector3();
    const mesh = new Mesh(g.clone().scale(scale.x, scale.y, scale.z).translate(-pivot.x, -pivot.y, -pivot.z), material ?? this.atlasMat());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const holder = new Group();
    holder.position.copy(pivot);
    holder.add(mesh);
    return holder;
  }

  /**
   * 用模型拼出物件；body 已經轉到物件的方向（模型的 x 沿著物件的長邊，正面 +z）。
   * 傳回會動的部件和角度；這一類沒有模型時是 null。
   */
  private buildModel(o: ObjectView, body: Group, L: number, D: number, H: number):
    | { moving: Object3D | null; mirror: Object3D | null; broken: Object3D | null; bar: Object3D | null; glow: Mesh | null; shut: number; open: number; axis: 'x' | 'y' | 'z'; water: readonly [number, number] }
    | null {
    const id = MODEL_OF[o.def.kind];
    const model = id ? sceneModel('interact', id) : null;
    if (!model) return null;
    const [mx, my, mz] = model.size;
    const fit = new Vector3(L / mx, H / my, D / mz);
    const add = (name: string, material?: Material): Object3D | null => {
      const part = this.part(model, name, fit, material);
      if (part) body.add(part);
      return part;
    };
    const out = { moving: null as Object3D | null, mirror: null as Object3D | null, broken: null as Object3D | null, bar: null as Object3D | null, glow: null as Mesh | null, shut: 0, open: 0, axis: 'x' as 'x' | 'y' | 'z', water: [0, 0] as readonly [number, number] };
    switch (o.def.kind) {
      case 'door':
        // 門片的厚度不跟著地圖的長方體縮放
        fit.z = 1;
        out.moving = add('DoorL');
        out.mirror = add('DoorR');
        out.bar = add('Bar');
        out.broken = add('Broken');
        out.axis = 'y';
        out.open = Math.PI / 2;
        break;
      case 'chest':
        add('Chest');
        out.moving = add('Lid');
        out.open = -1.9;
        break;
      case 'hatch':
        add('Frame');
        add('Hole');
        out.moving = add('Lid');
        out.axis = 'z';
        out.open = 1.8;
        break;
      case 'lever':
        add('Winch');
        out.moving = add('Handle');
        out.open = Math.PI * 0.75;
        break;
      case 'stone': {
        add('Stone');
        const mat = new MeshBasicMaterial({ color: COLOR.rune });
        this.materials.push(mat);
        out.glow = (add('Rune', mat)?.children[0] as Mesh | undefined) ?? null;
        break;
      }
      case 'spring': {
        fit.y = 1;
        add('Spring');
        const mat = new MeshLambertMaterial({ color: COLOR.water, emissive: 0x1a3a40 });
        this.materials.push(mat);
        const water = add('Water', mat);
        out.glow = (water?.children[0] as Mesh | undefined) ?? null;
        // 模型的水面在滿水的高度；用完時降到池底
        out.water = [-0.26, 0];
        break;
      }
      default:
        for (const name of model.parts.keys()) add(name);
    }
    return out;
  }

  private build(o: ObjectView, terrain: TerrainQuery): Piece {
    const { def } = o;
    const root = new Group();
    const ground = terrain.heightAt(def.pos.x, def.pos.y);
    toThree({ x: def.pos.x, y: def.pos.y, z: ground }, root.position);
    let moving: Object3D | null = null;
    let mirror: Object3D | null = null;
    let axis: 'x' | 'y' | 'z' = 'x';
    let water: readonly [number, number] = [0.04, 0.26];
    let broken: Object3D | null = null;
    let bar: Object3D | null = null;
    let shut = 0;
    let open = 0;
    let glow: Mesh | null = null;
    const fade: MeshLambertMaterial[] = [];
    // 沿著 x 方向的長度和厚度（Three.js 的 x 是東，-z 是北）
    const along = def.w >= def.h;
    const L = along ? def.w : def.h;
    const D = along ? def.h : def.w;
    const H = def.height;
    const center = { x: terrain.width / 2, y: terrain.height / 2 };
    const body = new Group();
    // 模型的正面朝 +z（南）；門的背面（門閂那一側）朝地圖中心，門往那一側打開
    if (def.kind === 'door') body.rotation.y = along ? (center.y > def.pos.y ? 0 : Math.PI) : center.x > def.pos.x ? -Math.PI / 2 : Math.PI / 2;
    else body.rotation.y = along ? 0 : Math.PI / 2;
    const built = def.kind === 'thicket' ? null : this.buildModel(o, body, L, D, H);
    if (built) {
      root.add(body);
      ({ moving, mirror, broken, bar, glow, shut, open, axis, water } = built);
    } else switch (def.kind) {
      case 'door': {
        // 門軸在西端（南北向的門在南端），門板往門軸的另一邊延伸
        axis = 'y';
        const hinge = new Group();
        hinge.position.set(along ? -L / 2 : 0, 0, along ? 0 : L / 2);
        const panel = new Group();
        panel.add(this.box(L, H, D * 0.6, COLOR.wood, L / 2, H / 2, 0));
        for (const y of [0.25, 0.75]) panel.add(this.box(L, 0.12, D * 0.7, COLOR.iron, L / 2, H * y, 0));
        hinge.add(panel);
        shut = along ? 0 : Math.PI / 2;
        // 往地圖中心那一側打開
        const inward = along ? (center.y > def.pos.y ? 1 : -1) : center.x > def.pos.x ? -1 : 1;
        open = shut + (inward * Math.PI) / 2;
        hinge.rotation.y = o.door?.state === 'open' ? open : shut;
        moving = hinge;
        bar = this.box(along ? L * 0.9 : 0.15, 0.15, along ? 0.15 : L * 0.9, COLOR.iron, 0, H * 0.5, 0);
        // 破掉的門：倒在地上的兩片碎木
        const wreck = new Group();
        wreck.add(this.box(L * 0.5, 0.12, 0.6, COLOR.darkWood, -L * 0.2, 0.06, 0.4), this.box(L * 0.4, 0.12, 0.5, COLOR.wood, L * 0.25, 0.08, -0.5));
        if (!along) wreck.rotation.y = Math.PI / 2;
        broken = wreck;
        root.add(hinge, bar, wreck);
        break;
      }
      case 'lever': {
        // 門閂的絞盤：兩根柱子、一個捲筒和一支把手
        root.add(this.box(0.18, H, 0.18, COLOR.darkWood, -0.35, H / 2, 0), this.box(0.18, H, 0.18, COLOR.darkWood, 0.35, H / 2, 0));
        const drum = new Mesh(new CylinderGeometry(0.16, 0.16, 0.6, 10), this.mat(COLOR.wood));
        drum.rotation.z = Math.PI / 2;
        drum.position.set(0, H * 0.75, 0);
        root.add(drum);
        const handle = new Group();
        handle.position.set(0.42, H * 0.75, 0);
        handle.add(this.box(0.08, 0.6, 0.08, COLOR.iron, 0, 0.3, 0));
        root.add(handle);
        moving = handle;
        shut = 0;
        open = Math.PI * 0.75;
        handle.rotation.x = o.used ? open : shut;
        break;
      }
      case 'chest': {
        root.add(this.box(L, H * 0.7, D, COLOR.wood, 0, H * 0.35, 0), this.box(L * 1.02, 0.08, D * 1.02, COLOR.iron, 0, H * 0.2, 0));
        const lid = new Group();
        lid.position.set(0, H * 0.7, D / 2);
        lid.add(this.box(L, H * 0.3, D, COLOR.darkWood, 0, H * 0.15, -D / 2));
        root.add(lid);
        moving = lid;
        shut = 0;
        open = 1.9;
        lid.rotation.x = o.used ? open : shut;
        break;
      }
      case 'hatch': {
        // 地上的木蓋；打開後露出黑洞
        root.add(this.box(L * 0.9, 0.02, D * 0.9, COLOR.hole, 0, 0.01, 0));
        const lid = new Group();
        lid.position.set(0, 0.05, D / 2);
        lid.add(this.box(L, 0.1, D, COLOR.wood, 0, 0.05, -D / 2));
        for (const x of [-L / 3, L / 3]) lid.add(this.box(0.1, 0.12, D, COLOR.iron, x, 0.06, -D / 2));
        root.add(lid);
        moving = lid;
        shut = 0;
        open = 1.8;
        lid.rotation.x = o.used ? open : shut;
        break;
      }
      case 'altar':
        root.add(this.box(L, H * 0.85, D, COLOR.stone, 0, H * 0.425, 0), this.box(L * 1.1, H * 0.15, D * 1.1, COLOR.stone, 0, H * 0.925, 0), this.box(L * 0.4, 0.02, D * 1.12, COLOR.cloth, 0, H * 0.9, 0));
        break;
      case 'stone': {
        // 立石：略為傾斜的石柱，正面有一道發光的刻紋
        const pillar = new Group();
        pillar.add(this.box(L * 0.8, H, D * 0.6, COLOR.stone, 0, H / 2, 0), this.box(L * 0.6, H * 0.15, D * 0.5, COLOR.stone, 0, H * 1.05, 0));
        glow = new Mesh(new BoxGeometry(0.08, H * 0.6, 0.02), new MeshBasicMaterial({ color: COLOR.rune }));
        glow.position.set(0, H * 0.55, D * 0.31);
        this.materials.push(glow.material as Material);
        pillar.add(glow);
        pillar.rotation.z = 0.06;
        root.add(pillar);
        break;
      }
      case 'spring': {
        // 石頭圍起來的泉水；水面高低表示剩下的次數
        const R = Math.max(L, D) / 2;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const rock = this.box(0.45, 0.35 + (i % 3) * 0.08, 0.35, COLOR.stone, Math.cos(a) * R, 0.18, Math.sin(a) * R);
          rock.rotation.y = a;
          root.add(rock);
        }
        root.add(this.box(R * 1.7, 0.05, R * 1.7, COLOR.hole, 0, 0.02, 0));
        water = [0.04, 0.26];
        glow = new Mesh(new CylinderGeometry(R * 0.85, R * 0.85, 0.04, 20), new MeshLambertMaterial({ color: COLOR.water, emissive: 0x1a3a40 }));
        this.materials.push(glow.material as Material);
        root.add(glow);
        break;
      }
      case 'thicket': {
        // 障眼法的樹林：和密林一樣的樹，材質自己一份，消失時才能淡出
        root.position.set(0, 0, 0);
        const box = { x: def.pos.x - def.w / 2, y: def.pos.y - def.h / 2, w: def.w, h: def.h };
        const bark = new MeshLambertMaterial({ color: COLORS.trunk, transparent: true, opacity: 1 });
        const canopy = new MeshLambertMaterial({ color: COLORS.canopy, transparent: true, opacity: 0.85, depthWrite: true });
        const bush = new MeshLambertMaterial({ color: COLORS.bush, transparent: true, opacity: 1 });
        const plants = plant(thicketTrees(box), thicketBushes(box), terrain, { bark, canopy, bush });
        for (const m of plants) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
        root.add(...plants);
        for (const m of [bark, canopy, bush]) m.userData.base = m.opacity;
        fade.push(bark, canopy, bush);
        this.materials.push(bark, canopy, bush);
        break;
      }
    }
    const ringMat = new MeshBasicMaterial({ color: COLOR.ring, transparent: true, opacity: 0.45, side: DoubleSide, depthWrite: false });
    this.materials.push(ringMat);
    const r = Math.max(L, D) / 2 + 0.5;
    const ring = new Mesh(new RingGeometry(r, r + 0.12, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    if (def.kind === 'thicket') toThree({ x: def.pos.x, y: def.pos.y, z: ground + 0.06 }, ring.position);
    root.add(ring);
    return {
      o, root, moving, mirror, axis, water, broken, bar, ring, shut, open, angle: this.angleOf(o, shut, open), lastHp: o.door?.hp ?? 0, shake: 0,
      glow, vanish: o.removed ? 1 : 0, fade,
    };
  }

  private angleOf(o: ObjectView, shut: number, open: number): number {
    if (o.door) return o.door.state === 'open' ? open : shut;
    return o.used ? open : shut;
  }

  /** 每一幀依物件狀態更新；seconds 是這一幀的遊戲時間 */
  update(seconds: number): void {
    for (const p of this.pieces) {
      const { o } = p;
      const usable = o.enabled && !o.removed && o.def.kind !== 'thicket' && (o.door ? o.door.state !== 'broken' && !o.door.locked : o.charges ? o.charges.left > 0 : !(o.def.once && o.used));
      p.ring.visible = usable;
      this.updateLook(p, seconds);
      if (p.bar) p.bar.visible = o.door?.locked === true && o.door.state === 'closed';
      if (o.door) {
        const broken = o.door.state === 'broken';
        if (p.moving) p.moving.visible = !broken;
        if (p.mirror) p.mirror.visible = !broken;
        if (p.broken) p.broken.visible = broken;
        // 被打時門板晃一下
        if (o.door.hp < p.lastHp) p.shake = SHAKE_SECONDS;
        p.lastHp = o.door.hp;
      }
      if (!p.moving) continue;
      const want = this.angleOf(o, p.shut, p.open);
      const step = SWING_SPEED * seconds;
      p.angle = Math.abs(want - p.angle) <= step ? want : p.angle + Math.sign(want - p.angle) * step;
      p.shake = Math.max(0, p.shake - seconds);
      const wobble = p.shake > 0 ? Math.sin(p.shake * 60) * 0.04 : 0;
      p.moving.rotation[p.axis] = p.angle + wobble;
      if (p.mirror) p.mirror.rotation[p.axis] = -(p.angle + wobble);
    }
    for (const pulse of [...this.pulses]) {
      pulse.age += seconds;
      const k = Math.min(1, pulse.age / PULSE_SECONDS);
      const r = Math.max(0.5, pulse.radius * k);
      pulse.mesh.scale.set(r, r, 1);
      (pulse.mesh.material as MeshBasicMaterial).opacity = 0.6 * (1 - k);
      if (k < 1) continue;
      this.fx.remove(pulse.mesh);
      pulse.mesh.geometry.dispose();
      (pulse.mesh.material as Material).dispose();
      this.pulses.splice(this.pulses.indexOf(pulse), 1);
    }
  }

  /** 符石的刻紋、泉水的水位、障眼法的樹林淡出 */
  private updateLook(p: Piece, seconds: number): void {
    const { o } = p;
    if (o.def.kind === 'stone' && p.glow) (p.glow.material as MeshBasicMaterial).color.setHex(o.used ? COLOR.runeSpent : COLOR.rune);
    if (o.def.kind === 'spring' && p.glow) {
      const full = o.charges ? o.charges.left / o.charges.max : o.used ? 0 : 1;
      p.glow.position.y = p.water[0] + (p.water[1] - p.water[0]) * full;
      p.glow.visible = full > 0;
    }
    if (o.def.kind === 'thicket' || o.removed) {
      if (o.removed && p.vanish < 1) p.vanish = Math.min(1, p.vanish + seconds / VANISH_SECONDS);
      // 淡出並往下沉，最後整個隱藏
      for (const m of p.fade) m.opacity = (m.userData.base as number) * (1 - p.vanish);
      if (p.fade.length > 0) p.root.position.y = -p.vanish * 2;
      p.root.visible = p.vanish < 1;
    }
  }
}
