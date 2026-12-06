/**
 * 產生城鎮建築的樣品地圖：npm run map:town
 * 給設計師看新的建築造型和場景火光（SPEC §3.9），不是正式關卡：
 * 南邊是城牆和城門（兩座門塔夾著拱門），進城後是街道兩旁的石屋、木屋和一棟燒毀的房子，北邊坡上是城堡主塔。
 * 位置都是手動擺的【暫定】；寫入前會檢查起點、街道和主塔前面都走得到。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TOWN_SAMPLE_LAYOUT } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle, ObstacleKind, Scenery } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

const { width, height } = TOWN_SAMPLE_LAYOUT;

/** 地面：城外平地，城內往北慢慢升高，主塔在坡上 */
const ground = (x: number, y: number): number => Math.round((1 + Math.max(0, y - 36) * 0.06 + Math.sin(x * 0.3) * 0.05) * 100) / 100;
const heights: number[] = [];
for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(ground(x, y));

/** [種類, 西南角 x, 西南角 y, 東西長, 南北長, 比所在地面最高點高多少] */
type Plan = readonly [ObstacleKind, number, number, number, number, number];
const PLANS: readonly Plan[] = [
  // 城牆和門塔：城門通道寬 6 m
  ['cityWall', 0, 11.5, 23, 2.5, 7],
  ['cityWall', 41, 11.5, 29, 2.5, 7],
  ['tower', 23, 10, 6, 6, 10],
  ['tower', 35, 10, 6, 6, 10],
  // 街道西側
  ['house', 18, 22, 8, 6, 7.5],
  ['timber', 19, 31, 7, 5, 6.5],
  ['timber', 9, 22, 6, 7, 6],
  ['house', 8, 33, 7, 9, 8],
  // 街道東側
  ['house', 38, 22, 9, 6, 7.5],
  ['timber', 50, 22, 6, 6, 6],
  // 燒毀的房子：四面殘牆，南面留門口
  ['ruin', 40, 32, 2.4, 0.6, 3],
  ['ruin', 45.6, 32, 2.4, 0.6, 2.6],
  ['ruin', 40, 37.4, 8, 0.6, 3.2],
  ['ruin', 40, 32, 0.6, 6, 2.8],
  ['ruin', 47.4, 32, 0.6, 6, 3],
  // 單獨一段殘牆
  ['ruin', 52, 40, 6, 0.6, 2.4],
  // 燃燒的路障
  ['barricade', 20, 44, 5, 1.6, 2.2],
  // 木柵和籬笆（2026-12-06 加入）：木柵擋視線，籬笆矮到看得過去
  ['palisade', 56, 46, 10, 1.2, 4],
  ['fence', 6, 46, 10, 0.3, 1.2],
  // 北邊坡上的城堡主塔
  ['keep', 26, 52, 12, 12, 16],
];

const obstacles: Obstacle[] = PLANS.map(([kind, x, y, w, h, rise]) => {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]] as const;
  const top = Math.max(...corners.map(([px, py]) => ground(px, py)));
  return { x, y, w, h, bottom: 0, top: Math.round((top + rise) * 10) / 10, kind };
});

const SCENERY: readonly Scenery[] = [
  // 城門通道上方的拱門：底 4.5 m，和門塔一樣高
  { kind: 'arch', x: 29, y: 10, w: 6, h: 6, bottom: ground(32, 13) + 4.5, top: ground(32, 13) + 7 },
  // 燒毀的房子裡、木屋旁邊和街角還在燒
  { kind: 'fire', x: 44, y: 35, r: 1.6 },
  { kind: 'fire', x: 17, y: 35, r: 1.1 },
  { kind: 'fire', x: 28, y: 42, r: 0.7 },
  { kind: 'fire', x: 55, y: 42.5, r: 0.9 },
  { kind: 'fire', x: 22.5, y: 44.8, r: 1.1 },
];

/** 燒毀房子裡的瓦礫堆：規則和沼澤一樣（SPEC §3.8） */
const SURFACES = [{ kind: 'swamp', x: 44, y: 35, r: 2.2, look: 'rubble' }] as const;

const map = parseMap({ version: MAP_VERSION, id: 'town-sample', name: '城鎮樣品', width, height, heights, obstacles, foliage: [], surfaces: SURFACES, scenery: SCENERY });

// 起點、城門、街道和主塔前面要連在一起
const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, () => false);
const start = TOWN_SAMPLE_LAYOUT.start.center;
const home = grid.componentAt(start.x, start.y);
for (const p of [{ x: 32, y: 13 }, { x: 32, y: 30 }, { x: 44, y: 35 }, { x: 32, y: 47 }]) {
  if (home < 0 || grid.componentAt(p.x, p.y) !== home) throw new Error(`走不到 (${p.x}, ${p.y})`);
}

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
  `  "surfaces": [\n${map.surfaces.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]`,
  `  "scenery": [\n${map.scenery.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ]`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/town-sample.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：${map.obstacles.length} 個建築，${map.scenery.length} 個佈景`);
