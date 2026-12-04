import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, Group, Mesh, MeshLambertMaterial, Points, PointsMaterial, TorusGeometry,
} from 'three';
import type { BattleView } from '../sim/battle';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { SurfaceMap } from '../sim/terrain/surface';
import type { Obstacle, Surface } from '../sim/terrain/mapData';
import { toThree } from './coords';
import { buildTerrainGeometry } from './terrainGeometry';
import { COLORS } from './viewConfig';

/** 地表的顏色會蓋過高度的顏色，只留下一點高低的明暗 */
const SURFACE_MIX = 0.85;

function surfaceColor(surface: SurfaceMap | null, x: number, y: number): number | null {
  // 橋面另外畫，這裡畫橋下的地表
  const s = surface?.lookAt(x, y, true);
  if (!s) return null;
  if (s.kind === 'deep') return COLORS.deepWater;
  if (s.look === 'river') return s.kind === 'shallows' ? COLORS.riverShallows : COLORS.river;
  return s.kind === 'shallows' ? COLORS.swampShallows : COLORS.swamp;
}

export function terrainMesh(terrain: TerrainQuery, surface: SurfaceMap | null = null): Mesh {
  const geometry = buildTerrainGeometry(terrain);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < terrain.vertexCount; i++) {
    const { z } = terrain.vertexAt(i);
    min = Math.min(min, z);
    max = Math.max(max, z);
  }
  // 依高度上色；搭配明暗，比較容易看出坡度
  const colors = new Float32Array(terrain.vertexCount * 3);
  const low = new Color(COLORS.terrainLow);
  const high = new Color(COLORS.terrainHigh);
  const c = new Color();
  const tint = new Color();
  for (let i = 0; i < terrain.vertexCount; i++) {
    const v = terrain.vertexAt(i);
    c.lerpColors(low, high, (v.z - min) / Math.max(max - min, 1e-6));
    const water = surfaceColor(surface, v.x, v.y);
    if (water !== null) c.lerp(tint.setHex(water), SURFACE_MIX);
    c.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

/** 小屋屋頂的高度（公尺）；只是外觀，碰撞仍是整個長方體 */
const ROOF_HEIGHT = 1.8;

function box(o: Obstacle, bottom: number, top: number, color: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(o.w, top - bottom, o.h), new MeshLambertMaterial({ color }));
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: (top + bottom) / 2 }, mesh.position);
  return mesh;
}

/** 橋面：每一段畫成一塊木板，比地面略高；只是外觀，規則只看地表（SPEC §3.8） */
export function bridgeMeshes(surfaces: readonly Surface[], terrain: TerrainQuery): Mesh[] {
  const out: Mesh[] = [];
  for (const s of surfaces) {
    if (s.kind !== 'bridge' || !('path' in s)) continue;
    for (let i = 1; i < s.path.length; i++) {
      const [ax, ay] = s.path[i - 1]!;
      const [bx, by] = s.path[i]!;
      const length = Math.hypot(bx - ax, by - ay);
      const z = Math.max(terrain.heightAt(ax, ay), terrain.heightAt(bx, by), terrain.heightAt((ax + bx) / 2, (ay + by) / 2)) + 0.25;
      const deck = new Mesh(new BoxGeometry(length, 0.3, s.width), new MeshLambertMaterial({ color: COLORS.bridge }));
      toThree({ x: (ax + bx) / 2, y: (ay + by) / 2, z }, deck.position);
      deck.rotation.y = Math.atan2(by - ay, bx - ax);
      out.push(deck);
    }
  }
  return out;
}

/** 障礙物的外觀依種類決定：岩石是方塊，小屋是牆加四角屋頂，矮牆是低長方塊（SPEC §3.7） */
export function obstacleMeshes(o: Obstacle): Mesh[] {
  if (o.kind === 'wall') return [box(o, o.bottom, o.top, COLORS.lowWall)];
  if (o.kind !== 'hut') return [box(o, o.bottom, o.top, COLORS.obstacle)];
  const eaves = o.top - ROOF_HEIGHT;
  // 四角錐轉 45 度，再依小屋的長寬縮放
  const roof = new Mesh(new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), new MeshLambertMaterial({ color: COLORS.hutRoof }));
  roof.scale.set(o.w * 1.15, ROOF_HEIGHT, o.h * 1.15);
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: eaves + ROOF_HEIGHT / 2 }, roof.position);
  return [box(o, o.bottom, eaves, COLORS.hutWall), roof];
}

/** 不能走的格子：紅點是障礙物或邊界，紫點是坡太陡 */
export function navPoints(view: BattleView): Group {
  const group = new Group();
  for (const [state, color] of [[1, COLORS.navBlocked], [2, COLORS.navSteep]] as const) {
    const data: number[] = [];
    for (let i = 0; i < view.nav.cols * view.nav.rows; i++) {
      if (view.nav.stateAt(i) !== state) continue;
      const c = view.nav.center(i);
      data.push(...toThree({ x: c.x, y: c.y, z: view.terrain.heightAt(c.x, c.y) + 0.12 }).toArray());
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(data), 3));
    group.add(new Points(geometry, new PointsMaterial({ color, size: 0.28 })));
  }
  return group;
}

/** 平放的圓環；segments 是 4 時會變成方框 */
export function ring(radius: number, tube: number, segments = 28): BufferGeometry {
  return new TorusGeometry(radius, tube, 5, segments).rotateX(-Math.PI / 2);
}

/** 平放的箭頭，指向 +x */
export function arrow(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0.85, 0, 0, 0.45, 0, -0.2, 0.45, 0, 0.2]), 3));
  return g;
}

/** 平放的叉號 */
export function cross(): BufferGeometry {
  const bars = [Math.PI / 4, -Math.PI / 4].map((a) => new BoxGeometry(1, 0.06, 0.16).rotateY(a).toNonIndexed());
  const parts = bars.map((b) => b.getAttribute('position').array as Float32Array);
  const merged = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    merged.set(p, at);
    at += p.length;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(merged, 3));
  return g;
}
