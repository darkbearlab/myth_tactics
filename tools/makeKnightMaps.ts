/**
 * 產生騎士的系列關卡的地圖：npm run map:knights（SPEC §25）
 * 地形依 src/sim/data/knightLevels.ts 的幾何資料產生；植被和岩石用固定種子的亂數擺放，每次產生的結果相同。
 * 寫入前檢查：用到這張地圖的每一場，起點、敵人、腳本生成的位置、物件和目標區域都在同一塊走得到的地方。
 */
import type { KnightMapId } from '../src/sim/data/knightLevels';
import { BURNT, FIELD, GLADE, GRAVE, HALL, HAMLET, HUNT, KNIGHT_LAYOUTS, KNIGHT_LEVEL_IDS, KNIGHT_MAP_OF, LAIR, LAKE, ROAD, ROADSIDE, TOWN, TRAIL } from '../src/sim/data/knightLevels';
import type { LevelLayout } from '../src/sim/data/levelLayouts';
import type { Vec2 } from '../src/sim/math';
import type { Obstacle, ObstacleKind, Scenery, Surface } from '../src/sim/terrain/mapData';
import type { Terrain } from './mapKit';
import { block, buildMap, dist, nearKey, rocks, round, seeded, sow, toPath, trees, writeMap } from './mapKit';

/** 用到這張地圖的每一場 */
const layoutsOf = (map: KnightMapId): LevelLayout[] => KNIGHT_LEVEL_IDS.filter((id) => KNIGHT_MAP_OF[id] === map).map((id) => KNIGHT_LAYOUTS[id]);

/** 幾場共用一張地圖時，每一場的重要位置周圍都要留空 */
const nearAny = (layouts: readonly LevelLayout[], r: number) => {
  const tests = layouts.map((l) => nearKey(l, r));
  return (p: Vec2): boolean => tests.some((t) => t(p));
};

const gentle = (a: number, b: number) => (x: number, y: number): number => round(1 + Math.sin(x * a) * 0.3 + Math.cos(y * b + x * 0.03) * 0.25);

/** 一圈長方形的牆，每邊中間留一道門；gates 是要開門的邊 */
function ring(
  ground: Terrain['ground'],
  box: { x0: number; y0: number; x1: number; y1: number },
  gate: number,
  gates: readonly ('north' | 'east' | 'south' | 'west')[],
  thick: number,
  rise: number,
  kind: ObstacleKind,
): Obstacle[] {
  const out: Obstacle[] = [];
  const { x0, y0, x1, y1 } = box;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const side = (open: boolean, horizontal: boolean, fixed: number, from: number, to: number, mid: number): void => {
    const pieces: [number, number][] = open ? [[from, mid - gate / 2], [mid + gate / 2, to]] : [[from, to]];
    for (const [a, b] of pieces) {
      if (b - a <= 0.5) continue;
      out.push(horizontal ? block(ground, a, fixed, b - a, thick, rise, kind) : block(ground, fixed, a, thick, b - a, rise, kind));
    }
  };
  side(gates.includes('south'), true, y0, x0, x1 + thick, mx);
  side(gates.includes('north'), true, y1, x0, x1 + thick, mx);
  side(gates.includes('west'), false, x0, y0 + thick, y1, my);
  side(gates.includes('east'), false, x1, y0 + thick, y1, my);
  return out;
}

// ───────────── 各張地圖 ─────────────

function glade(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1101);
  const layout = layouts[0]!;
  const ground = gentle(0.15, 0.12);
  const open = (p: Vec2, pad: number): boolean => dist(p, GLADE.clearing.at) < GLADE.clearing.r + pad || toPath(p, GLADE.path) < GLADE.pathWidth / 2 + pad;
  const key = nearAny(layouts, 6);
  const foliage = sow(rand, layout, 6, (p) => open(p, 1) || key(p), trees(rand, 2.8, 4.2, [0.55, 0.85]));
  foliage.push({ x: 36, y: 62, r: 3, density: 0.85, kind: 'bushes' }, { x: 56, y: 44, r: 3, density: 0.85, kind: 'bushes' });
  const obstacles = rocks(rand, ground, layout, 10, (p) => open(p, 2) || key(p));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function trail(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1202);
  const layout = layouts[0]!;
  const ground = gentle(0.17, 0.09);
  const open = (p: Vec2, pad: number): boolean => toPath(p, TRAIL.path) < TRAIL.pathWidth / 2 + pad || TRAIL.clearings.some((c) => dist(p, c.at) < c.r + pad);
  const key = nearAny(layouts, 6);
  const foliage = sow(rand, layout, 6, (p) => open(p, 1) || key(p), trees(rand, 2.8, 4.4, [0.6, 0.9]));
  foliage.push({ x: 34, y: 82, r: 3.5, density: 0.9, kind: 'bushes' });
  // 走不過去的密林，把獸徑兩側封起來
  const obstacles: Obstacle[] = [];
  for (let y = 4; y < layout.height - 6; y += 11) {
    for (let x = 2; x < layout.width - 6; x += 11) {
      if (rand() > 0.6) continue;
      const w = Math.min(4 + rand() * 5, layout.width - 1 - x);
      const h = Math.min(4 + rand() * 5, layout.height - 1 - y);
      const c = { x: x + w / 2, y: y + h / 2 };
      if (open(c, 7) || key(c)) continue;
      obstacles.push(block(ground, x, y, w, h, 6, 'thicket'));
    }
  }
  obstacles.push(...rocks(rand, ground, layout, 8, (p) => open(p, 2) || key(p)));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function lair(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1303);
  const layout = layouts[0]!;
  const { valley, valleyWidth, den } = LAIR;
  // 谷地兩側往上抬，像岩壁
  const ground = (x: number, y: number): number => {
    const off = Math.max(0, toPath({ x, y }, valley) - valleyWidth / 2);
    return round(0.8 + Math.min(off, 12) * 0.45 + Math.sin(x * 0.2 + y * 0.1) * 0.15);
  };
  const inside = (p: Vec2, pad: number): boolean => toPath(p, valley) < valleyWidth / 2 - pad;
  const key = nearAny(layouts, 6);
  const obstacles: Obstacle[] = [
    // 岩壁：谷地外的大塊岩石
    ...rocks(rand, ground, layout, 40, (p) => inside(p, -3) || key(p)),
    // 谷地裡零星的石頭，窩附近不放
    ...rocks(rand, ground, layout, 8, (p) => !inside(p, 3) || dist(p, den.at) < den.r + 3 || key(p)),
  ];
  const foliage = sow(rand, layout, 8, (p) => inside(p, -2) || key(p) || rand() < 0.4, trees(rand, 2.4, 3.6, [0.45, 0.7]));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function grave(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1404);
  const layout = layouts[0]!;
  const { yard, row, chapel } = GRAVE;
  const ground = gentle(0.12, 0.1);
  const key = nearAny(layouts, 3);
  const obstacles: Obstacle[] = [];
  // 墓碑：一排一排，中間的走道留空
  for (let y = yard.y + 2; y < yard.y + yard.h; y += row) {
    for (let x = yard.x + 2; x < yard.x + yard.w; x += 3.2) {
      if (Math.abs(x - 45) < 4) continue;
      // 每 10 個空 1 個，另外 1 個是插在墳堆上的木十字架（只有十字架那一點擋路）
      const r = rand();
      if (r < 0.1 || key({ x, y })) continue;
      obstacles.push(r < 0.2 ? block(ground, x + 0.35, y + 0.05, 0.3, 0.3, 1.2, 'grave') : block(ground, x, y, 1, 0.4, 0.9, 'grave'));
    }
  }
  // 倒塌的小禮拜堂：三面殘牆
  obstacles.push(
    block(ground, chapel.x, chapel.y + chapel.h, chapel.w, 1, 2.4, 'ruin'),
    block(ground, chapel.x, chapel.y, 1, chapel.h, 2.4, 'ruin'),
    block(ground, chapel.x + chapel.w - 1, chapel.y, 1, chapel.h * 0.6, 2.4, 'ruin'),
  );
  const inYard = (p: Vec2): boolean => p.x > yard.x - 4 && p.x < yard.x + yard.w + 4 && p.y > yard.y - 4 && p.y < yard.y + yard.h + 16;
  const foliage = sow(rand, layout, 8, (p) => inYard(p) || key(p) || Math.abs(p.x - 45) < 6 || rand() < 0.45, trees(rand, 2.6, 4, [0.5, 0.8]));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function burnt(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1505);
  const layout = layouts[0]!;
  const ground = gentle(0.1, 0.13);
  const key = nearAny(layouts, 5);
  const obstacles: Obstacle[] = [
    ...BURNT.ruins.map((r) => block(ground, r.x, r.y, r.w, r.h, 1.8, 'ruin')),
    ...rocks(rand, ground, layout, 8, (p) => key(p) || BURNT.ruins.some((r) => dist(p, { x: r.x + r.w / 2, y: r.y + r.h / 2 }) < 8)),
  ];
  const foliage = sow(rand, layout, 10, (p) => key(p) || rand() < 0.6 || BURNT.ruins.some((r) => dist(p, { x: r.x + r.w / 2, y: r.y + r.h / 2 }) < 7), trees(rand, 2.2, 3.4, [0.35, 0.6]));
  // 還在悶燒的房子
  const scenery: Scenery[] = [
    { kind: 'fire', x: 33, y: 33, r: 0.8 },
    { kind: 'fire', x: 50, y: 61, r: 0.7 },
    { kind: 'fire', x: 87, y: 56, r: 0.6 },
  ];
  return { ground, obstacles, foliage, surfaces: [], scenery };
}

function roadside(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1606);
  const layout = layouts[0]!;
  const ground = gentle(0.09, 0.15);
  const onRoad = (p: Vec2, pad: number): boolean => toPath(p, ROADSIDE.road) < ROADSIDE.roadWidth / 2 + pad;
  const key = nearAny(layouts, 6);
  const foliage = sow(rand, layout, 6.5, (p) => onRoad(p, 5) || key(p) || rand() < 0.3, trees(rand, 2.6, 4, [0.5, 0.8]));
  const obstacles = rocks(rand, ground, layout, 10, (p) => onRoad(p, 3) || key(p));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function road(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1707);
  const layout = layouts[0]!;
  const ground = gentle(0.07, 0.12);
  const onRoad = (p: Vec2, pad: number): boolean => toPath(p, ROAD.road) < ROAD.roadWidth / 2 + pad;
  const key = nearAny(layouts, 6);
  const foliage = sow(rand, layout, 9, (p) => onRoad(p, 3) || key(p) || rand() < 0.55, trees(rand, 2.4, 3.6, [0.45, 0.75]));
  const obstacles: Obstacle[] = [
    ...ROAD.fences.map((f) => block(ground, f.x, f.y, f.w, f.h, 1, 'fence')),
    ...rocks(rand, ground, layout, 8, (p) => onRoad(p, 3) || key(p)),
  ];
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function town(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1808);
  const layout = layouts[0]!;
  const ground = gentle(0.08, 0.08);
  const { wall, gate, square, huts } = TOWN;
  const key = nearAny(layouts, 4);
  const inTown = (p: Vec2, pad: number): boolean => p.x > wall.x0 - pad && p.x < wall.x1 + pad && p.y > wall.y0 - pad && p.y < wall.y1 + pad;
  const obstacles: Obstacle[] = [
    ...ring(ground, wall, gate, ['north', 'east', 'south', 'west'], 0.8, 2.6, 'palisade'),
    ...huts.map((h) => block(ground, h.x, h.y, h.w, h.h, 3.2, 'hut')),
    ...rocks(rand, ground, layout, 8, (p) => inTown(p, 6) || key(p)),
  ];
  const foliage = sow(rand, layout, 8, (p) => inTown(p, 8) || key(p) || rand() < 0.5, trees(rand, 2.6, 4, [0.45, 0.75]));
  const scenery: Scenery[] = [{ kind: 'fire', x: square.at.x + 4, y: square.at.y + 5, r: 0.5 }];
  return { ground, obstacles, foliage, surfaces: [], scenery };
}

function field(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(1909);
  const layout = layouts[0]!;
  const ground = gentle(0.06, 0.09);
  const key = nearAny(layouts, 5);
  const { mill, fences } = FIELD;
  const obstacles: Obstacle[] = [
    block(ground, mill.x, mill.y, mill.w, mill.h, 4.5, 'tower'),
    ...fences.map((f) => block(ground, f.x, f.y, f.w, f.h, 1, 'fence')),
    ...rocks(rand, ground, layout, 6, (p) => key(p) || dist(p, { x: mill.x + 3, y: mill.y + 3 }) < 9),
  ];
  // 田邊的樹籬和零星的樹
  const foliage = sow(rand, layout, 11, (p) => key(p) || rand() < 0.65 || (p.x > 30 && p.x < 72 && p.y > 36 && p.y < 72), (p) =>
    rand() < 0.5 ? { x: p.x, y: p.y, r: round(2 + rand() * 1.4, 1), density: 0.7, kind: 'bushes' } : trees(rand, 2.4, 3.6, [0.45, 0.7])(p),
  );
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function hunt(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(2010);
  const layout = layouts[0]!;
  const { hill, tower } = HUNT;
  const ground = (x: number, y: number): number => {
    const t = Math.max(0, 1 - dist({ x, y }, hill.at) / hill.r);
    return round(0.8 + t * t * (3 - 2 * t) * hill.height + Math.sin(x * 0.18) * 0.15 + Math.cos(y * 0.14) * 0.12);
  };
  const key = nearAny(layouts, 6);
  const obstacles: Obstacle[] = [
    ...tower.map((r) => block(ground, r.x, r.y, r.w, r.h, 2.4, 'ruin')),
    ...rocks(rand, ground, layout, 10, (p) => dist(p, hill.at) < hill.r || key(p)),
  ];
  // 小丘上空曠，看得遠；四周是林子
  const foliage = sow(rand, layout, 6.5, (p) => dist(p, hill.at) < hill.r + 2 || key(p) || rand() < 0.3, trees(rand, 2.6, 4.2, [0.5, 0.85]));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function hall(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(2111);
  const layout = layouts[0]!;
  const { walls, gate, keep } = HALL;
  const ground = gentle(0.1, 0.08);
  const key = nearAny(layouts, 5);
  const inside = (p: Vec2, pad: number): boolean => p.x > walls.x0 - pad && p.x < walls.x1 + pad && p.y > walls.y0 - pad && p.y < walls.y1 + pad;
  const obstacles: Obstacle[] = [
    ...ring(ground, walls, gate, ['south'], 1.4, 3.2, 'ruin'),
    // 主堡：中間留一道進去的缺口，馬克國王站在門前
    block(ground, keep.x, keep.y, keep.w / 2 - 2, keep.h, 6, 'keep'),
    block(ground, keep.x + keep.w / 2 + 2, keep.y, keep.w / 2 - 2, keep.h, 6, 'keep'),
    ...rocks(rand, ground, layout, 10, (p) => inside(p, 6) || key(p) || Math.abs(p.x - 55) < 8),
  ];
  const foliage = sow(rand, layout, 8, (p) => inside(p, 8) || key(p) || Math.abs(p.x - 55) < 8 || rand() < 0.45, trees(rand, 2.6, 4, [0.45, 0.75]));
  const scenery: Scenery[] = [
    { kind: 'fire', x: 46, y: 86, r: 0.5 },
    { kind: 'fire', x: 64, y: 86, r: 0.5 },
  ];
  return { ground, obstacles, foliage, surfaces: [], scenery };
}

function lake(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(2212);
  const layout = layouts[0]!;
  const ground = gentle(0.13, 0.11);
  const key = nearAny(layouts, 6);
  const { lake: water, shore } = LAKE;
  const surfaces: Surface[] = [
    { kind: 'shallows', x: water.at.x, y: water.at.y, r: water.r + shore, look: 'swamp' },
    { kind: 'deep', x: water.at.x, y: water.at.y, r: water.r },
  ];
  const wet = (p: Vec2): boolean => dist(p, water.at) < water.r + shore + 3;
  const foliage = sow(rand, layout, 7, (p) => wet(p) || key(p) || (p.x > 30 && Math.abs(p.y - 45) < 14) || rand() < 0.25, trees(rand, 2.6, 4, [0.5, 0.8]));
  // 岸邊的蘆葦
  foliage.push({ x: 64, y: 66, r: 3, density: 0.8, kind: 'bushes' }, { x: 66, y: 24, r: 3, density: 0.8, kind: 'bushes' });
  const obstacles = rocks(rand, ground, layout, 8, (p) => wet(p) || key(p) || Math.abs(p.y - 45) < 10);
  return { ground, obstacles, foliage, surfaces, scenery: [] };
}

function hamlet(layouts: readonly LevelLayout[]): Terrain {
  const rand = seeded(2313);
  const layout = layouts[0]!;
  const ground = gentle(0.08, 0.13);
  const key = nearAny(layouts, 6);
  const onRoad = (p: Vec2, pad: number): boolean => toPath(p, HAMLET.road) < HAMLET.roadWidth / 2 + pad;
  const village = (p: Vec2): boolean => p.x > 74 && p.x < 106 && p.y > 20 && p.y < 60;
  const obstacles: Obstacle[] = [
    ...HAMLET.huts.map((h) => block(ground, h.x, h.y, h.w, h.h, 3, 'hut')),
    block(ground, 74, 58, 14, 0.4, 1, 'fence'),
    // 村裡的水井和田邊的乾草堆
    block(ground, 91, 31, 1.6, 1.6, 2.2, 'well'),
    ...[block(ground, 75, 51.5, 2.5, 2.5, 2, 'haystack'), block(ground, 106, 50, 2.2, 2.2, 1.8, 'haystack')].filter((o) => !key({ x: o.x + o.w / 2, y: o.y + o.h / 2 })),
    ...rocks(rand, ground, layout, 8, (p) => onRoad(p, 3) || village(p) || key(p)),
  ];
  const foliage = sow(rand, layout, 8, (p) => onRoad(p, 3) || village(p) || key(p) || rand() < 0.45, trees(rand, 2.5, 3.8, [0.45, 0.75]));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

const BUILDERS: Readonly<Record<KnightMapId, (layouts: readonly LevelLayout[]) => Terrain>> = {
  glade,
  trail,
  lair,
  grave,
  burnt,
  roadside,
  road,
  town,
  field,
  hunt,
  hall,
  lake,
  hamlet,
};

const NAMES: Readonly<Record<KnightMapId, string>> = {
  glade: '林間空地',
  trail: '獸徑',
  lair: '巨獸的窩',
  grave: '墳地',
  burnt: '燒毀的村子',
  roadside: '路邊',
  road: '田間的路',
  town: '小鎮',
  field: '風車田',
  hunt: '瞭望台的小丘',
  hall: '半毀的城堡',
  lake: '湖邊',
  hamlet: '路旁的小村',
};

for (const id of Object.keys(BUILDERS) as KnightMapId[]) {
  const layouts = layoutsOf(id);
  writeMap(buildMap(`kq-${id}`, NAMES[id], layouts, BUILDERS[id](layouts)));
}
