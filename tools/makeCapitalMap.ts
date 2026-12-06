/**
 * 產生第一關「舊王都」的地圖：npm run map:capital（SPEC §21）
 * 2026-12-06 依設計師要求改成鬆散的小市鎮（參考 12 世紀英格蘭的小市鎮）：
 * - 外圍是土堤加木柵，南北各一座小石造門樓；城堡縮成西北角的土丘城堡（motte），只當背景和地標，進不去；
 * - 主街兩旁一棟棟小房子，房子之間留 5 m 的空隙；每棟房子後面是後院，北側用籬笆隔開（矮，看得過去）；
 * - 西邊是開闊的菜園和空地，東邊是一座燒毀的客棧；廢墟只剩有缺口的殘牆，可以進出，裡面是瓦礫（規則和沼澤一樣）；
 * - 主街被燃燒的路障堵住，可以從房子之間繞過去；不再用單一通道決定路線。
 * 位置都是手動擺的【暫定】；寫入前會檢查通道寬度（SPEC §3.10）、路都走得通、城堡進不去。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CAPITAL_LAYOUT, CAPITAL_ROUTES } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle, ObstacleKind, Scenery, Surface } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';
import { checkPassages } from '../src/sim/terrain/passages';

const { width, height } = CAPITAL_LAYOUT;

/** 土丘城堡的土丘：中心、半徑和高度 */
const MOTTE = { x: 13, y: 134, r: 11, rise: 4.5 };
/** 地面：大致平坦，往北微微升高；西北角堆起土丘 */
const ground = (x: number, y: number): number => {
  const d = Math.hypot(x - MOTTE.x, y - MOTTE.y) / MOTTE.r;
  const mound = d < 1 ? MOTTE.rise * (1 - d * d * (3 - 2 * d)) : 0;
  return Math.round((1 + y * 0.006 + Math.sin(x * 0.4 + y * 0.3) * 0.04 + mound) * 100) / 100;
};
const heights: number[] = [];
for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(ground(x, y));

/** [種類, 西南角 x, 西南角 y, 東西長, 南北長, 比所在地面最高點高多少] */
type Plan = readonly [ObstacleKind, number, number, number, number, number];
/** 房子都是一層半的小屋：石屋 6 m、木屋 5.2 m（含屋頂） */
const H = { house: 6, timber: 5.2, tower: 8, palisade: 4, fence: 1.2, ruin: 2.6, barricade: 2.2 } as const;

/** 臨街的一塊屋地：房子在街邊，後院在後面，北側一道籬笆 */
const plot = (kind: ObstacleKind, x: number, y: number, depth: number, length: number, yardTo: number): Plan[] => {
  const west = x < 48;
  const house: Plan = [kind, x, y, depth, length, kind === 'house' ? H.house : H.timber];
  const fx = west ? yardTo : x + depth;
  const fw = west ? x - yardTo : yardTo - x - depth;
  return [house, ['fence', fx, y + length - 0.3, fw, 0.3, H.fence]];
};

const PLANS: readonly Plan[] = [
  // ── 外圍：土堤加木柵；南北門樓（通道 x 44～52）──
  ['palisade', 0, 8, 39, 1.5, H.palisade],
  ['palisade', 57, 8, 43, 1.5, H.palisade],
  ['tower', 39, 6.5, 5, 5, H.tower],
  ['tower', 52, 6.5, 5, 5, H.tower],
  ['palisade', 0, 9.5, 1.5, 140.5, H.palisade],
  ['palisade', 98.5, 9.5, 1.5, 140.5, H.palisade],
  ['palisade', 0, 150, 39, 1.5, H.palisade],
  ['palisade', 57, 150, 43, 1.5, H.palisade],
  ['tower', 39, 148.5, 5, 5, H.tower],
  ['tower', 52, 148.5, 5, 5, H.tower],
  // ── 西北角的土丘城堡：自己的木柵圍起來，進不去 ──
  ['palisade', 1.5, 118, 24.5, 1.5, H.palisade],
  ['palisade', 26, 118, 1.5, 32, H.palisade],
  ['keep', 7, 129, 10, 10, 10],

  // ── 主街西側的屋地（房子 x 37～44，後院到 x 26）；房子之間留 5 m ──
  ...plot('timber', 37, 14.5, 7, 8, 26),
  ...plot('house', 37, 27.5, 7, 7, 26),
  ...plot('timber', 37, 39.5, 7, 8, 26),
  ...plot('house', 37, 52.5, 7, 8, 26),
  ...plot('timber', 37, 65.5, 7, 8, 26),
  ...plot('house', 37, 78.5, 7, 8, 26),
  ...plot('timber', 37, 91.5, 7, 8.5, 26),
  // ── 主街東側的屋地（房子 x 52～59，後院到 x 68）──
  ...plot('house', 52, 14.5, 7, 8, 68),
  ...plot('timber', 52, 27.5, 7, 7, 68),
  ...plot('house', 52, 39.5, 7, 8, 68),
  ...plot('timber', 52, 52.5, 7, 8, 68),
  ...plot('house', 52, 65.5, 7, 8, 68),
  ...plot('timber', 52, 78.5, 7, 8, 68),
  ...plot('house', 52, 91.5, 7, 8.5, 68),

  // ── 燃燒的路障：堵住主街，兩邊貼著房子；可以從房子之間繞過去 ──
  ['barricade', 44, 54, 8, 2, H.barricade],

  // ── 西邊的菜園和空地 ──
  // 燒毀的穀倉：南面和東面有缺口
  ['ruin', 6, 28, 4, 0.6, H.ruin],
  ['ruin', 13, 28, 5, 0.6, 2.4],
  ['ruin', 6, 37.4, 12, 0.6, 2.8],
  ['ruin', 6, 28, 0.6, 10, H.ruin],
  ['ruin', 17.4, 28, 0.6, 4, 2.2],
  ['ruin', 17.4, 35, 0.6, 3, 2.4],
  // 柴堆
  ['barricade', 8, 50, 5, 1.6, 1.6],
  // 燒毀的小屋：北面和東面塌了一半
  ['ruin', 6, 70, 10, 0.6, H.ruin],
  ['ruin', 6, 70, 0.6, 8, 2.4],
  ['ruin', 6, 77.4, 4, 0.6, 2.2],
  ['ruin', 15.4, 70, 0.6, 4, 2],
  // 還沒燒的小穀倉
  ['timber', 8, 92, 8, 6, 4.5],

  // ── 東邊 ──
  ['house', 74, 16, 8, 6, H.house],
  ['timber', 86, 15, 8, 7, H.timber],
  ['timber', 74, 27, 8, 6, H.timber],
  ['house', 86, 26, 8, 7, H.house],
  // 燒毀的客棧（x 76～94、y 38～62）：南面和西面有缺口，裡面一道隔間牆，伏兵躲在後面
  ['ruin', 76, 38, 6, 0.6, H.ruin],
  ['ruin', 85, 38, 9, 0.6, 2.8],
  ['ruin', 76, 38, 0.6, 9, 2.4],
  ['ruin', 76, 50, 0.6, 12, 2.8],
  ['ruin', 76, 61.4, 18, 0.6, 3],
  ['ruin', 93.4, 38, 0.6, 24, 3],
  ['ruin', 81, 48, 9.4, 0.6, H.ruin],
  ['house', 76, 67, 8, 7, H.house],
  ['timber', 88, 67, 7, 7, H.timber],
  ['timber', 78, 81, 10, 7, H.timber],
  ['ruin', 91, 84, 0.6, 7, 2.4],

  // ── 市集廣場（y 100～124）──
  // 東邊的教堂：比民房高大的石造建築
  ['house', 72, 104, 14, 16, 11],
  // 西邊塌了的市集棚：只剩兩面半牆
  ['ruin', 30, 106, 10, 0.6, H.ruin],
  ['ruin', 30, 106, 0.6, 7, 2.4],
  ['ruin', 39.4, 106, 0.6, 3, 2.2],
  // 燒過的攤子和推車
  ['barricade', 55, 112, 6, 1.6, 1.8],

  // ── 北邊（y 124～150）──
  ['house', 31, 127, 13, 8, H.house],
  ['timber', 31, 138, 13, 7.5, H.timber],
  ['timber', 52, 127, 10, 8, H.timber],
  ['house', 52, 138, 10, 7.5, H.house],
  ['house', 66, 128, 9, 7, H.house],
  ['timber', 66, 140, 9, 6, H.timber],
  ['house', 80, 127, 12, 8, H.house],
  ['timber', 80, 140, 12, 6, H.timber],
  // 街上半邊的路障，只留東側一條 3.5 m 的縫；也可以從房子之間繞
  ['barricade', 44, 141, 4.5, 1.6, H.barricade],
];

const obstacles: Obstacle[] = PLANS.map(([kind, x, y, w, h, rise]) => {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]] as const;
  const top = Math.max(...corners.map(([px, py]) => ground(px, py)));
  return { x, y, w, h, bottom: 0, top: Math.round((top + rise) * 10) / 10, kind };
});

const arch = (x: number, y: number): Scenery => ({ kind: 'arch', x, y, w: 8, h: 5, bottom: ground(x + 4, y + 2.5) + 4.2, top: ground(x + 4, y + 2.5) + H.tower - 1 });
const fire = (x: number, y: number, r: number): Scenery => ({ kind: 'fire', x, y, r });
const SCENERY: readonly Scenery[] = [
  arch(44, 6.5),
  arch(44, 148.5),
  // 路障上的火
  fire(46, 55, 1.4),
  fire(50, 55, 1.4),
  fire(46.2, 141.8, 1),
  fire(58, 112.8, 1),
  // 燒毀的穀倉和客棧裡還在燒
  fire(9, 31, 1),
  fire(90, 57, 1.2),
  // 城堡在燒：從城裡就看得到火和煙
  fire(21, 140, 1.6),
];

/** 瓦礫堆：規則和沼澤一樣（走得慢、打不準），外觀是碎石和焦木 */
const rubble = (x: number, y: number, r: number): Surface => ({ kind: 'swamp', x, y, r, look: 'rubble' });
const SURFACES: readonly Surface[] = [
  rubble(12, 33, 3),
  rubble(11, 74, 2.5),
  rubble(85, 43, 3.5),
  rubble(93, 89, 2.5),
  rubble(35, 109.5, 2.5),
  // 路障北邊散了一地
  rubble(48, 59, 2.5),
];

const map = parseMap({ version: MAP_VERSION, id: 'capital', name: '舊王都', width, height, heights, obstacles, foliage: [], surfaces: SURFACES, scenery: SCENERY });

// ── 檢查 ──
const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, () => false);
const start = CAPITAL_LAYOUT.start.center;
const home = grid.componentAt(start.x, start.y);
const reach = (p: Vec2): boolean => home >= 0 && grid.componentAt(p.x, p.y) === home;
const must: readonly Vec2[] = [
  { x: 48, y: 40 },
  // 西線：屋地之間、菜園、穀倉裡
  { x: 23, y: 56 },
  { x: 12, y: 33 },
  { x: 11, y: 74 },
  // 東線：客棧裡
  { x: 85, y: 43 },
  { x: 85, y: 55 },
  { x: 48, y: 100 },
  { x: 35, y: 109.5 },
  { x: 48, y: 130 },
  { x: 48, y: 156 },
  ...CAPITAL_LAYOUT.enemies.flatMap((e) => e.spots ?? [e.center]),
];
const problems = must.filter((p) => !reach(p)).map((p) => `走不到 (${p.x}, ${p.y})`);
// 土丘城堡進不去
for (const p of [{ x: 13, y: 125 }, { x: 20, y: 145 }]) if (reach(p)) problems.push(`不該走得到 (${p.x}, ${p.y})`);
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
  `  "surfaces": [\n${map.surfaces.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]`,
  `  "scenery": [\n${map.scenery.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ]`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/capital.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：${map.obstacles.length} 個建築，${map.scenery.length} 個佈景`);
