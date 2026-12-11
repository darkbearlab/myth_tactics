import {
  ConeGeometry, CylinderGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import { DoubleSide } from 'three';
import { sceneAtlas, sceneSet } from './sceneModels';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Foliage, Obstacle } from '../sim/terrain/mapData';
import { toThree } from './coords';
import { COLORS, SCENE_PROPS } from './viewConfig';

/** 每多少平方公尺（乘上濃密程度）放一棵樹或一叢灌木；只是外觀【暫定】 */
const AREA_PER_TREE = 10;
const AREA_PER_BUSH = 3.5;
/** 樹幹、樹冠和灌木的大小（公尺）；設計師在 2026-12-04 要求放大 */
const TREE = { trunk: 2.2, trunkRadius: 0.3, canopyRadius: 2.3, canopyHeight: 5.8 } as const;
const BUSH = { radius: 1.1, height: 1.2 } as const;
/** 樹冠半透明，站在樹林裡的人還看得到 */
const CANOPY_OPACITY = 0.8;
/**
 * 樹幹和樹冠在畫面上要像一棵實心的樹，不能透過樹冠看到樹幹（設計師在 2026-12-06 要求）；
 * 但樹冠仍要半透明，站在樹林裡的人才看得到。做法：
 * 1. 樹冠在不透明的東西（人、地形）之後畫，所以人還是透得出來；樹冠寫入深度。
 * 2. 樹幹改到樹冠之後才畫，被樹冠擋住的部分深度檢查不過，就不會畫出來。
 * 3. 兩者都在迷霧霧片（renderOrder 1～3）之前畫；樹冠寫了深度，躲在樹冠後面的霧片不會蓋上去，
 *    在樹冠前面的霧片照常蓋上。樹冠比霧片高，所以在迷霧裡自己再蓋一層薄霧（FOG_VOLUME.veil）。
 */
const CANOPY_RENDER_ORDER = 0.5;
const TRUNK_RENDER_ORDER = 0.6;

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** 固定的擬亂數，只用來排列外觀，每次載入都一樣 */
function scatter(f: Foliage, index: number, areaPer: number): Spot[] {
  const count = Math.max(1, Math.round((Math.PI * f.r * f.r * f.density) / areaPer));
  let seed = (index + 1) * 2654435761;
  const next = (): number => {
    seed = (seed ^ (seed << 13)) >>> 0;
    seed = (seed ^ (seed >>> 17)) >>> 0;
    seed = (seed ^ (seed << 5)) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: count }, () => {
    const a = next() * Math.PI * 2;
    const d = f.r * Math.sqrt(next());
    return { x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d, size: 0.8 + next() * 0.4 };
  });
}

/** 擋路的密林（SPEC §22.12）：樹幹的間距和灌木的間距（公尺）；只是外觀【暫定】 */
const THICKET = { treeGap: 2.1, bushGap: 1.5 } as const;

/** 在方塊裡排滿樹或灌木：固定的格子加上擬亂數的偏移，每次載入都一樣 */
export function thicketSpots(box: { x: number; y: number; w: number; h: number }, gap: number, salt: number): Spot[] {
  const spots: Spot[] = [];
  let seed = (Math.floor(box.x * 7 + box.y * 13) + salt) * 2654435761;
  const next = (): number => {
    seed = (seed ^ (seed << 13)) >>> 0;
    seed = (seed ^ (seed >>> 17)) >>> 0;
    seed = (seed ^ (seed << 5)) >>> 0;
    return seed / 4294967296;
  };
  const cols = Math.max(1, Math.round(box.w / gap));
  const rows = Math.max(1, Math.round(box.h / gap));
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = box.x + ((i + 0.5 + (next() - 0.5) * 0.7) * box.w) / cols;
      const y = box.y + ((j + 0.5 + (next() - 0.5) * 0.7) * box.h) / rows;
      spots.push({ x, y, size: 0.85 + next() * 0.4 });
    }
  }
  return spots;
}

export const thicketTrees = (box: { x: number; y: number; w: number; h: number }): Spot[] => thicketSpots(box, THICKET.treeGap, 1);
export const thicketBushes = (box: { x: number; y: number; w: number; h: number }): Spot[] => thicketSpots(box, THICKET.bushGap, 2);

/** 樹幹、樹冠和灌木的形狀；密林和障眼法的樹林共用 */
export const treeShapes = {
  trunk: (): CylinderGeometry => new CylinderGeometry(TREE.trunkRadius, TREE.trunkRadius, TREE.trunk, 6).translate(0, TREE.trunk / 2, 0),
  crown: (): ConeGeometry => new ConeGeometry(TREE.canopyRadius, TREE.canopyHeight, 7).translate(0, TREE.trunk + TREE.canopyHeight / 2 - 0.3, 0),
  bush: (): SphereGeometry => new SphereGeometry(BUSH.radius, 7, 5).scale(1, BUSH.height / (BUSH.radius * 2), 1).translate(0, BUSH.height / 2, 0),
  canopyOrder: CANOPY_RENDER_ORDER,
  trunkOrder: TRUNK_RENDER_ORDER,
} as const;

/** 把形狀放到每個位置上 */
export function placeAll(geometry: BufferGeometry, material: MeshLambertMaterial, spots: readonly Spot[], terrain: TerrainQuery, turn = false): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, spots.length);
  const m = new Matrix4();
  const q = new Quaternion();
  spots.forEach((p, i) => {
    const at = toThree({ x: p.x, y: p.y, z: terrain.heightAt(p.x, p.y) });
    if (turn) q.setFromAxisAngle(UP, spinOf(p));
    mesh.setMatrixAt(i, m.compose(at, q, new Vector3(p.size, p.size, p.size)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

const UP = new Vector3(0, 1, 0);
/** 由位置決定的 0～1 亂數（選哪個模型、轉多少） */
const spotHash = (p: Spot, k: number): number => {
  const v = Math.sin(p.x * 12.9898 + p.y * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};
const spinOf = (p: Spot): number => spotHash(p, 1) * Math.PI * 2;

/** 樹和灌木要用的三種材質；有模型時貼上圖集、顏色改成白色（SPEC §10.5） */
export interface PlantMaterials {
  readonly bark: MeshLambertMaterial;
  readonly canopy: MeshLambertMaterial;
  readonly bush: MeshLambertMaterial;
}

function dress(m: MeshLambertMaterial, tint: number): void {
  const atlas = sceneAtlas();
  if (!atlas) return;
  m.map = atlas;
  m.color.setHex(tint);
  m.side = DoubleSide;
  m.needsUpdate = true;
}

/**
 * 把樹和灌木種到這些位置：模型載好時每個位置照位置選一個模型、隨機轉向；
 * 否則用原本的圓柱、圓錐和球。樹幹和樹冠的畫圖順序照 CANOPY_RENDER_ORDER 的說明。
 */
export function plant(trees: readonly Spot[], bushes: readonly Spot[], terrain: TerrainQuery, mats: PlantMaterials): InstancedMesh[] {
  const out: InstancedMesh[] = [];
  const put = (g: BufferGeometry, m: MeshLambertMaterial, spots: readonly Spot[], order: number, turn: boolean): void => {
    if (spots.length === 0) return;
    const mesh = placeAll(g, m, spots, terrain, turn);
    mesh.renderOrder = order;
    out.push(mesh);
  };
  const treeModels = sceneSet('tree');
  if (treeModels) {
    dress(mats.bark, SCENE_PROPS.tint.bark);
    dress(mats.canopy, SCENE_PROPS.tint.canopy);
    // 少數換成枯樹和斷樹幹（只有樹幹）
    const deadModels = sceneSet('deadtree');
    const dead = (p: Spot): boolean => deadModels !== null && spotHash(p, 4) < SCENE_PROPS.deadTree;
    deadModels?.forEach((t, k) => {
      const mine = trees.filter((p) => dead(p) && Math.floor(spotHash(p, 5) * deadModels.length) === k);
      for (const g of t.parts.values()) put(g, mats.bark, mine, TRUNK_RENDER_ORDER, true);
    });
    treeModels.forEach((t, k) => {
      const mine = trees.filter((p) => !dead(p) && Math.floor(spotHash(p, 2) * treeModels.length) === k);
      const trunk = t.parts.get('Trunk');
      const crown = t.parts.get('Crown');
      if (trunk) put(trunk, mats.bark, mine, TRUNK_RENDER_ORDER, true);
      if (crown) put(crown, mats.canopy, mine, CANOPY_RENDER_ORDER, true);
    });
  } else {
    put(treeShapes.trunk(), mats.bark, trees, TRUNK_RENDER_ORDER, false);
    put(treeShapes.crown(), mats.canopy, trees, CANOPY_RENDER_ORDER, false);
  }
  const bushModels = sceneSet('bush');
  if (bushModels) {
    dress(mats.bush, SCENE_PROPS.tint.bush);
    bushModels.forEach((b, k) => {
      const mine = bushes.filter((p) => Math.floor(spotHash(p, 3) * bushModels.length) === k);
      for (const g of b.parts.values()) put(g, mats.bush, mine, 0, true);
    });
  } else {
    put(treeShapes.bush(), mats.bush, bushes, 0, false);
  }
  return out;
}

const inside = (p: Spot, o: Obstacle): boolean => p.x > o.x - 0.5 && p.x < o.x + o.w + 0.5 && p.y > o.y - 0.5 && p.y < o.y + o.h + 0.5;

/** 樹林和灌木的外觀（SPEC §3.7）；規則只看地圖上的圓形，和這裡畫出的位置無關 */
export class FoliageLayer {
  readonly meshes: InstancedMesh[] = [];

  constructor(foliage: readonly Foliage[], terrain: TerrainQuery, obstacles: readonly Obstacle[]) {
    const open = (p: Spot): boolean => terrain.contains(p.x, p.y) && !obstacles.some((o) => inside(p, o));
    // 擋路的密林（SPEC §22.12）：方塊裡排滿樹和灌木
    const thickets = obstacles.filter((o) => o.kind === 'thicket');
    const trees = [...foliage.flatMap((f, i) => (f.kind === 'trees' ? scatter(f, i, AREA_PER_TREE) : [])).filter(open), ...thickets.flatMap(thicketTrees)];
    const bushes = [...foliage.flatMap((f, i) => (f.kind === 'bushes' ? scatter(f, i, AREA_PER_BUSH) : [])).filter(open), ...thickets.flatMap(thicketBushes)];
    const canopy = new MeshLambertMaterial({ color: COLORS.canopy, transparent: true, opacity: CANOPY_OPACITY, depthWrite: true });
    // 樹幹不透明，只是要排進半透明的順序，才能在樹冠之後畫
    const bark = new MeshLambertMaterial({ color: COLORS.trunk, transparent: true, opacity: 1 });
    this.meshes.push(...plant(trees, bushes, terrain, { bark, canopy, bush: new MeshLambertMaterial({ color: COLORS.bush }) }));
  }

  /** 樹冠：在迷霧裡要自己蓋一層薄霧（見 TerrainFog） */
  get veiled(): Material[] {
    // 同一種材質給好幾個模型用，只能交出去一次（迷霧會修改材質）
    return [...new Set(this.meshes.filter((m) => m.renderOrder === CANOPY_RENDER_ORDER).map((m) => m.material as Material))];
  }

  get materials(): Material[] {
    return [...new Set(this.meshes.map((m) => m.material as Material))];
  }
}
