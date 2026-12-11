import { BufferAttribute, BufferGeometry, Mesh, SRGBColorSpace } from 'three';
import type { Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * 場景物件的模型（SPEC §10.5）：素材工作階段做的樹、灌木、岩石和瓦礫（`public/models/scene/`）。
 * 遊戲開始時先載入；載好之前的戰鬥沿用原本的簡單形狀。每個模型拆成照名字分開的網格
 * （例如樹的 Trunk 和 Crown），座標已經算進幾何裡，原點在底部中心、+Y 往上、公尺。
 * 所有模型共用同一張材質圖集，只留第一張。
 */
export const SCENE_MODELS = {
  tree: ['tree_01', 'tree_02', 'tree_03', 'tree_04'],
  bush: ['bush_01', 'bush_02', 'bush_03'],
  rock: ['rock_01', 'rock_02', 'rock_03'],
  stone: ['rubble_01', 'rubble_02', 'rubble_03', 'rubble_04'],
  beam: ['rubble_05', 'rubble_06'],
} as const;

export type SceneModelId = (typeof SCENE_MODELS)[keyof typeof SCENE_MODELS][number];

export interface SceneModel {
  /** 網格名字 → 幾何（同名的合在一起） */
  readonly parts: ReadonlyMap<string, BufferGeometry>;
  /** 模型的外框大小（公尺）：寬（x）、高（y）、深（z） */
  readonly size: readonly [number, number, number];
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
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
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
  return { parts, size: [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!] };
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

/** 開始載入全部場景模型（重複呼叫只載一次）；失敗的模型略過，那一類就沿用簡單形狀 */
export function preloadSceneModels(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  loading = Promise.all(
    sceneModelIds().map((id) =>
      loader
        .loadAsync(import.meta.env.BASE_URL + sceneModelUrl(id))
        .then((gltf) => {
          if (!atlas) {
            gltf.scene.traverse((o) => {
              const map = o instanceof Mesh ? (o.material as { map?: Texture | null }).map : null;
              if (!atlas && map) {
                map.colorSpace = SRGBColorSpace;
                atlas = map;
              }
            });
          }
          models.set(id, extractParts(gltf.scene));
        })
        .catch((err: unknown) => console.error('場景模型載入失敗', id, err)),
    ),
  ).then(() => undefined);
  return loading;
}

/** 一類模型全部載好才用（同一張地圖不會一半新一半舊）；否則是 null */
export function sceneSet(kind: keyof typeof SCENE_MODELS): SceneModel[] | null {
  const list = SCENE_MODELS[kind].map((id) => models.get(id));
  return list.every((m) => m) && atlas ? (list as SceneModel[]) : null;
}

/** 共用的材質圖集；還沒載好是 null */
export const sceneAtlas = (): Texture | null => atlas;
