import { BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, RingGeometry } from 'three';
import type { Material, Object3D } from 'three';
import type { ObjectView } from '../sim/objects';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { toThree } from './coords';

/**
 * 關卡腳本的物件（SPEC §22）：門、絞盤、箱子、地窖蓋和祭壇，用程式產生的方塊拼成。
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
} as const;

/** 門打開的轉速（弧度／秒）、被打時晃動多久（秒） */
const SWING_SPEED = 3;
const SHAKE_SECONDS = 0.25;

interface Piece {
  readonly o: ObjectView;
  readonly root: Group;
  /** 會轉動的部分：門板、把手、蓋子 */
  readonly moving: Object3D | null;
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
}

export class ObjectLayer {
  readonly objects: Object3D[] = [];
  readonly materials: Material[] = [];
  private readonly pieces: Piece[];
  private readonly mats = new Map<number, MeshLambertMaterial>();

  constructor(objects: readonly ObjectView[], terrain: TerrainQuery) {
    this.pieces = objects.map((o) => this.build(o, terrain));
    this.objects.push(...this.pieces.map((p) => p.root));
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

  private build(o: ObjectView, terrain: TerrainQuery): Piece {
    const { def } = o;
    const root = new Group();
    const ground = terrain.heightAt(def.pos.x, def.pos.y);
    toThree({ x: def.pos.x, y: def.pos.y, z: ground }, root.position);
    let moving: Object3D | null = null;
    let broken: Object3D | null = null;
    let bar: Object3D | null = null;
    let shut = 0;
    let open = 0;
    // 沿著 x 方向的長度和厚度（Three.js 的 x 是東，-z 是北）
    const along = def.w >= def.h;
    const L = along ? def.w : def.h;
    const D = along ? def.h : def.w;
    const H = def.height;
    switch (def.kind) {
      case 'door': {
        // 門軸在西端（南北向的門在南端），門板往門軸的另一邊延伸
        const hinge = new Group();
        hinge.position.set(along ? -L / 2 : 0, 0, along ? 0 : L / 2);
        const panel = new Group();
        panel.add(this.box(L, H, D * 0.6, COLOR.wood, L / 2, H / 2, 0));
        for (const y of [0.25, 0.75]) panel.add(this.box(L, 0.12, D * 0.7, COLOR.iron, L / 2, H * y, 0));
        hinge.add(panel);
        shut = along ? 0 : Math.PI / 2;
        // 往地圖中心那一側打開
        const center = { x: terrain.width / 2, y: terrain.height / 2 };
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
    }
    const ringMat = new MeshBasicMaterial({ color: COLOR.ring, transparent: true, opacity: 0.45, side: DoubleSide, depthWrite: false });
    this.materials.push(ringMat);
    const r = Math.max(L, D) / 2 + 0.5;
    const ring = new Mesh(new RingGeometry(r, r + 0.12, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    root.add(ring);
    return { o, root, moving, broken, bar, ring, shut, open, angle: this.angleOf(o, shut, open), lastHp: o.door?.hp ?? 0, shake: 0 };
  }

  private angleOf(o: ObjectView, shut: number, open: number): number {
    if (o.door) return o.door.state === 'open' ? open : shut;
    return o.used ? open : shut;
  }

  /** 每一幀依物件狀態更新；seconds 是這一幀的遊戲時間 */
  update(seconds: number): void {
    for (const p of this.pieces) {
      const { o } = p;
      const usable = o.enabled && (o.door ? o.door.state !== 'broken' && !o.door.locked : !(o.def.once && o.used));
      p.ring.visible = usable;
      if (p.bar) p.bar.visible = o.door?.locked === true && o.door.state === 'closed';
      if (o.door) {
        const broken = o.door.state === 'broken';
        if (p.moving) p.moving.visible = !broken;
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
      if (o.def.kind === 'door') p.moving.rotation.y = p.angle + wobble;
      else p.moving.rotation.x = p.angle;
    }
  }
}
