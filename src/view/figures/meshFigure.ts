import { Bone, BufferGeometry, Color, Group, Matrix4, Mesh, MeshLambertMaterial, Object3D, Quaternion, SkinnedMesh, Texture, Vector3 } from 'three';
import type { Material, ShaderMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { skinnedSilhouetteMaterial } from '../occlusion';
import { COLORS, MESH_FIGURE } from '../viewConfig';
import { BODY, PAINT } from './figureSpec';
import type { Chunk } from './gibs';
import type { HeroLook } from './heroKits';
import type { FigureKind } from './pose';
import { BONE } from './pose';

/**
 * 模型人物（樣品，SPEC §10.4）：用外部做好的蒙皮模型取代方塊人。
 * 動作不用模型自己的動畫：每一幀把方塊人算好的骨頭方向搬到模型的 Mixamo 骨架上，
 * 所以走路、出手、踉蹌、依方向倒地都和方塊人一樣；長戟照方塊人的長戟方向擺，移到模型的右手上。
 * 模型座標：+Z 是面向、+Y 往上、角色的右手在 -X；人物座標：+x 面向、+y 往上、+z 右側。
 */

/** 設定：開啟時有模型的兵種改用模型（只改畫面；設計師在 2026-12-11 要求改成預設） */
export const MESH_FIGURES = { on: true };

/**
 * 模型（設計師在 2026-12-11 要求全部接上）：每個兵種、怪物、巨人和英雄各有自己的模型；
 * 長柄手仍用長戟兵（用模型的長戟）。其他人的武器、盾和弓仍是方塊，模型手上的配件拿掉，
 * 背上和腰上的配件（標槍、箭袋、炸藥包、腰袋、凱的切肉刀、老騎士的劍鞘）留著。
 * 劇情的敵人另外指定模型（`skin`）：馬克國王、日盛騎士的屍體。
 */
const UNIT_MODEL_IDS = ['guard', 'archer', 'skirmisher', 'militia', 'sapper', 'grenadier', 'greatsword', 'grunt', 'hulk', 'runner', 'pouncer', 'giant', 'mark'] as const;
const HERO_MODEL_IDS = ['champion', 'witness', 'pure', 'sun', 'hunter', 'elder', 'hothead', 'steward', 'youth', 'sail', 'herbalist', 'maiden', 'sunCorpse'] as const;
type UnitModelId = (typeof UNIT_MODEL_IDS)[number];
export type ModelId = 'halberdier' | UnitModelId | (typeof HERO_MODEL_IDS)[number];
const UNIT_MODELS: ReadonlySet<string> = new Set(UNIT_MODEL_IDS);
const HERO_MODELS: ReadonlySet<string> = new Set(HERO_MODEL_IDS);
export const modelUrl = (id: ModelId): string =>
  id === 'halberdier' ? 'models/halberdier.glb' : UNIT_MODELS.has(id) ? `models/units/${id}.glb` : `models/heroes/${id}.glb`;
/** 模型自帶、留下來的配件（掛在手以外的骨頭上） */
const KEPT_PROPS: ReadonlySet<string> = new Set(['Javelins', 'Quiver', 'Bombs', 'Waistbag', 'Cleaver_hip', 'Scabbard']);

/** 劇情另外指定的模型代號（不是就回傳 null） */
export const isModelId = (id: string): id is ModelId => id === 'halberdier' || UNIT_MODELS.has(id) || HERO_MODELS.has(id);

/**
 * 這個人用哪個模型；null 是仍畫方塊人。
 * skin 是劇情指定的模型；hero 是騎士和白帆之槍的造型；草藥婦和湖的化身看兵種；其他看兵種，長柄手用長戟兵。
 */
export function modelFor(kind: FigureKind, hero: HeroLook | null, skin: ModelId | null = null): ModelId | null {
  if (skin) return skin;
  if (hero) return hero;
  if (kind === 'herbalist' || kind === 'maiden') return kind;
  if (kind === 'polearm') return 'halberdier';
  return UNIT_MODELS.has(kind) ? (kind as UnitModelId) : null;
}

/** 所有模型的代號（測試用） */
export const modelIds = (): readonly ModelId[] => ['halberdier', ...UNIT_MODEL_IDS, ...HERO_MODEL_IDS];

/** 用模型自己的武器（不畫方塊的武器） */
export const ownWeapon = (kind: FigureKind, model: ModelId): boolean => model === 'halberdier' && kind === 'polearm';

/** 模型的部位（斷肢用），順序和模型的 _PART 編號相同；parent 是父部位，bone 是代表它的方塊人骨頭 */
export const MESH_PARTS = [
  { name: 'torso', parent: -1, bone: BONE.chest },
  { name: 'head', parent: 0, bone: BONE.head },
  { name: 'upperarm_R', parent: 0, bone: BONE.armR },
  { name: 'forearm_R', parent: 2, bone: BONE.foreR },
  { name: 'upperarm_L', parent: 0, bone: BONE.armL },
  { name: 'forearm_L', parent: 4, bone: BONE.foreL },
  { name: 'thigh_R', parent: 0, bone: BONE.thighR },
  { name: 'shin_R', parent: 6, bone: BONE.shinR },
  { name: 'thigh_L', parent: 0, bone: BONE.thighL },
  { name: 'shin_L', parent: 8, bone: BONE.shinL },
] as const;

/**
 * 一塊（身體或飛出去的一段）要顯示哪些部位和哪些斷面蓋。
 * inSet(p)：部位 p 屬於這一塊。斷面蓋 k（關節 k 的切口）只有在切口兩側分屬不同塊時才顯示，
 * 而且只顯示屬於這一塊的那一側（模型裡兩側各有一片，各自標在自己的部位上）。
 */
export function partMasks(inSet: (part: number) => boolean): { parts: number; caps: number } {
  let parts = 0;
  let caps = 0;
  MESH_PARTS.forEach((p, i) => {
    if (inSet(i)) parts |= 1 << i;
    if (p.parent >= 0 && inSet(i) !== inSet(p.parent)) caps |= 1 << i;
  });
  return { parts, caps };
}

/** 模型骨頭對應到方塊人的哪根骨頭；兩個數字是在兩根之間內插（脊椎、脖子） */
type Source = number | readonly [number, number, number];
const MAP: Record<string, { readonly from: Source; readonly child?: string }> = {
  Hips: { from: BONE.pelvis },
  Spine: { from: [BONE.pelvis, BONE.chest, 0.33] },
  Spine1: { from: [BONE.pelvis, BONE.chest, 0.67] },
  Spine2: { from: BONE.chest },
  Neck: { from: [BONE.chest, BONE.head, 0.5] },
  Head: { from: BONE.head },
  LeftShoulder: { from: BONE.chest },
  RightShoulder: { from: BONE.chest },
  LeftArm: { from: BONE.armL, child: 'LeftForeArm' },
  LeftForeArm: { from: BONE.foreL, child: 'LeftHand' },
  LeftHand: { from: BONE.handL, child: 'LeftHand>' },
  RightArm: { from: BONE.armR, child: 'RightForeArm' },
  RightForeArm: { from: BONE.foreR, child: 'RightHand' },
  RightHand: { from: BONE.handR, child: 'RightHand>' },
  LeftUpLeg: { from: BONE.thighL, child: 'LeftLeg' },
  LeftLeg: { from: BONE.shinL, child: 'LeftFoot' },
  LeftFoot: { from: BONE.footL },
  RightUpLeg: { from: BONE.thighR, child: 'RightLeg' },
  RightLeg: { from: BONE.shinR, child: 'RightFoot' },
  RightFoot: { from: BONE.footR },
};

/** 模型座標 → 人物座標：繞 y 轉 90°（模型的 +Z 變成 +x、-X 變成 +z） */
export const MODEL_TO_FIGURE = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
const FIGURE_TO_MODEL = MODEL_TO_FIGURE.clone().invert();
const MODEL_TO_FIGURE_M = new Matrix4().makeRotationFromQuaternion(MODEL_TO_FIGURE);
/** 長戟模型的柄沿 +Y、斧刃朝 +Z；方塊人的長戟斧刃朝 +x */
const HALBERD_TURN = new Matrix4().makeRotationY(Math.PI / 2);

interface BoneInfo {
  readonly name: string;
  readonly parent: number;
  readonly restPos: Vector3;
  readonly restQuat: Quaternion;
  /** 對應的方塊人骨頭，以及「方塊人骨頭的方向 → 模型骨頭的方向」的固定差 */
  readonly from: Source | null;
  readonly offset: Quaternion;
}

/** 載入好的一種模型 */
interface Template {
  readonly scene: Object3D;
  readonly bones: readonly BoneInfo[];
  readonly halberd: Object3D | null;
  readonly map: Texture | null;
  readonly teamMap: Texture | null;
  readonly id: ModelId;
  readonly hipsHeight: number;
}

/** 剪影網格的名字 */
const OUTLINE = 'silhouette';

const templates = new Map<ModelId, Template | 'loading' | 'failed'>();

/** 取得模型；還沒載入就開始載入，載好之前回傳 null */
export function meshTemplate(id: ModelId): Template | null {
  const url = modelUrl(id);
  const t = templates.get(id);
  if (t === undefined) {
    templates.set(id, 'loading');
    new GLTFLoader().load(
      import.meta.env.BASE_URL + url,
      (gltf) => templates.set(id, prepare(gltf.scene, id)),
      undefined,
      (err) => {
        console.error('模型載入失敗', url, err);
        templates.set(id, 'failed');
      },
    );
    return null;
  }
  return typeof t === 'string' ? null : t;
}


const bare = (name: string): string => name.replace(/^mixamorig:?/, '');

/** 方塊人骨頭在靜止時的方向（人物座標）：軀幹和腳掌是正的；手腳的局部 -y 沿著骨頭往下一節、+x 朝前 */
function restFrame(dirToChild: Vector3 | null): Quaternion {
  if (!dirToChild) return new Quaternion();
  const y = dirToChild.clone().normalize().negate();
  const x = new Vector3(1, 0, 0).addScaledVector(y, -y.x);
  if (x.lengthSq() < 1e-6) x.set(0, 0, 1);
  x.normalize();
  const z = new Vector3().crossVectors(x, y);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

function prepare(scene: Object3D, id: ModelId): Template {
  scene.updateMatrixWorld(true);
  const skinned = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh | undefined;
  if (!skinned) throw new Error('模型裡沒有蒙皮網格');
  // 骨頭依階層排好（父在子之前）
  const root = skinned.skeleton.bones.find((b) => !(b.parent instanceof Bone))!;
  const list: Bone[] = [];
  root.traverse((o) => {
    if (o instanceof Bone) list.push(o);
  });
  const index = new Map(list.map((b, i) => [b, i]));
  const worldQ = list.map((b) => b.getWorldQuaternion(new Quaternion()));
  const worldP = list.map((b) => b.getWorldPosition(new Vector3()));
  const byName = new Map(list.map((b, i) => [bare(b.name), i]));
  const bones: BoneInfo[] = list.map((b, i) => {
    const map = MAP[bare(b.name)];
    let offset = new Quaternion();
    if (map) {
      let dir: Vector3 | null = null;
      if (map.child) {
        // 手沒有手指骨：沿用前臂的方向
        const child = map.child.endsWith('>') ? null : byName.get(map.child);
        const fore = bare(b.name).replace('Hand', 'ForeArm');
        const a = child !== undefined && child !== null ? worldP[i]! : worldP[byName.get(fore)!]!;
        const c = child !== undefined && child !== null ? worldP[child]! : worldP[i]!;
        dir = c.clone().sub(a).applyQuaternion(MODEL_TO_FIGURE);
      }
      const figureRest = MODEL_TO_FIGURE.clone().multiply(worldQ[i]!);
      offset = restFrame(dir).invert().multiply(figureRest);
    }
    return {
      name: bare(b.name),
      parent: b.parent instanceof Bone ? index.get(b.parent)! : -1,
      restPos: b.position.clone(),
      restQuat: b.quaternion.clone(),
      from: map ? map.from : null,
      offset,
    };
  });
  // 長戟：從右手拿下來，之後照方塊人的武器擺；其他配件除了背上的都拿掉（改畫方塊的武器）
  const halberd = id === 'halberdier' ? (scene.getObjectByName('Halberd') ?? null) : null;
  halberd?.removeFromParent();
  for (const o of props(scene)) if (!KEPT_PROPS.has(o.name)) o.removeFromParent();
  const material = skinned.material as Material & { map?: Texture | null; metalnessMap?: Texture | null };
  // 部位和斷面蓋的屬性改名（GLSL 裡不用底線開頭的名字）
  const g = skinned.geometry as BufferGeometry;
  const part = g.getAttribute('_part');
  const cap = g.getAttribute('_cap');
  if (part) g.setAttribute('meshPart', part);
  if (cap) g.setAttribute('meshCap', cap);
  return { scene, bones, halberd, map: material.map ?? null, teamMap: material.metalnessMap ?? null, id, hipsHeight: worldP[0]!.y };
}

/** 掛在骨頭上的配件：骨頭底下不是骨頭的東西（多種材質的配件載入後是一個群組） */
function props(scene: Object3D): Object3D[] {
  const out: Object3D[] = [];
  scene.traverse((o) => {
    if (o instanceof Bone) for (const c of o.children) if (!(c instanceof Bone)) out.push(c);
  });
  return out;
}

function bodyMaterial(map: Texture | null, teamMap: Texture | null): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map });
  const uniforms = {
    uTeam: { value: new Color(1, 1, 1) },
    uCorpse: { value: new Color(COLORS.corpse) },
    uCorpseMix: { value: 0 },
    uTeamMap: { value: teamMap },
    uParts: { value: 0x3ff },
    uCaps: { value: 0 },
  };
  m.userData.uniforms = uniforms;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float meshPart;\nattribute float meshCap;\nflat varying float vPart;\nflat varying float vCap;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = meshPart;\nvCap = meshCap;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uTeam;
        uniform vec3 uCorpse;
        uniform float uCorpseMix;
        uniform sampler2D uTeamMap;
        uniform int uParts;
        uniform int uCaps;
        flat varying float vPart;
        flat varying float vCap;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          int part = int(vPart + 0.5);
          if (((uParts >> part) & 1) == 0) discard;
          if (vCap > -0.5 && ((uCaps >> int(vCap + 0.5)) & 1) == 0) discard;
          vec4 mr = texture2D(uTeamMap, vMapUv);
          // 派系色的遮罩在 R 通道（英雄的模型全是 0，不換色）；遮罩裡的底色已洗成灰
          float teamMask = mr.r;
          // 保留布料的明暗，換成派系色（素材規格：底色 × 隊伍色 ÷ 0.55）
          float shade = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(shade) * uTeam, teamMask);
          diffuseColor.rgb = mix(diffuseColor.rgb, uCorpse, uCorpseMix);
        }`,
      );
  };
  return m;
}

/** 長戟：柄是木頭、戟頭是鋼，用方塊人的顏色 */
function halberdMaterials(o: Object3D): void {
  o.traverse((c) => {
    if (!(c instanceof Mesh)) return;
    const list = Array.isArray(c.material) ? c.material : [c.material];
    const next = list.map((m: Material) => new MeshLambertMaterial({ color: m.name === 'wood' ? PAINT.wood : PAINT.steel }));
    c.material = Array.isArray(c.material) ? next : next[0]!;
  });
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _v = new Vector3();
const _v2 = new Vector3();
const _m = new Matrix4();
const _m2 = new Matrix4();
const _s = new Vector3();

interface Piece {
  readonly root: Object3D;
  readonly halberd: Object3D | null;
  readonly chunk: Chunk;
  /** 斷開那一刻的中心和世界矩陣 */
  readonly center: Vector3;
  readonly base: Matrix4;
  readonly halberdBase: Matrix4 | null;
}

/** 一個人的模型 */
export class MeshFigure {
  readonly root = new Object3D();
  private readonly halberd: Object3D | null;
  private readonly bones: Bone[];
  private readonly material: MeshLambertMaterial;
  /** 被建築擋住時的剪影（和方塊人相同的規則） */
  private readonly outlineMaterial: ShaderMaterial;
  private readonly worldQ: Quaternion[];
  private readonly worldP: Vector3[];
  private readonly pieces: Piece[] = [];
  private readonly scene: Object3D;
  private halberdHeld = true;
  /** 模型的手比方塊人的手偏了多少（人物座標）；方塊的武器、盾和弓照這個平移，才會在模型的手上 */
  readonly shiftR = new Vector3();
  readonly shiftL = new Vector3();

  constructor(private readonly t: Template, private readonly parent: Group, weapon: boolean) {
    this.scene = cloneSkinned(t.scene);
    this.root.matrixAutoUpdate = false;
    this.root.add(this.scene);
    const skinned = this.scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    this.material = bodyMaterial(t.map, t.teamMap);
    skinned.material = this.material;
    skinned.frustumCulled = false;
    this.outlineMaterial = skinnedSilhouetteMaterial();
    const outline = new SkinnedMesh(skinned.geometry, this.outlineMaterial);
    outline.bind(skinned.skeleton, skinned.bindMatrix);
    // 在其他半透明的東西（霧片、火）之後畫，和方塊人的剪影相同
    outline.renderOrder = 20;
    outline.name = OUTLINE;
    skinned.parent!.add(outline);
    const byName = new Map<string, Bone>();
    this.scene.traverse((o) => {
      if (o instanceof Bone) byName.set(bare(o.name), o);
    });
    this.bones = t.bones.map((b) => byName.get(b.name)!);
    this.worldQ = t.bones.map(() => new Quaternion());
    this.worldP = t.bones.map(() => new Vector3());
    this.halberd = weapon && t.halberd ? t.halberd.clone() : null;
    if (this.halberd) {
      halberdMaterials(this.halberd);
      this.halberd.matrixAutoUpdate = false;
    }
    this.adopt(this.root);
    if (this.halberd) this.adopt(this.halberd);
    outline.castShadow = false;
    outline.receiveShadow = false;
  }

  /** 加進場景：圖層、影子和群組相同 */
  private adopt(o: Object3D): void {
    o.traverse((c) => {
      c.layers.mask = this.parent.layers.mask;
      c.castShadow = true;
      c.receiveShadow = true;
      c.frustumCulled = false;
    });
    this.parent.add(o);
  }

  set visible(on: boolean) {
    this.root.visible = on;
    if (this.halberd) this.halberd.visible = on && this.halberdHeld;
    for (const p of this.pieces) {
      p.root.visible = on;
      if (p.halberd) p.halberd.visible = on;
    }
  }

  /** 派系色（線性）和屍體色混合的程度；outline 是剪影的顏色（黑色不畫） */
  look(team: Color, dead: boolean, outline: Color = new Color(0, 0, 0)): void {
    (this.outlineMaterial.uniforms.uColor!.value as Color).copy(outline);
    const u = this.material.userData.uniforms as { uTeam: { value: Color }; uCorpseMix: { value: number } };
    u.uTeam.value.copy(team).multiplyScalar(this.t.id === 'halberdier' ? MESH_FIGURE.teamGainHalberdier : MESH_FIGURE.teamGain);
    u.uCorpseMix.value = dead ? MESH_FIGURE.corpse : 0;
    for (const p of this.pieces) {
      const pu = (p.root.userData.material as MeshLambertMaterial).userData.uniforms as typeof u;
      pu.uTeam.value.copy(u.uTeam.value);
      pu.uCorpseMix.value = u.uCorpseMix.value;
    }
  }

  /** 照方塊人的骨頭擺好模型；unit 是人物座標 → 世界的矩陣 */
  pose(unit: Matrix4, figure: readonly Matrix4[]): void {
    const T = this.t;
    T.bones.forEach((b, i) => {
      const bone = this.bones[i]!;
      const pq = b.parent >= 0 ? this.worldQ[b.parent]! : _q2.identity();
      if (b.from !== null) {
        const from = b.from;
        if (typeof from === 'number') _q.setFromRotationMatrix(figure[from]!);
        else _q.setFromRotationMatrix(figure[from[0]]!).slerp(_q2.setFromRotationMatrix(figure[from[1]]!), from[2]);
        // 方塊人骨頭的方向 × 固定差 = 模型骨頭在人物座標的方向；再換回模型座標
        this.worldQ[i]!.copy(FIGURE_TO_MODEL).multiply(_q).multiply(b.offset);
        const parentQ = b.parent >= 0 ? this.worldQ[b.parent]! : _q2.identity();
        bone.quaternion.copy(parentQ).invert().multiply(this.worldQ[i]!);
      } else {
        bone.quaternion.copy(b.restQuat);
        this.worldQ[i]!.copy(pq).multiply(b.restQuat);
      }
      if (b.parent < 0) {
        // 骨盆的位置跟著方塊人（高度換成模型的比例）
        _v.setFromMatrixPosition(figure[BONE.pelvis]!).multiplyScalar(T.hipsHeight / BODY.hipY).applyQuaternion(FIGURE_TO_MODEL);
        bone.position.copy(_v);
        this.worldP[i]!.copy(_v);
      } else {
        bone.position.copy(b.restPos);
        this.worldP[i]!.copy(b.restPos).applyQuaternion(this.worldQ[b.parent]!).add(this.worldP[b.parent]!);
      }
    });
    this.root.matrix.copy(unit).multiply(MODEL_TO_FIGURE_M);
    this.root.matrixWorldNeedsUpdate = true;
    this.handShift(figure, 'RightHand', BONE.handR, this.shiftR);
    this.handShift(figure, 'LeftHand', BONE.handL, this.shiftL);
    if (this.halberd && this.halberdHeld) {
      // 長戟照方塊人的方向，平移到模型右手握的地方
      _m.makeTranslation(this.shiftR.x, this.shiftR.y, this.shiftR.z).multiply(figure[BONE.weapon]!).multiply(HALBERD_TURN);
      this.halberd.matrix.copy(unit).multiply(_m);
      this.halberd.matrixWorldNeedsUpdate = true;
    }
  }

  /** 模型的握點減掉方塊人的握點（方塊人的握點：手腕沿著手往下約手長的 0.45，和 pose.ts 的 GRIP 相同） */
  private handShift(figure: readonly Matrix4[], name: string, bone: number, out: Vector3): void {
    const hand = this.t.bones.findIndex((b) => b.name === name);
    out.set(0, MESH_FIGURE.grip, 0).applyQuaternion(this.worldQ[hand]!).add(this.worldP[hand]!).applyQuaternion(MODEL_TO_FIGURE);
    const ours = _v2.setFromMatrixPosition(figure[bone]!).add(_s.set(0, -1, 0).transformDirection(figure[bone]!).multiplyScalar(BODY.hand * 0.45));
    out.sub(ours);
  }

  /**
   * 陣亡時斷開：chunkOfBone(b) 是方塊人骨頭 b 跟著哪一塊殘肢（-1 是留在身上）。
   * 每一塊殘肢複製一份模型、停在這一刻的姿勢，只顯示屬於它的部位，之後跟著那一塊殘肢移動。
   */
  sever(chunkOfBone: (bone: number) => number, chunks: readonly Chunk[]): void {
    const chunkOf = (part: number): number => chunkOfBone(MESH_PARTS[part]!.bone);
    const body = partMasks((p) => chunkOf(p) < 0);
    this.masks(this.material, body);
    this.outlineMaterial.uniforms.uParts!.value = body.parts;
    const used = new Set<number>();
    MESH_PARTS.forEach((_, p) => {
      const c = chunkOf(p);
      if (c >= 0) used.add(c);
    });
    const weaponChunk = chunkOfBone(BONE.weapon);
    if (weaponChunk >= 0) used.add(weaponChunk);
    for (const c of [...used].sort((a, b) => a - b)) {
      const chunk = chunks[c];
      if (!chunk) continue;
      const hasBody = MESH_PARTS.some((_, p) => chunkOf(p) === c);
      let root: Object3D;
      if (hasBody) {
        root = new Object3D();
        const copy = cloneSkinned(this.scene);
        // 背上的配件留在身上那一份；殘肢不畫剪影
        for (const o of props(copy)) o.removeFromParent();
        copy.getObjectByName(OUTLINE)?.removeFromParent();
        const skinned = copy.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
        const material = bodyMaterial(this.t.map, this.t.teamMap);
        const from = this.material.userData.uniforms as Record<string, { value: unknown }>;
        const to = material.userData.uniforms as Record<string, { value: unknown }>;
        for (const k of ['uTeam', 'uCorpseMix']) to[k]!.value = from[k]!.value instanceof Color ? (from[k]!.value as Color).clone() : from[k]!.value;
        this.masks(material, partMasks((p) => chunkOf(p) === c));
        skinned.material = material;
        root.userData.material = material;
        root.add(copy);
      } else {
        root = new Object3D();
        root.userData.material = this.material;
      }
      root.matrixAutoUpdate = false;
      root.matrix.copy(this.root.matrix);
      this.adopt(root);
      let halberd: Object3D | null = null;
      let halberdBase: Matrix4 | null = null;
      if (c === weaponChunk && this.halberd) {
        halberd = this.halberd.clone();
        halberd.matrixAutoUpdate = false;
        halberdBase = this.halberd.matrix.clone();
        halberd.matrix.copy(halberdBase);
        this.adopt(halberd);
        this.halberdHeld = false;
        this.halberd.visible = false;
      }
      this.pieces.push({ root, halberd, chunk, center: chunk.pos.clone(), base: this.root.matrix.clone(), halberdBase });
    }
  }

  private masks(material: MeshLambertMaterial, m: { parts: number; caps: number }): void {
    const u = material.userData.uniforms as { uParts: { value: number }; uCaps: { value: number } };
    u.uParts.value = m.parts;
    u.uCaps.value = m.caps;
  }

  /** 殘肢跟著飛 */
  movePieces(): void {
    for (const p of this.pieces) {
      // 從斷開那一刻到現在的剛體移動
      _m2.compose(p.chunk.pos, p.chunk.quat, _s.set(1, 1, 1)).multiply(_m.makeTranslation(-p.center.x, -p.center.y, -p.center.z));
      p.root.matrix.multiplyMatrices(_m2, p.base);
      p.root.matrixWorldNeedsUpdate = true;
      if (p.halberd && p.halberdBase) {
        p.halberd.matrix.multiplyMatrices(_m2, p.halberdBase);
        p.halberd.matrixWorldNeedsUpdate = true;
      }
    }
  }
}
