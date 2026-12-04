/**
 * 產生分組試驗的地圖：npm run map:trial
 * 沿用第 1 關的地形和岩石，再加上村落（小屋和矮牆）和樹林、灌木（SPEC §3.7、§17）。
 * 位置都是手動設計的【暫定】；寫入前會檢查不會擋住重要地點，所有地點也都走得到。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BAND_TRIAL_LAYOUT } from '../src/sim/data/levelLayouts';
import level1 from '../src/sim/data/maps/level-1.json';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Foliage, Obstacle } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

/** [西南角 x, 西南角 y, 東西長, 南北長] */
type Rect = readonly [number, number, number, number];

/** 小屋和矮牆比所在地面最高點高多少（公尺）【暫定】 */
const HUT_RISE = 3.2;
const WALL_RISE = 1;
/** 新的障礙物和原本的岩石至少隔多遠，部隊才走得過去 */
const MIN_GAP = 2;

/** 村落圍繞南方營地 */
const HUTS: readonly Rect[] = [
  [72, 8, 5, 4],
  [76, 26, 4, 5],
  [95, 26, 5, 4],
  [92, 10, 4, 4],
];
/** 矮牆之間留有缺口 */
const WALLS: readonly Rect[] = [
  [80, 6, 10, 1],
  [102, 14, 1, 10],
  [68, 14, 1, 8],
];

const trees = (x: number, y: number, r: number): Foliage => ({ x, y, r, density: 1, kind: 'trees' });
const bushes = (x: number, y: number, r: number): Foliage => ({ x, y, r, density: 0.6, kind: 'bushes' });

const FOLIAGE: readonly Foliage[] = [
  // 西側樹林：內圈巡邏隊會經過
  trees(28, 64, 6),
  trees(36, 66, 5),
  trees(30, 74, 5),
  trees(24, 70, 4),
  // 中央樹林
  trees(66, 70, 5),
  trees(74, 74, 6),
  trees(70, 82, 5),
  // 起點東邊和西側營地附近的灌木，可以掩護接近
  bushes(36, 30, 3),
  bushes(44, 30, 3),
  // 山頂據點前的灌木
  bushes(118, 76, 4),
  bushes(124, 72, 3),
  bushes(112, 82, 3),
];

const base = parseMap(level1);
const terrain = new Heightfield(base);

const gapTo = (p: Vec2, [x, y, w, h]: Rect): number => Math.hypot(Math.max(x - p.x, 0, p.x - (x + w)), Math.max(y - p.y, 0, p.y - (y + h)));
const between = (a: Rect, b: Rect): number =>
  Math.hypot(Math.max(a[0] - (b[0] + b[2]), b[0] - (a[0] + a[2]), 0), Math.max(a[1] - (b[1] + b[3]), b[1] - (a[1] + a[3]), 0));

const layout = BAND_TRIAL_LAYOUT;
const points: { pos: Vec2; clear: number }[] = [
  { pos: layout.start.center, clear: 14 },
  ...layout.objectives.flatMap((o) => (o.type === 'capture' ? o.zones.map((z) => ({ pos: z.center, clear: z.radius + 2 })) : [])),
  ...layout.enemies.flatMap((e) => (e.mission.type === 'patrol' ? e.mission.route : [e.center]).map((pos) => ({ pos, clear: 8 }))),
];

const rocks: Rect[] = base.obstacles.map((o) => [o.x, o.y, o.w, o.h]);
const solid = [...HUTS, ...WALLS];
const problems = solid.flatMap((r) => [
  ...points.filter((p) => gapTo(p.pos, r) < p.clear).map((p) => `[${r.join(',')}] 離 (${p.pos.x}, ${p.pos.y}) 太近`),
  ...rocks.filter((k) => between(k, r) < MIN_GAP).map((k) => `[${r.join(',')}] 和岩石 [${k.join(',')}] 太近`),
]);
if (problems.length > 0) throw new Error(problems.join('；'));

const block = (rise: number, kind: Obstacle['kind']) => ([x, y, w, h]: Rect): Obstacle => {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]] as const;
  const top = Math.max(...corners.map(([px, py]) => terrain.heightAt(px, py)));
  return { x, y, w, h, bottom: 0, top: Math.round((top + rise) * 10) / 10, kind };
};
const obstacles = [...base.obstacles, ...HUTS.map(block(HUT_RISE, 'hut')), ...WALLS.map(block(WALL_RISE, 'wall'))];
const map = parseMap({
  version: MAP_VERSION,
  id: 'band-trial',
  name: '林邊村落',
  width: base.width,
  height: base.height,
  heights: base.heights,
  obstacles,
  foliage: FOLIAGE,
});

const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS);
const home = grid.componentAt(layout.start.center.x, layout.start.center.y);
for (const { pos } of points) {
  if (home < 0 || grid.componentAt(pos.x, pos.y) !== home) throw new Error(`走不到 (${pos.x}, ${pos.y})`);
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
  `  "foliage": [\n${map.foliage.map((f) => `    ${JSON.stringify(f)}`).join(',\n')}\n  ]`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/band-trial.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：${map.obstacles.length} 個障礙物（小屋 ${HUTS.length}、矮牆 ${WALLS.length}），${map.foliage.length} 叢植被`);
