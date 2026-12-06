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
 * 樹冠畫在貼地的兩層霧片（renderOrder 1、2）之後、最高那層（3）之前（2026-12-06 修正）：
 * 樹冠半透明、不寫深度，原本三層霧片都蓋在上面，樹冠幾乎看不見，只剩伸出霧片的黑色樹幹頂；
 * 全部畫在霧片之後又太突兀。現在只留最高那層薄霧罩著。樹冠自己也套了迷霧的變暗和褪色。
 * 最高那層霧片要比最高的樹幹（2.2 m × 1.2 倍）高，樹幹才會整根被霧罩住（見 FOG_VOLUME）。
 */
const CANOPY_RENDER_ORDER = 2.5;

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
    const canopy = new MeshLambertMaterial({ color: COLORS.canopy, transparent: true, opacity: CANOPY_OPACITY, depthWrite: false });
    this.add(new CylinderGeometry(TREE.trunkRadius, TREE.trunkRadius, TREE.trunk, 6).translate(0, TREE.trunk / 2, 0), new MeshLambertMaterial({ color: COLORS.trunk }), trees, terrain);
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

  get materials(): Material[] {
    return this.meshes.map((m) => m.material as Material);
  }
}
