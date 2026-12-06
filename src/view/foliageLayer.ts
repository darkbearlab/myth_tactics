import {
  ConeGeometry, CylinderGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3,
} from 'three';
import type { Material } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Foliage, Obstacle } from '../sim/terrain/mapData';
import { toThree } from './coords';
import { COLORS } from './viewConfig';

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

const inside = (p: Spot, o: Obstacle): boolean => p.x > o.x - 0.5 && p.x < o.x + o.w + 0.5 && p.y > o.y - 0.5 && p.y < o.y + o.h + 0.5;

/** 樹林和灌木的外觀（SPEC §3.7）；規則只看地圖上的圓形，和這裡畫出的位置無關 */
export class FoliageLayer {
  readonly meshes: InstancedMesh[] = [];

  constructor(foliage: readonly Foliage[], terrain: TerrainQuery, obstacles: readonly Obstacle[]) {
    const open = (p: Spot): boolean => terrain.contains(p.x, p.y) && !obstacles.some((o) => inside(p, o));
    const trees = foliage.flatMap((f, i) => (f.kind === 'trees' ? scatter(f, i, AREA_PER_TREE) : [])).filter(open);
    const bushes = foliage.flatMap((f, i) => (f.kind === 'bushes' ? scatter(f, i, AREA_PER_BUSH) : [])).filter(open);
    const canopy = new MeshLambertMaterial({ color: COLORS.canopy, transparent: true, opacity: CANOPY_OPACITY, depthWrite: true });
    // 樹幹不透明，只是要排進半透明的順序，才能在樹冠之後畫
    const bark = new MeshLambertMaterial({ color: COLORS.trunk, transparent: true, opacity: 1 });
    const trunks = this.add(new CylinderGeometry(TREE.trunkRadius, TREE.trunkRadius, TREE.trunk, 6).translate(0, TREE.trunk / 2, 0), bark, trees, terrain);
    if (trunks) trunks.renderOrder = TRUNK_RENDER_ORDER;
    const crowns = this.add(new ConeGeometry(TREE.canopyRadius, TREE.canopyHeight, 7).translate(0, TREE.trunk + TREE.canopyHeight / 2 - 0.3, 0), canopy, trees, terrain);
    if (crowns) crowns.renderOrder = CANOPY_RENDER_ORDER;
    this.add(new SphereGeometry(BUSH.radius, 7, 5).scale(1, BUSH.height / (BUSH.radius * 2), 1).translate(0, BUSH.height / 2, 0), new MeshLambertMaterial({ color: COLORS.bush }), bushes, terrain);
  }

  private add(geometry: ConeGeometry | CylinderGeometry | SphereGeometry, material: MeshLambertMaterial, spots: readonly Spot[], terrain: TerrainQuery): InstancedMesh | null {
    if (spots.length === 0) return null;
    const mesh = new InstancedMesh(geometry, material, spots.length);
    const m = new Matrix4();
    const q = new Quaternion();
    spots.forEach((p, i) => {
      const at = toThree({ x: p.x, y: p.y, z: terrain.heightAt(p.x, p.y) });
      mesh.setMatrixAt(i, m.compose(at, q, new Vector3(p.size, p.size, p.size)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.meshes.push(mesh);
    return mesh;
  }

  /** 樹冠：在迷霧裡要自己蓋一層薄霧（見 TerrainFog） */
  get veiled(): Material[] {
    return this.meshes.filter((m) => m.renderOrder === CANOPY_RENDER_ORDER).map((m) => m.material as Material);
  }

  get materials(): Material[] {
    return this.meshes.map((m) => m.material as Material);
  }
}
