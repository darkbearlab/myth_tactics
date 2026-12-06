/**
 * 產生第一關「舊王都」的地圖：npm run map:capital（SPEC §21）
 * 格局參考 12 世紀英格蘭王都（例如溫徹斯特）：
 * - 南門進來是主街（x 44～52），兩旁是臨街的窄長屋地；
 * - 西邊一道內牆隔出城堡區，主塔在裡面燒；內牆和屋後之間是一條窄巷；
 * - 主街中段被燃燒的路障堵住：西線走窄巷繞過去，東線穿過燒毀的院子；
 * - 兩線在路障北邊接回主街，再往北是市集廣場、北邊的街和北門，出北門就結束。
 * 位置都是手動擺的【暫定】；寫入前會檢查兩條路都走得通、路障真的擋住主街、圍起來的區域進不去。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CAPITAL_LAYOUT } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle, ObstacleKind, Scenery } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

const { width, height } = CAPITAL_LAYOUT;

/** 地面：大致平坦，往北和往城堡微微升高 */
const ground = (x: number, y: number): number =>
  Math.round((1 + y * 0.008 + Math.max(0, 22 - x) * 0.02 + Math.sin(x * 0.4 + y * 0.3) * 0.04) * 100) / 100;
const heights: number[] = [];
for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(ground(x, y));

/** [種類, 西南角 x, 西南角 y, 東西長, 南北長, 比所在地面最高點高多少] */
type Plan = readonly [ObstacleKind, number, number, number, number, number];
const H = { house: 7.5, timber: 6.5, wall: 7, tower: 10, ruin: 3, barricade: 2.2 } as const;

const PLANS: readonly Plan[] = [
  // ── 城牆 ──
  // 南牆和南門（通道 x 44～52）
  ['cityWall', 0, 10, 38, 2.5, H.wall],
  ['cityWall', 58, 10, 18, 2.5, H.wall],
  ['tower', 38, 8.5, 6, 6, H.tower],
  ['tower', 52, 8.5, 6, 6, H.tower],
  // 東牆
  ['cityWall', 72, 12.5, 4, 95.5, H.wall],
  // 北牆和北門
  ['cityWall', 0, 108, 38, 2.5, H.wall],
  ['cityWall', 58, 108, 18, 2.5, H.wall],
  ['tower', 38, 106.5, 6, 6, H.tower],
  ['tower', 52, 106.5, 6, 6, H.tower],
  // 城堡區的內牆，和角上的塔；主塔在裡面
  ['cityWall', 24, 12.5, 3, 95.5, H.wall],
  ['tower', 21, 60, 6, 6, H.tower],
  ['keep', 5, 48, 14, 14, 16],
  ['tower', 3, 82, 6, 6, H.tower],

  // ── 主街西側 ──
  // 南段（到窄巷 y 25）
  ['timber', 27, 14.5, 8, 10.5, H.timber],
  ['house', 35, 14.5, 9, 10.5, H.house],
  // 窄巷 y 25～28 往西接到屋後的窄巷 x 27～30
  ['timber', 30, 28, 5, 9, H.timber],
  ['house', 35, 28, 9, 9, H.house],
  ['timber', 30, 37, 6, 9, H.timber],
  ['house', 36, 37, 8, 9, H.house],
  ['house', 30, 46, 7, 9, H.house],
  ['timber', 37, 46, 7, 9, H.timber],
  // 西線回到主街的巷子 y 55～58；北邊再一排房子
  ['house', 27, 58, 8, 7, H.house],
  ['timber', 35, 58, 9, 7, H.timber],

  // ── 主街東側 ──
  ['house', 52, 14.5, 8, 8, H.house],
  ['timber', 52, 22.5, 8, 7.5, H.timber],
  ['house', 60, 14.5, 12, 15.5, H.house],
  // 往院子的小巷 y 30～33；院子在 x 60～72、y 30～55
  ['house', 52, 33, 8, 11, H.house],
  ['timber', 52, 44, 8, 11, H.timber],
  // 院子裡燒毀的房子，伏兵躲在後面
  ['ruin', 63.5, 38, 6.5, 0.6, H.ruin],
  ['ruin', 63.5, 38, 0.6, 6, 2.6],
  ['ruin', 69.4, 38, 0.6, 4, 2.4],
  // 院子北牆，中間留出口 x 64～67
  ['ruin', 60, 54.4, 4, 0.6, 2.8],
  ['ruin', 67, 54.4, 5, 0.6, 3.2],
  // 東線回到主街的巷子 y 55～58；北邊再一排房子
  ['house', 52, 58, 10, 7, H.house],
  ['timber', 62, 58, 10, 7, H.timber],

  // ── 燃燒的路障：整個堵住主街 ──
  ['barricade', 44, 42, 8, 2, H.barricade],

  // ── 市集廣場（y 65～85）──
  // 東邊的教堂：一棟高大的石造建築
  ['house', 58, 68, 13, 14, 11],
  // 廣場上燒過的攤子和推車
  ['barricade', 31, 76, 6, 1.6, 1.8],
  ['ruin', 34, 69, 4, 0.6, 1.6],

  // ── 北邊的街（y 85～108）──
  ['house', 27, 85, 9, 10, H.house],
  ['timber', 36, 85, 8, 10, H.timber],
  ['house', 27, 95, 9, 11.5, H.house],
  ['timber', 36, 95, 8, 11.5, H.timber],
  ['house', 52, 85, 10, 10, H.house],
  ['timber', 62, 85, 10, 10, H.timber],
  ['house', 52, 95, 10, 11.5, H.house],
  ['house', 62, 95, 10, 11.5, H.house],
  // 街上半邊的路障，只留東側一條縫
  ['barricade', 44, 96, 4.5, 1.6, H.barricade],
];

const obstacles: Obstacle[] = PLANS.map(([kind, x, y, w, h, rise]) => {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]] as const;
  const top = Math.max(...corners.map(([px, py]) => ground(px, py)));
  return { x, y, w, h, bottom: 0, top: Math.round((top + rise) * 10) / 10, kind };
});

const arch = (x: number, y: number): Scenery => ({ kind: 'arch', x, y, w: 8, h: 6, bottom: ground(x + 4, y + 3) + 4.5, top: ground(x + 4, y + 3) + H.wall });
const fire = (x: number, y: number, r: number): Scenery => ({ kind: 'fire', x, y, r });
const SCENERY: readonly Scenery[] = [
  arch(44, 8.5),
  arch(44, 106.5),
  // 路障上的火
  fire(46, 43, 1.4),
  fire(50, 43, 1.4),
  fire(46.2, 96.8, 1),
  fire(34, 76.8, 1.2),
  // 院子裡還在燒
  fire(66.5, 47, 1.2),
  // 城堡在燒：從城裡隔著內牆就看得到火和煙
  fire(12, 44, 2),
  fire(16, 66, 1.6),
];

const map = parseMap({ version: MAP_VERSION, id: 'capital', name: '舊王都', width, height, heights, obstacles, foliage: [], surfaces: [], scenery: SCENERY });

// ── 檢查 ──
const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, () => false);
const start = CAPITAL_LAYOUT.start.center;
const home = grid.componentAt(start.x, start.y);
const reach = (p: Vec2): boolean => home >= 0 && grid.componentAt(p.x, p.y) === home;
const must: readonly Vec2[] = [
  { x: 48, y: 30 },
  // 西線：窄巷、屋後的巷子、回主街的巷子
  { x: 36, y: 26.5 },
  { x: 28.5, y: 40 },
  { x: 36, y: 56.5 },
  // 東線：小巷、院子、院子出口
  { x: 56, y: 31.5 },
  { x: 66, y: 34 },
  { x: 65.5, y: 56.5 },
  { x: 48, y: 75 },
  { x: 48, y: 117 },
  ...CAPITAL_LAYOUT.enemies.flatMap((e) => e.spots ?? [e.center]),
];
const problems = must.filter((p) => !reach(p)).map((p) => `走不到 (${p.x}, ${p.y})`);
// 圍起來的地方不能進去：城堡區、城外的東西兩側
for (const p of [{ x: 12, y: 30 }, { x: 12, y: 95 }]) if (reach(p)) problems.push(`不該走得到 (${p.x}, ${p.y})`);
// 路障真的擋住主街：拿掉兩條繞路的入口後，路障南北就不相通
const blocked = new NavGrid(
  new Heightfield(map),
  [...map.obstacles, { x: 30, y: 25, w: 2, h: 3, bottom: 0, top: 9, kind: 'rock' }, { x: 55, y: 30, w: 2, h: 3, bottom: 0, top: 9, kind: 'rock' }],
  MAX_BODY_RADIUS,
  () => false,
);
if (blocked.componentAt(48, 30) === blocked.componentAt(48, 50)) problems.push('路障沒有擋住主街');
if (problems.length > 0) throw new Error(problems.join('；'));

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
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/capital.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：${map.obstacles.length} 個建築，${map.scenery.length} 個佈景`);
