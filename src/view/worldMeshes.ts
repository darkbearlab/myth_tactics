import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial, Points, PointsMaterial, TorusGeometry,
} from 'three';
import type { BattleView } from '../sim/battle';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import { toThree } from './coords';
import { buildTerrainGeometry } from './terrainGeometry';
import { COLORS } from './viewConfig';

export function terrainMesh(terrain: TerrainQuery): Mesh {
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
  for (let i = 0; i < terrain.vertexCount; i++) {
    c.lerpColors(low, high, (terrain.vertexAt(i).z - min) / Math.max(max - min, 1e-6)).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

export function obstacleMesh(o: Obstacle): Mesh {
  const mesh = new Mesh(new BoxGeometry(o.w, o.top - o.bottom, o.h), new MeshLambertMaterial({ color: COLORS.obstacle }));
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: (o.top + o.bottom) / 2 }, mesh.position);
  return mesh;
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
