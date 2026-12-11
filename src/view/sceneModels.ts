import { BufferAttribute, BufferGeometry, Mesh, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import type { Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * 場景物件的模型（SPEC §10.5）：素材工作階段做的樹、灌木、岩石和瓦礫（`public/models/scene/`）。
 * 遊戲開始時先載入；載好之前的戰鬥沿用原本的簡單形狀。每個模型拆成照名字分開的網格
 * （例如樹的 Trunk 和 Crown），座標已經算進幾何裡，原點在底部中心、+Y 往上、公尺，正面朝 +Z。
 * 所有模型共用同一張材質圖集 atlas.jpg（tools/stripSceneModels.ts 從模型裡拿出來的）。
 */
export const SCENE_MODELS = {
  tree: ['tree_01', 'tree_02', 'tree_03', 'tree_04'],
  bush: ['bush_01', 'bush_02', 'bush_03'],
  rock: ['rock_01', 'rock_02', 'rock_03'],
  stone: ['rubble_01', 'rubble_02', 'rubble_03', 'rubble_04'],
  beam: ['rubble_05', 'rubble_06'],
  deadtree: ['deadtree_01', 'deadtree_02'],
  stump: ['stump_01', 'stump_02', 'stump_03', 'stump_04'],
  /** 石墓碑（01～03）、木十字架和墳堆（04）、墳堆（05） */
  grave: ['grave_01', 'grave_02', 'grave_03', 'grave_04', 'grave_05'],
  tent: ['tent_01', 'tent_02'],
  well: ['well_01'],
  haystack: ['haystack_01', 'haystack_02'],
  /** 關卡機關，順序固定：祭壇、寶箱、木門、地窖門、絞盤、符石、恢復泉 */
  interact: ['interact_altar', 'interact_chest', 'interact_door', 'interact_hatch', 'interact_lever', 'interact_runestone', 'interact_spring'],
  /** 木桶、木箱、麻袋、麻袋堆、陶罐、水桶、柴堆、車輪、木凳 */
  clutter: ['townclutter_01', 'townclutter_02', 'townclutter_03', 'townclutter_04', 'townclutter_05', 'townclutter_06', 'townclutter_07', 'townclutter_08', 'townclutter_09'],
  /** 箭、箭叢、斷矛、頭盔、盾、旗桿、人骨、馬頭骨 */
  battlefield: ['battlefield_01', 'battlefield_02', 'battlefield_03', 'battlefield_04', 'battlefield_05', 'battlefield_06', 'battlefield_07', 'battlefield_08'],
  /** 路標、界石、短倒木、蘑菇、小蕨叢、小石塊 */
  wild: ['wild_01', 'wild_02', 'wild_03', 'wild_04', 'wild_05', 'wild_06'],
  /** 小船、渡船 */
  boat: ['boat_01', 'boat_02'],
  /** 木樁、一排木樁、木棧板 */
  pier: ['pier_01', 'pier_02', 'pier_03'],
  /** 漁網架、繫船樁 */
  shore: ['shore_01', 'shore_02'],
} as const;

export type SceneModelId = (typeof SCENE_MODELS)[keyof typeof SCENE_MODELS][number];

export interface SceneModel {
  /** 網格名字 → 幾何（同名的合在一起） */
  readonly parts: ReadonlyMap<string, BufferGeometry>;
  /** 模型的外框大小（公尺）：寬（x）、高（y）、深（z） */
  readonly size: readonly [number, number, number];
  /** 有轉軸的部件（門片、蓋子、把手）：節點的位置，就是轉軸（模型座標） */
  readonly pivots: ReadonlyMap<string, Vector3>;
}

const models = new Map<SceneModelId, SceneModel>();
let atlas: Texture | null = null;
let loading: Promise<void> | null = null;

export const sceneModelIds = (): SceneModelId[] => Object.values(SCENE_MODELS).flat();
export const sceneModelUrl = (id: SceneModelId): string => `models/scene/${id}.glb`;

/** 取出模型的網格：把節點的位置算進幾何，照名字分開 */
export function extractParts(root: Object3D): SceneModel {
  root.updateMatrixWorld(true);
  const parts = new Map<string, BufferGeometry>();
  const pivots = new Map<string, Vector3>();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    if (o.position.lengthSq() > 0) pivots.set(o.name, new Vector3().setFromMatrixPosition(o.matrixWorld));
    const g = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(key)) g.deleteAttribute(key);
    const name = o.name || 'part';
    parts.set(name, parts.has(name) ? merge(parts.get(name)!, g) : g);
  });
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const g of parts.values()) {
    g.computeBoundingBox();
    const b = g.boundingBox!;
    [b.min.x, b.min.y, b.min.z].forEach((v, i) => (lo[i] = Math.min(lo[i]!, v)));
    [b.max.x, b.max.y, b.max.z].forEach((v, i) => (hi[i] = Math.max(hi[i]!, v)));
  }
  return { parts, size: [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!], pivots };
}

function merge(a: BufferGeometry, b: BufferGeometry): BufferGeometry {
  const ai = a.index ? a.toNonIndexed() : a;
  const bi = b.index ? b.toNonIndexed() : b;
  const out = new BufferGeometry();
  for (const key of Object.keys(ai.attributes)) {
    const x = ai.getAttribute(key);
    const y = bi.getAttribute(key);
    if (!y) continue;
    const arr = new Float32Array(x.array.length + y.array.length);
    arr.set(x.array as Float32Array);
    arr.set(y.array as Float32Array, x.array.length);
    out.setAttribute(key, new BufferAttribute(arr, x.itemSize));
  }
  return out;
}

export const sceneAtlasUrl = 'models/scene/atlas.jpg';

/** 開始載入全部場景模型和圖集（重複呼叫只載一次）；失敗的模型略過，那一類就沿用簡單形狀 */
export function preloadSceneModels(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL;
  const texture = new TextureLoader()
    .loadAsync(base + sceneAtlasUrl)
    .then((t) => {
      // glTF 的貼圖座標不上下翻轉
      t.flipY = false;
      t.colorSpace = SRGBColorSpace;
      t.needsUpdate = true;
      atlas = t;
    })
    .catch((err: unknown) => console.error('場景模型的圖集載入失敗', err));
  loading = Promise.all([
    texture,
    ...sceneModelIds().map((id) =>
      loader
        .loadAsync(base + sceneModelUrl(id))
        .then((gltf) => void models.set(id, extractParts(gltf.scene)))
        .catch((err: unknown) => console.error('場景模型載入失敗', id, err)),
    ),
  ]).then(() => undefined);
  return loading;
}

/** 一類模型全部載好才用（同一張地圖不會一半新一半舊）；否則是 null */
export function sceneSet(kind: keyof typeof SCENE_MODELS): SceneModel[] | null {
  const list = SCENE_MODELS[kind].map((id) => models.get(id));
  return list.every((m) => m) && atlas ? (list as SceneModel[]) : null;
}

/** 共用的材質圖集；還沒載好是 null */
export const sceneAtlas = (): Texture | null => atlas;

/** 指定的一個模型；那一類還沒全部載好時是 null */
export function sceneModel(kind: keyof typeof SCENE_MODELS, id: SceneModelId): SceneModel | null {
  return sceneSet(kind) ? models.get(id) ?? null : null;
}

const merged = new WeakMap<SceneModel, BufferGeometry>();

/** 模型所有部件合成一個幾何（不會動的小東西用） */
export function mergedGeometry(model: SceneModel): BufferGeometry {
  let g = merged.get(model);
  if (!g) {
    const parts = [...model.parts.values()];
    g = parts.slice(1).reduce((a, b) => merge(a, b), parts[0]!);
    merged.set(model, g);
  }
  return g;
}
