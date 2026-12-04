/**
 * 產生五個關卡的地形：npm run map:levels
 * 先放置設計好的山丘和岩壁，再用固定種子加上一般丘陵和岩石，所以每次產生的結果都相同。
 * 岩石會避開起點、營地、巡邏路線和目標；位置都在 src/sim/data/levelLayouts.ts。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LevelId, LevelLayout } from '../src/sim/data/levelLayouts';
import { LAYOUTS } from '../src/sim/data/levelLayouts';
import type { Zone } from '../src/sim/data/objectives';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Rng } from '../src/sim/rng';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { MapData, Obstacle } from '../src/sim/terrain/mapData';
import { MAP_HEIGHT_RANGE, MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

/** [中心 x, 中心 y, 東西半徑, 南北半徑, 高度] */
type Hill = readonly [number, number, number, number, number];
/** [西南角 x, 西南角 y, 東西長, 南北長] */
type Cliff = readonly [number, number, number, number];

interface Plan {
  readonly name: string;
  readonly seed: number;
  readonly hills: readonly Hill[];
  readonly cliffs: readonly Cliff[];
}

/** 岩壁和零散岩石比附近地面高多少（公尺） */
const CLIFF_RISE = 6;
const ROCK_RISE = 3;
/** 每多少平方公尺放一座一般丘陵、一塊岩石 */
const AREA_PER_HILL = 620;
const AREA_PER_ROCK = 520;

const PLANS: Readonly<Record<LevelId, Plan>> = {
  outposts: {
    name: '散落哨站',
    seed: 11,
    hills: [[134, 86, 11, 10, 3.8], [76, 34, 8, 9, 2.6], [84, 72, 12, 7, 2.8]],
    cliffs: [[56, 34, 18, 3], [84, 60, 3, 20], [112, 66, 16, 3]],
  },
  valley: {
    name: '長谷',
    seed: 23,
    hills: [[60, 106, 10, 8, 3], [56, 20, 10, 8, 2.8], [128, 92, 12, 6, 2.8], [112, 36, 12, 5, 2.6]],
    // 兩道山壁把山谷和南北兩側隔開；兩道山壁上各有一個缺口
    cliffs: [[38, 84, 46, 3], [97, 84, 50, 3], [38, 42, 32, 3], [84, 42, 62, 3]],
  },
  heights: {
    name: '三座高地',
    seed: 37,
    hills: [[60, 102, 10, 9, 4], [106, 56, 10, 10, 4.2], [164, 98, 10, 9, 4], [136, 24, 9, 8, 2.8]],
    cliffs: [[32, 58, 22, 3], [80, 70, 3, 18], [122, 40, 3, 24], [134, 84, 16, 3]],
  },
  broken: {
    name: '破碎高地',
    seed: 41,
    hills: [[172, 84, 12, 11, 3.6], [112, 116, 11, 9, 4], [142, 28, 10, 8, 3.2], [56, 112, 10, 8, 3]],
    cliffs: [[68, 36, 3, 10], [84, 84, 3, 20], [96, 48, 14, 3], [110, 98, 22, 3], [150, 48, 3, 24], [150, 94, 3, 18], [184, 64, 14, 3]],
  },
  longPass: {
    name: '漫長山口',
    seed: 59,
    hills: [[98, 126, 11, 9, 4], [110, 34, 11, 9, 4], [166, 80, 9, 12, 2.6], [196, 112, 10, 8, 3], [200, 48, 10, 8, 3]],
    // 貫穿南北的長岩壁，缺口在南側 20～28、中央 72～88、北側 130～140
    cliffs: [[150, 0, 3, 20], [150, 28, 3, 44], [150, 88, 3, 42], [150, 140, 3, 20], [70, 92, 3, 26], [72, 42, 24, 3], [118, 92, 3, 18], [206, 62, 3, 10], [206, 90, 3, 12]],
  },
};

const bump = (x: number, y: number, [cx, cy, rx, ry, rise]: Hill): number =>
  rise * Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) / 2);

const zonesOf = (level: LevelLayout): Zone[] =>
  level.objectives.flatMap((o) => (o.type === 'capture' ? o.zones : o.type === 'escape' ? [o.zone] : []));

/** 必須能走到的位置，以及周圍要留多少空間 */
function keyPoints(level: LevelLayout): { pos: Vec2; clear: number }[] {
  return [
    { pos: level.start.center, clear: 14 },
    ...zonesOf(level).map((z) => ({ pos: z.center, clear: z.radius + 2 })),
    ...level.enemies.flatMap((e) =>
      (e.mission.type === 'patrol' ? e.mission.route : [e.center]).map((pos) => ({ pos, clear: 8 })),
    ),
  ];
}

const gap = (p: Vec2, [x, y, w, h]: Cliff): number =>
  Math.hypot(Math.max(x - p.x, 0, p.x - (x + w)), Math.max(y - p.y, 0, p.y - (y + h)));

/** 兩個長方形之間的距離 */
function between(a: Cliff, b: Cliff): number {
  const dx = Math.max(a[0] - (b[0] + b[2]), b[0] - (a[0] + a[2]), 0);
  const dy = Math.max(a[1] - (b[1] + b[3]), b[1] - (a[1] + a[3]), 0);
  return Math.hypot(dx, dy);
}

function make(level: LevelLayout, index: number): MapData {
  const plan = PLANS[level.id];
  const { width, height } = level;
  const rng = new Rng(plan.seed);
  const points = keyPoints(level);
  const tooClose = plan.cliffs.flatMap((cliff) =>
    points.filter((p) => gap(p.pos, cliff) < Math.min(p.clear, 6)).map((p) => `[${cliff.join(',')}] 和 (${p.pos.x}, ${p.pos.y})`),
  );
  if (tooClose.length > 0) throw new Error(`${level.id}：岩壁離重要地點太近：${tooClose.join('；')}`);

  const hills: Hill[] = [...plan.hills];
  for (let i = 0; i < (width * height) / AREA_PER_HILL; i++) {
    hills.push([rng.range(0, width), rng.range(0, height), rng.range(6, 13), rng.range(6, 13), rng.range(0.5, 1.9)]);
  }
  const z = (x: number, y: number): number => {
    const ripple = 0.25 * Math.sin(x * 0.17 + plan.seed) * Math.cos(y * 0.21 - plan.seed);
    const total = 1 + ripple + hills.reduce((sum, h) => sum + bump(x, y, h), 0);
    return Math.min(MAP_HEIGHT_RANGE.max, Math.max(MAP_HEIGHT_RANGE.min, total));
  };
  const heights: number[] = [];
  for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(Math.round(z(x, y) * 100) / 100);

  const rocks: Cliff[] = [];
  for (let i = 0; i < (width * height) / AREA_PER_ROCK; i++) {
    const w = Math.round(rng.range(2, 5));
    const h = Math.round(rng.range(2, 5));
    const rock: Cliff = [Math.round(rng.range(4, width - 9)), Math.round(rng.range(4, height - 9)), w, h];
    // 岩石之間留出部隊能通過的空間，也不會堵住岩壁的缺口
    const crowded = rocks.some((r) => between(r, rock) < 6) || plan.cliffs.some((c) => between(c, rock) < 12);
    if (!crowded && points.every((p) => gap(p.pos, rock) >= p.clear)) rocks.push(rock);
  }
  const block = (rise: number) => ([x, y, w, h]: Cliff): Obstacle => {
    const top = Math.max(...[[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2]].map(([px, py]) => z(px!, py!)));
    return { x, y, w, h, bottom: 0, top: Math.round((top + rise) * 10) / 10 };
  };
  const obstacles = [...plan.cliffs.map(block(CLIFF_RISE)), ...rocks.map(block(ROCK_RISE))];
  const map = parseMap({ version: MAP_VERSION, id: `level-${index + 1}`, name: plan.name, width, height, heights, obstacles, foliage: [], surfaces: [] });

  const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS);
  const home = grid.componentAt(level.start.center.x, level.start.center.y);
  for (const { pos } of points) {
    if (home < 0 || grid.componentAt(pos.x, pos.y) !== home) throw new Error(`${level.id}：走不到 (${pos.x}, ${pos.y})`);
  }
  return map;
}

// 全部檢查通過後才寫入，避免只更新一部分
const maps = LAYOUTS.map(make);
for (const map of maps) {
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
    `  "heights": [\n${rows.join(',\n')}\n  ]`,
  ];
  writeFileSync(fileURLToPath(new URL(`../src/sim/data/maps/${map.id}.json`, import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
  const top = map.heights.reduce((a, b) => Math.max(a, b), 0);
  console.log(`${map.id} ${map.name}：${map.width}×${map.height} m，最高 ${top} m，${map.obstacles.length} 個障礙物`);
}
