/**
 * 產生腳本樣品的地圖檔：npm run map:script
 * 給設計師試次要任務、互動、門和觸發器（SPEC §22），不是正式關卡。
 * 中間是木柵圍起來的農莊（南邊大門、北邊後門都是腳本的門，地圖上只留缺口），東北是教堂廢墟。
 * 寫入前會檢查：門都打開時所有地點走得到；門都關上時院子和外面不相連。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FARM, SCRIPT_SAMPLE_LAYOUT } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle, ObstacleKind, Scenery } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

const { width, height } = SCRIPT_SAMPLE_LAYOUT;

/** 地面：大致平坦，有一點起伏 */
const ground = (x: number, y: number): number => Math.round((1 + Math.sin(x * 0.21) * 0.12 + Math.cos(y * 0.17) * 0.1) * 100) / 100;
const heights: number[] = [];
for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(ground(x, y));

/** [種類, 西南角 x, 西南角 y, 東西長, 南北長, 比所在地面最高點高多少] */
type Plan = readonly [ObstacleKind, number, number, number, number, number];
const { x0, x1, y0, y1, wall: t } = FARM;
const mid = (x0 + x1) / 2;
const PLANS: readonly Plan[] = [
  // 農莊的木柵：南牆和北牆中間留門的缺口
  ['palisade', x0 - t / 2, y0 - t / 2, mid - FARM.gate / 2 - (x0 - t / 2), t, 4],
  ['palisade', mid + FARM.gate / 2, y0 - t / 2, x1 + t / 2 - (mid + FARM.gate / 2), t, 4],
  ['palisade', x0 - t / 2, y1 - t / 2, mid - FARM.back / 2 - (x0 - t / 2), t, 4],
  ['palisade', mid + FARM.back / 2, y1 - t / 2, x1 + t / 2 - (mid + FARM.back / 2), t, 4],
  ['palisade', x0 - t / 2, y0 + t / 2, t, y1 - y0 - t, 4],
  ['palisade', x1 - t / 2, y0 + t / 2, t, y1 - y0 - t, 4],
  // 院子裡的木屋
  ['timber', 42, 38, 7, 5, 6],
  // 教堂廢墟：四面殘牆，南面留門口
  ['ruin', 58, 60, 0.6, 12, 3.4],
  ['ruin', 69.4, 60, 0.6, 12, 3.2],
  ['ruin', 58, 71.4, 12, 0.6, 3.8],
  ['ruin', 58, 60, 4, 0.6, 2.8],
  ['ruin', 66, 60, 4, 0.6, 2.6],
  // 外面的房子和籬笆
  ['house', 8, 50, 7, 6, 7],
  ['timber', 62, 22, 6, 5, 6],
  ['fence', 6, 26, 14, 0.3, 1.2],
];

const obstacles: Obstacle[] = PLANS.map(([kind, x, y, w, h, rise]) => {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]] as const;
  const top = Math.max(...corners.map(([px, py]) => ground(px, py)));
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, w: Math.round(w * 100) / 100, h: Math.round(h * 100) / 100, bottom: 0, top: Math.round((top + rise) * 10) / 10, kind };
});

const SCENERY: readonly Scenery[] = [
  { kind: 'fire', x: 60.5, y: 58.5, r: 0.9 },
  { kind: 'fire', x: 12, y: 48, r: 0.7 },
];

const map = parseMap({ version: MAP_VERSION, id: 'script-sample', name: '腳本樣品', width, height, heights, obstacles, foliage: [], surfaces: [], scenery: SCENERY });

// 門都打開（地圖上只有缺口）時，所有地點都要相連
const terrain = new Heightfield(map);
const grid = new NavGrid(terrain, map.obstacles, MAX_BODY_RADIUS, () => false);
const start = SCRIPT_SAMPLE_LAYOUT.start.center;
const home = grid.componentAt(start.x, start.y);
const script = SCRIPT_SAMPLE_LAYOUT.script!;
const must = [
  ...(script.objects ?? []).filter((o) => o.kind !== 'door').map((o) => o.pos),
  ...(script.spawns ?? []).map((s) => s.at),
  ...SCRIPT_SAMPLE_LAYOUT.enemies.flatMap((e) => e.spots ?? [e.center]),
  ...SCRIPT_SAMPLE_LAYOUT.objectives.flatMap((o) => (o.type === 'escape' ? [o.zone.center] : [])),
  { x: mid, y: y0 - 2 },
  { x: mid, y: y0 + 2 },
  { x: mid, y: y1 + 2 },
];
for (const p of must) {
  // 物件本身不擋路，但可能放在牆邊；檢查旁邊 1.5 m 內有沒有走得到的位置
  if (home < 0 || !grid.nearestOpen(p, home, 1.5)) throw new Error(`走不到 (${p.x}, ${p.y})`);
}
// 門都關上時，院子和外面不相連
const doors = (script.objects ?? []).filter((o) => o.kind === 'door').map((o) => ({ x: o.pos.x - o.w / 2, y: o.pos.y - o.h / 2, w: o.w, h: o.h, bottom: 0, top: 5 }));
grid.setDynamic(doors);
if (grid.componentAt(mid, 40) === grid.componentAt(start.x, start.y)) throw new Error('門關上時院子還是走得進去');

const rows: string[] = [];
const row = map.width + 1;
for (let y = 0; y <= map.height; y++) rows.push('    ' + map.heights.slice(y * row, (y + 1) * row).join(','));
const parts = [
  `  "version": ${map.version}`,
  `  "id": ${JSON.stringify(map.id)}`,
  `  "name": ${JSON.stringify(map.name)}`,
  `  "width": ${map.width}`,
  `  "height": ${map.height}`,
  `  "obstacles": [\n${map.obstacles.map((o) => `    ${JSON.stringify(o)}`).join(',\n')}\n  ]`,
  `  "foliage": []`,
  `  "surfaces": []`,
  `  "scenery": [\n${map.scenery.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ]`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/script-sample.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：${map.obstacles.length} 個建築，${(script.objects ?? []).length} 個物件`);
