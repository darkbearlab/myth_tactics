/**
 * 產生第一關「舊王都」的地圖：npm run map:capital（SPEC §21）
 * 格局參考 12 世紀英格蘭王都（例如溫徹斯特）：
 * - 南門進來是主街（x 44～52），兩旁是臨街的窄長屋地，房子都貼著城牆和彼此，不留細縫；
 * - 西邊一道內牆隔出城堡區，主塔在裡面燒；內牆和屋後之間是一條長巷（x 27～30）；
 * - 主街中段被燃燒的路障堵住：西線走窄巷繞屋後長巷，東線穿過燒毀的院子再走小巷；
 * - 兩線在十字路口（y 80～83）接回主街，再往北一段街、經過一條死巷，才到市集廣場；廣場北邊是北街和北門。
 * 位置都是手動擺的【暫定】；寫入前會檢查通道寬度（SPEC §3.10）、路都走得通、路障真的擋住主街、圍起來的區域進不去。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CAPITAL_LAYOUT, CAPITAL_ROUTES } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle, ObstacleKind, Scenery } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';
import { checkPassages } from '../src/sim/terrain/passages';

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
  ['cityWall', 58, 10, 42, 2.5, H.wall],
  ['tower', 38, 8.5, 6, 6, H.tower],
  ['tower', 52, 8.5, 6, 6, H.tower],
  // 東牆
  ['cityWall', 96, 12.5, 4, 147.5, H.wall],
  // 北牆和北門
  ['cityWall', 0, 160, 38, 2.5, H.wall],
  ['cityWall', 58, 160, 42, 2.5, H.wall],
  ['tower', 38, 158.5, 6, 6, H.tower],
  ['tower', 52, 158.5, 6, 6, H.tower],
  // 城堡區的內牆和塔；主塔在裡面
  ['cityWall', 24, 12.5, 3, 147.5, H.wall],
  ['tower', 21, 70, 6, 6, H.tower],
  ['tower', 21, 120, 6, 6, H.tower],
  ['keep', 5, 60, 14, 14, 16],
  ['tower', 3, 100, 6, 6, H.tower],

  // ── 主街西側 ──
  // 南段（到窄巷 y 30）
  ['house', 27, 12.5, 8, 8.5, H.house],
  ['timber', 35, 12.5, 9, 8.5, H.timber],
  ['timber', 27, 21, 8, 9, H.timber],
  ['house', 35, 21, 9, 9, H.house],
  // 窄巷 y 30～33 往西接到屋後的長巷 x 27～30；長巷和主街之間的房子
  ['timber', 30, 33, 7, 9, H.timber],
  ['house', 37, 33, 7, 9, H.house],
  ['house', 30, 42, 14, 8, H.house],
  ['timber', 30, 50, 7, 10, H.timber],
  ['house', 37, 50, 7, 10, H.house],
  ['house', 30, 60, 14, 10, H.house],
  ['house', 30, 70, 7, 10, H.house],
  ['timber', 37, 70, 7, 10, H.timber],
  // 十字路口（y 80～83）以北；y 98～101 有一條往西的死巷（x 33～44）
  ['house', 27, 83, 8, 15, H.house],
  ['timber', 35, 83, 9, 15, H.timber],
  ['timber', 27, 98, 6, 3, H.timber],
  ['timber', 27, 101, 8, 17, H.timber],
  ['house', 35, 101, 9, 17, H.house],

  // ── 主街東側 ──
  // 南段（到往院子的小巷 y 36）
  ['house', 52, 12.5, 10, 11.5, H.house],
  ['timber', 62, 12.5, 16, 11.5, H.timber],
  ['house', 78, 12.5, 18, 11.5, H.house],
  ['timber', 52, 24, 10, 12, H.timber],
  ['house', 62, 24, 16, 12, H.house],
  ['timber', 78, 24, 18, 12, H.timber],
  // 小巷 y 36～39 往東進院子；院子在 x 62～84、y 36～62
  ['house', 52, 39, 10, 11, H.house],
  ['timber', 52, 50, 10, 10, H.timber],
  ['house', 52, 60, 10, 10, H.house],
  ['timber', 52, 70, 10, 10, H.timber],
  ['house', 84, 36, 12, 13, H.house],
  ['timber', 84, 49, 12, 13, H.timber],
  // 院子裡燒毀的房子，伏兵躲在後面
  ['ruin', 72, 44, 8, 0.6, H.ruin],
  ['ruin', 72, 44, 0.6, 7, 2.6],
  ['ruin', 79.4, 44, 0.6, 5, 2.4],
  // 院子北牆，中間留出口 x 70～73，接往北的小巷
  ['ruin', 62, 61.4, 8, 0.6, 2.8],
  ['ruin', 73, 61.4, 11, 0.6, 3.2],
  ['house', 62, 62, 8, 18, H.house],
  ['timber', 73, 62, 11, 21, H.timber],
  ['house', 84, 62, 12, 21, H.house],
  // 十字路口以北到廣場
  ['house', 52, 83, 10, 15, H.house],
  ['timber', 62, 83, 14, 15, H.timber],
  ['house', 76, 83, 20, 15, H.house],
  ['timber', 52, 98, 10, 20, H.timber],
  ['house', 62, 98, 14, 20, H.house],
  ['timber', 76, 98, 20, 20, H.timber],

  // ── 燃燒的路障：整個堵住主街 ──
  ['barricade', 44, 50, 8, 2, H.barricade],

  // ── 市集廣場（y 118～142）──
  // 東邊的教堂：一棟高大的石造建築
  ['house', 66, 118, 14, 18, 11],
  ['house', 80, 118, 16, 24, H.house],
  // 廣場上燒過的攤子和推車
  ['barricade', 36, 128, 6, 1.6, 1.8],
  ['ruin', 40, 134, 0.6, 4, 1.6],

  // ── 北邊的街（y 142～160）──
  ['house', 27, 142, 9, 9, H.house],
  ['timber', 36, 142, 8, 9, H.timber],
  ['timber', 27, 151, 9, 9, H.timber],
  ['house', 36, 151, 8, 9, H.house],
  ['house', 52, 142, 11, 9, H.house],
  ['timber', 63, 142, 11, 9, H.timber],
  ['house', 74, 142, 22, 9, H.house],
  ['timber', 52, 151, 11, 9, H.timber],
  ['house', 63, 151, 11, 9, H.house],
  ['timber', 74, 151, 22, 9, H.timber],
  // 街上半邊的路障，只留東側一條 3.5 m 的縫
  ['barricade', 44, 150, 4.5, 1.6, H.barricade],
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
  arch(44, 158.5),
  // 路障上的火
  fire(46, 51, 1.4),
  fire(50, 51, 1.4),
  fire(46.2, 150.8, 1),
  fire(39, 128.8, 1.2),
  // 院子裡還在燒
  fire(80.5, 56, 1.2),
  // 城堡在燒：從城裡隔著內牆就看得到火和煙
  fire(12, 56, 2),
  fire(16, 80, 1.6),
  fire(10, 130, 1.6),
];

const map = parseMap({ version: MAP_VERSION, id: 'capital', name: '舊王都', width, height, heights, obstacles, foliage: [], surfaces: [], scenery: SCENERY });

// ── 檢查 ──
const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, () => false);
const start = CAPITAL_LAYOUT.start.center;
const home = grid.componentAt(start.x, start.y);
const reach = (p: Vec2): boolean => home >= 0 && grid.componentAt(p.x, p.y) === home;
const must: readonly Vec2[] = [
  { x: 48, y: 40 },
  // 西線：窄巷、屋後的長巷、十字路口
  { x: 36, y: 31.5 },
  { x: 28.5, y: 56 },
  { x: 36, y: 81.5 },
  // 東線：小巷、院子、院子出口、往北的小巷
  { x: 57, y: 37.5 },
  { x: 68, y: 45 },
  { x: 71.5, y: 70 },
  { x: 48, y: 100 },
  { x: 48, y: 130 },
  { x: 48, y: 170 },
  ...CAPITAL_LAYOUT.enemies.flatMap((e) => e.spots ?? [e.center]),
];
const problems = must.filter((p) => !reach(p)).map((p) => `走不到 (${p.x}, ${p.y})`);
// 圍起來的地方不能進去：城堡區
for (const p of [{ x: 12, y: 40 }, { x: 12, y: 140 }]) if (reach(p)) problems.push(`不該走得到 (${p.x}, ${p.y})`);
// 路障真的擋住主街：堵住兩條繞路的入口後，路障南北就不相通
const blocked = new NavGrid(
  new Heightfield(map),
  [...map.obstacles, { x: 40, y: 30, w: 2, h: 3, bottom: 0, top: 9, kind: 'rock' }, { x: 55, y: 36, w: 2, h: 3, bottom: 0, top: 9, kind: 'rock' }],
  MAX_BODY_RADIUS,
  () => false,
);
if (blocked.componentAt(48, 40) === blocked.componentAt(48, 60)) problems.push('路障沒有擋住主街');
// 通道寬度（SPEC §3.10）
for (const p of checkPassages(map.obstacles, width, height, CAPITAL_ROUTES)) {
  const at = `(${p.at.x.toFixed(1)}, ${p.at.y.toFixed(1)})`;
  if (p.code === 'sliver') problems.push(`${at} 有 ${p.width.toFixed(2)} m 的細縫`);
  else if (p.code === 'narrow') problems.push(`${p.route}在 ${at} 只有 ${p.width.toFixed(2)} m，至少要 ${p.need} m`);
  else problems.push(`${p.route}在 ${at} 穿過障礙物`);
}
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
