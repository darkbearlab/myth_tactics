/**
 * 產生分組試驗的地圖：npm run map:trial
 * 沿用第 1 關的高低起伏，但拿掉原本的方塊岩石（設計師在 2026-12-04 要求），
 * 再加上村落（小屋和矮牆）、樹林和灌木、河流和沼澤（SPEC §3.7、§3.8、§17）。
 * 位置都是手動設計的【暫定】；寫入前會檢查不會擋住重要地點，所有地點也都走得到。
 */
import { writeFileSync } from 'node:fs';
import { withBridges } from '../src/sim/terrain/bridges';
import { fileURLToPath } from 'node:url';
import { BAND_TRIAL_LAYOUT } from '../src/sim/data/levelLayouts';
import level1 from '../src/sim/data/maps/level-1.json';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Foliage, Obstacle, Surface } from '../src/sim/terrain/mapData';
import { SurfaceMap } from '../src/sim/terrain/surface';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';
import { Rng } from '../src/sim/rng';

/** [西南角 x, 西南角 y, 東西長, 南北長] */
type Rect = readonly [number, number, number, number];

/** 小屋和矮牆比所在地面最高點高多少（公尺）【暫定】；設計師在 2026-12-04 要求小屋放大、矮牆變薄 */
const HUT_RISE = 4.2;
const WALL_RISE = 1;
/** 新的障礙物和原本的岩石至少隔多遠，部隊才走得過去 */
const MIN_GAP = 2;

/** 村落圍繞南方營地 */
const HUTS: readonly Rect[] = [
  [70, 6, 7, 5],
  [72, 25, 6, 6],
  [96, 26, 7, 5],
  [92, 6, 5, 5],
];
/** 矮牆之間留有缺口；厚 0.5 m */
const WALLS: readonly Rect[] = [
  [80, 6, 10, 0.5],
  [104, 13, 0.5, 10],
  [85, 34, 8, 0.5],
];

/** 河流由北到南穿過地圖中央偏西，有兩個渡口；東邊有一片沼澤，沼澤裡有一小塊淺灘 */
const SURFACES: readonly Surface[] = [
  { kind: 'river', path: [[66, 0], [64, 30], [58, 55], [62, 80], [68, 112]], width: 6 },
  { kind: 'shallows', x: 64.8, y: 18, r: 4.5, look: 'river' },
  { kind: 'shallows', x: 60.1, y: 68, r: 4, look: 'river' },
  // 北段是深水，只能從橋上過去（SPEC §3.8）
  { kind: 'deep', path: [[63, 85], [68, 112]], width: 6 },
  { kind: 'bridge', path: [[59, 96], [71, 96]], width: 4 },
  { kind: 'swamp', x: 112, y: 30, r: 8 },
  { kind: 'swamp', x: 126, y: 42, r: 6 },
  { kind: 'shallows', x: 112, y: 34, r: 3, look: 'swamp' },
];
/**
 * 零散的樹：每棵一叢，半徑 2 m；位置用固定種子隨機產生，避開岩石、建築和重要地點。
 * 濃密程度 0.3【暫定】：一棵孤樹只會讓視線少幾公尺，不會像樹林一樣在背後留下一大塊看不到的地方
 */
const LONE_TREES = { count: 26, radius: 2, seed: 77, margin: 3, density: 0.3 } as const;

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

// 原本的方塊岩石全部拿掉
const rocks: Rect[] = [];
const water = new SurfaceMap(SURFACES, base.width, base.height);
const wet = (x: number, y: number): boolean => water.kindAt(x, y) !== null;
const solid = [...HUTS, ...WALLS];
const problems = solid.flatMap((r) => [
  ...points.filter((p) => gapTo(p.pos, r) < p.clear).map((p) => `[${r.join(',')}] 離 (${p.pos.x}, ${p.pos.y}) 太近`),
  ...rocks.filter((k) => between(k, r) < MIN_GAP).map((k) => `[${r.join(',')}] 和岩石 [${k.join(',')}] 太近`),
]);
// 小屋和矮牆不能蓋在水裡
for (const [x, y, w, h] of solid) {
  if ([[x, y], [x + w, y], [x, y + h], [x + w, y + h]].some(([px, py]) => wet(px!, py!))) problems.push(`[${x},${y},${w},${h}] 蓋在水裡`);
}
if (problems.length > 0) throw new Error(problems.join('；'));

// 零散的樹：可以穿過，所以只要避開障礙物和重要地點，外觀上不要長在牆裡
const lone: Foliage[] = [];
const rng = new Rng(LONE_TREES.seed);
for (let k = 0; k < LONE_TREES.count * 20 && lone.length < LONE_TREES.count; k++) {
  const p = { x: Math.round(rng.range(6, base.width - 6) * 10) / 10, y: Math.round(rng.range(6, base.height - 6) * 10) / 10 };
  const blocked = [...rocks, ...solid].some((r) => gapTo(p, r) < LONE_TREES.margin);
  const busy = points.some((q) => Math.hypot(q.pos.x - p.x, q.pos.y - p.y) < q.clear);
  const crowded = [...FOLIAGE, ...lone].some((f) => Math.hypot(f.x - p.x, f.y - p.y) < f.r + LONE_TREES.radius + 4);
  if (!blocked && !busy && !crowded && !wet(p.x, p.y)) lone.push({ ...trees(p.x, p.y, LONE_TREES.radius), density: LONE_TREES.density });
}

const block = (rise: number, kind: Obstacle['kind']) => ([x, y, w, h]: Rect): Obstacle => {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]] as const;
  const top = Math.max(...corners.map(([px, py]) => terrain.heightAt(px, py)));
  return { x, y, w, h, bottom: 0, top: Math.round((top + rise) * 10) / 10, kind };
};
const obstacles = [...HUTS.map(block(HUT_RISE, 'hut')), ...WALLS.map(block(WALL_RISE, 'wall'))];
const map = parseMap({
  version: MAP_VERSION,
  id: 'band-trial',
  name: '林邊村落',
  width: base.width,
  height: base.height,
  heights: base.heights,
  obstacles,
  foliage: [...FOLIAGE, ...lone],
  surfaces: SURFACES,
});

const grid = new NavGrid(withBridges(new Heightfield(map), map.surfaces), map.obstacles, MAX_BODY_RADIUS, (x, y) => water.isDeep(x, y));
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
  `  "surfaces": [\n${map.surfaces.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ]`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
writeFileSync(fileURLToPath(new URL('../src/sim/data/maps/band-trial.json', import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`${map.id} ${map.name}：小屋 ${HUTS.length}、矮牆 ${WALLS.length}，${map.foliage.length} 叢植被（零散的樹 ${lone.length}），${map.surfaces.length} 塊地表`);
