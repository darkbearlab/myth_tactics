import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, Group, Mesh, MeshLambertMaterial, Points, PointsMaterial, TorusGeometry,
} from 'three';
import { applySurface, SURFACE_KIND } from './surfaces';
import { sceneAtlas, sceneSet } from './sceneModels';
import type { SceneModel } from './sceneModels';
import type { SurfaceKind } from './surfaces';
import type { BattleView } from '../sim/battle';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import { BRIDGE_DECK } from '../sim/data/surface';
import type { DeckPiece } from '../sim/terrain/bridges';
import { BUILDING_KINDS } from './buildings';
import { toThree } from './coords';
import { buildTerrainGeometry } from './terrainGeometry';
import { COLORS, SCENE_PROPS } from './viewConfig';

/** 地形：依高度上色；地表、地面深淺和環境遮蔽由 GroundLook 在顯示卡上疊加 */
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
    const v = terrain.vertexAt(i);
    c.lerpColors(low, high, (v.z - min) / Math.max(max - min, 1e-6));
    c.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

/** 小屋屋頂的高度（公尺）；只是外觀，碰撞仍是整個長方體 */
const ROOF_HEIGHT = 1.8;

function box(o: Obstacle, bottom: number, top: number, color: number, kind: SurfaceKind): Mesh {
  const mesh = new Mesh(new BoxGeometry(o.w, top - bottom, o.h), applySurface(new MeshLambertMaterial({ color }), kind));
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: (top + bottom) / 2 }, mesh.position);
  return mesh;
}

/**
 * 岩石的模型（SPEC §10.5）：照位置選一個，轉 0／90／180／270 度，縮放到地圖上的長方體；
 * 底部埋進土裡一點，蓋住斜坡上的縫。模型還沒載好時是 null。
 */
function rockModel(o: Obstacle): Mesh | null {
  const rocks = sceneSet('rock');
  const atlas = sceneAtlas();
  if (!rocks || !atlas) return null;
  const k = Math.abs(Math.floor(Math.sin(o.x * 12.9898 + o.y * 78.233) * 43758.5453));
  const model = rocks[k % rocks.length]!;
  const quarter = (k >> 3) % 4;
  const sideways = quarter % 2 === 1;
  const group = mergeParts(model);
  const sink = 0.25;
  const H = o.top - o.bottom + sink;
  const mesh = new Mesh(group, new MeshLambertMaterial({ map: atlas, color: SCENE_PROPS.tint.rock }));
  mesh.rotation.y = (quarter * Math.PI) / 2;
  mesh.scale.set((sideways ? o.h : o.w) / model.size[0], H / model.size[1], (sideways ? o.w : o.h) / model.size[2]);
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: o.bottom - sink }, mesh.position);
  return mesh;
}

const mergeParts = (model: SceneModel): BufferGeometry => [...model.parts.values()][0]!;

/** 橋面：每一塊畫成一片木板，上緣就是規則用的橋面（SPEC §3.8），兩端斜下來接回地面 */
export function bridgeMeshes(pieces: readonly DeckPiece[]): Mesh[] {
  // 每塊各用一個材質：迷霧和挖洞會修改材質，共用時會被改好幾次
  return pieces.map((p) => {
    const [ax, ay] = p.a;
    const [bx, by] = p.b;
    const run = Math.hypot(bx - ax, by - ay);
    const pitch = Math.atan2(p.zb - p.za, run);
    const deck = new Mesh(new BoxGeometry(Math.hypot(run, p.zb - p.za), BRIDGE_DECK.thickness, p.width), applySurface(new MeshLambertMaterial({ color: COLORS.bridge }), SURFACE_KIND.wood));
    // 木板中心在上緣中點往下半個厚度（沿著木板的法線）
    const half = BRIDGE_DECK.thickness / 2;
    const nx = -Math.sin(pitch) * ((bx - ax) / run);
    const ny = -Math.sin(pitch) * ((by - ay) / run);
    toThree({ x: (ax + bx) / 2 - nx * half, y: (ay + by) / 2 - ny * half, z: (p.za + p.zb) / 2 - Math.cos(pitch) * half }, deck.position);
    deck.rotation.set(0, Math.atan2(by - ay, bx - ax), pitch, 'YZX');
    return deck;
  });
}

/** 障礙物的外觀依種類決定：岩石是方塊，小屋是牆加四角屋頂，矮牆是低長方塊（SPEC §3.7） */
/** 城鎮建築（SPEC §3.9）不在這裡畫，由 buildingMesh 一次合成 */
export function obstacleMeshes(o: Obstacle): Mesh[] {
  // 建築另外畫；密林由植被層畫成一排排的樹
  if (BUILDING_KINDS.has(o.kind ?? 'rock') || o.kind === 'thicket') return [];
  if (o.kind === 'wall') return [box(o, o.bottom, o.top, COLORS.lowWall, SURFACE_KIND.masonry)];
  if (o.kind !== 'hut') return [rockModel(o) ?? box(o, o.bottom, o.top, COLORS.obstacle, SURFACE_KIND.rock)];
  const eaves = o.top - ROOF_HEIGHT;
  // 四角錐轉 45 度，再依小屋的長寬縮放
  const roof = new Mesh(new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4), applySurface(new MeshLambertMaterial({ color: COLORS.hutRoof }), SURFACE_KIND.thatch));
  roof.scale.set(o.w * 1.15, ROOF_HEIGHT, o.h * 1.15);
  toThree({ x: o.x + o.w / 2, y: o.y + o.h / 2, z: eaves + ROOF_HEIGHT / 2 }, roof.position);
  return [box(o, o.bottom, eaves, COLORS.hutWall, SURFACE_KIND.wood), roof];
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
