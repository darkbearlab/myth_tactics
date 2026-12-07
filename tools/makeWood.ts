/**
 * 產生地城樣品「林中迷路」的地圖檔：npm run map:wood（SPEC §22.13）
 * WOOD 的空地和小路以外的地方都填滿密林（走不過去、也看不穿），北邊是湖。
 * 寫入前會檢查：障眼法的樹林還在時，所有符石、泉水、敵人和生成位置都走得到、湖岸走不到；
 * 樹林消失後湖岸走得到。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WOOD, WOOD_LAYOUT } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Foliage, Obstacle, Surface } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

const { width, height } = WOOD_LAYOUT;
const { cell, rooms, paths, lake } = WOOD;

/** 點到線段的距離 */
function toSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** 離空地或小路的邊緣多遠（在裡面是負的） */
function openness(p: Vec2): number {
  let best = Infinity;
  for (const r of rooms) best = Math.min(best, Math.hypot(p.x - r.at.x, p.y - r.at.y) - r.r);
  for (const path of paths) {
    for (let i = 1; i < path.points.length; i++) best = Math.min(best, toSegment(p, path.points[i - 1]!, path.points[i]!) - path.width / 2);
  }
  return best;
}

/** 地面：林地有一點起伏；湖附近往下凹 */
const ground = (x: number, y: number): number => {
  const roll = 1.2 + Math.sin(x * 0.19) * 0.25 + Math.cos(y * 0.13 + x * 0.05) * 0.2;
  const toLake = Math.hypot(x - lake.at.x, y - lake.at.y);
  const dip = Math.max(0, 1 - toLake / (lake.shallows + 6)) * 0.9;
  return Math.round((roll - dip) * 100) / 100;
};
const heights: number[] = [];
for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(ground(x, y));

// 密林：格子的中心離空地和小路超過半格就種滿；同一列相連的格子合成一塊
const RISE = 6;
const obstacles: Obstacle[] = [];
const cols = Math.ceil(width / cell);
const rows = Math.ceil(height / cell);
for (let j = 0; j < rows; j++) {
  let start = -1;
  for (let i = 0; i <= cols; i++) {
    const center = { x: (i + 0.5) * cell, y: (j + 0.5) * cell };
    const thick = i < cols && openness(center) > cell / 2;
    if (thick && start < 0) start = i;
    if (!thick && start >= 0) {
      const x = start * cell;
      const y = j * cell;
      const w = Math.min(i * cell, width) - x;
      const h = Math.min(cell, height - y);
      let top = 0;
      for (let px = x; px <= x + w; px += 2) for (const py of [y, y + h]) top = Math.max(top, ground(Math.min(px, width), Math.min(py, height)));
      obstacles.push({ x, y, w, h, bottom: 0, top: Math.round((top + RISE) * 10) / 10, kind: 'thicket' });
      start = -1;
    }
  }
}

// 空地邊上的樹和灌木：擋視線，讓林子更暗
const foliage: Foliage[] = [
  { x: 44, y: 47, r: 3.5, density: 0.8, kind: 'bushes' },
  { x: 58, y: 57, r: 3, density: 0.8, kind: 'bushes' },
  { x: 12, y: 52, r: 4, density: 0.6, kind: 'trees' },
  { x: 88, y: 44, r: 4, density: 0.6, kind: 'trees' },
  { x: 38, y: 80, r: 4, density: 0.6, kind: 'trees' },
  { x: 64, y: 74, r: 3.5, density: 0.7, kind: 'bushes' },
  { x: 30, y: 26, r: 3, density: 0.6, kind: 'bushes' },
  { x: 76, y: 22, r: 3, density: 0.6, kind: 'bushes' },
];

// 湖：外圈淺灘、中間深水；中間空地有一小片泥沼
const surfaces: Surface[] = [
  { kind: 'shallows', x: lake.at.x, y: lake.at.y, r: lake.shallows },
  { kind: 'deep', x: lake.at.x, y: lake.at.y, r: lake.deep },
  { kind: 'swamp', x: 47, y: 47, r: 3 },
];

const map = parseMap({ version: MAP_VERSION, id: 'wood', name: '林中迷路', width, height, heights, obstacles, foliage, surfaces, scenery: [] });

// 檢查：障眼法的樹林還在時
const terrain = new Heightfield(map);
const deepWater = (x: number, y: number): boolean => Math.hypot(x - lake.at.x, y - lake.at.y) <= lake.deep;
const grid = new NavGrid(terrain, map.obstacles, MAX_BODY_RADIUS, deepWater);
const start = WOOD_LAYOUT.start.center;
const home = grid.componentAt(start.x, start.y);
const script = WOOD_LAYOUT.script!;
const veil = { x: WOOD.veil.at.x - WOOD.veil.w / 2, y: WOOD.veil.at.y - WOOD.veil.h / 2, w: WOOD.veil.w, h: WOOD.veil.h, bottom: 0, top: 9 };
grid.setDynamic([veil]);
const shore = { x: 56, y: 110 };
const lakeSide = [shore, ...(script.spawns ?? []).filter((s) => s.team === 'player').map((s) => s.at)];
const must = [
  ...(script.objects ?? []).filter((o) => o.kind !== 'thicket').map((o) => o.pos),
  ...(script.spawns ?? []).filter((s) => s.team === 'enemy').map((s) => s.at),
  ...WOOD_LAYOUT.enemies.flatMap((e) => e.spots ?? [e.center]),
];
for (const p of must) if (home < 0 || !grid.nearestOpen(p, home, 1.5)) throw new Error(`走不到 (${p.x}, ${p.y})`);
if (grid.componentAt(shore.x, shore.y) === home) throw new Error('障眼法的樹林還在時，湖岸就走得到');
// 樹林消失後
grid.setDynamic([]);
for (const p of lakeSide) if (!grid.nearestOpen(p, home, 1.5)) throw new Error(`樹林消失後還是走不到湖岸 (${p.x}, ${p.y})`);

const rowsOut: string[] = [];
const row = map.width + 1;
for (let y = 0; y <= map.height; y++) rowsOut.push('    ' + map.heights.slice(y * row, (y + 1) * row).join(','));
const list = (items: readonly unknown[]): string => (items.length === 0 ? '[]' : `[\n${items.map((o) => `    ${JSON.stringify(o)}`).join(',\n')}\n  ]`);
const parts = [
  `  "version": ${map.version}`,
  `  "id": ${JSON.stringify(map.id)}`,
  `  "name": ${JSON.stringify(map.name)}`,
  `  "width": ${map.width}`,
  `  "height": ${map.height}`,
  `  "obstacles": ${list(map.obstacles)}`,
  `  "foliage": ${list(map.foliage)}`,
  `  "surfaces": ${list(map.surfaces)}`,
  `  "scenery": []`,
  `  "heights": [\n${rowsOut.join(',\n')}\n  ]`,
];
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/wood.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：${map.obstacles.length} 塊密林，${(script.objects ?? []).length} 個物件`);
