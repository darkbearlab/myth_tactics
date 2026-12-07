/**
 * 產生遭遇戰的七張地圖：npm run map:encounters（SPEC §24）
 * 地形依 src/sim/data/encounters.ts 的幾何資料產生；植被和岩石用固定種子的亂數擺放，每次產生的結果相同。
 * 寫入前檢查：起點、每組的起點、敵人、腳本生成的位置、物件和目標區域都在同一塊走得到的地方。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { EncounterId } from '../src/sim/data/encounters';
import { BANDIT_ROAD, BRIDGE, ENCOUNTER_IDS, ENCOUNTER_LAYOUTS, ESCORT, FOREST, HOLD, NIGHT, SWAMP } from '../src/sim/data/encounters';
import type { LevelLayout } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Foliage, MapData, Obstacle, ObstacleKind, Scenery, Surface } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';
import { SurfaceMap } from '../src/sim/terrain/surface';

// ───────────── 小工具 ─────────────

/** 固定種子的亂數（mulberry32）；只在地圖工具裡用 */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;

function toSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** 點到折線的距離 */
function toPath(p: Vec2, path: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) best = Math.min(best, toSegment(p, path[i - 1]!, path[i]!));
  return best;
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

interface Terrain {
  readonly ground: (x: number, y: number) => number;
  readonly obstacles: Obstacle[];
  readonly foliage: Foliage[];
  readonly surfaces: Surface[];
  readonly scenery: Scenery[];
}

/** 在格點上加一點亂數擺植被；skip 回傳 true 的地方不放 */
function sow(
  rand: () => number,
  layout: LevelLayout,
  spacing: number,
  skip: (p: Vec2) => boolean,
  make: (p: Vec2) => Foliage | null,
): Foliage[] {
  const out: Foliage[] = [];
  for (let y = spacing / 2; y < layout.height; y += spacing) {
    for (let x = spacing / 2; x < layout.width; x += spacing) {
      const p = { x: round(x + (rand() - 0.5) * spacing * 0.8, 1), y: round(y + (rand() - 0.5) * spacing * 0.8, 1) };
      if (p.x < 1 || p.y < 1 || p.x > layout.width - 1 || p.y > layout.height - 1 || skip(p)) continue;
      const f = make(p);
      if (f) out.push(f);
    }
  }
  return out;
}

const trees = (rand: () => number, min: number, max: number, density: [number, number]) => (p: Vec2): Foliage => ({
  x: p.x,
  y: p.y,
  r: round(min + rand() * (max - min), 1),
  density: round(density[0] + rand() * (density[1] - density[0])),
  kind: 'trees',
});

/** 長方體障礙物：頂部比範圍內最高的地面再高 rise */
function block(ground: Terrain['ground'], x: number, y: number, w: number, h: number, rise: number, kind: ObstacleKind): Obstacle {
  let top = 0;
  for (let px = x; px <= x + w; px += 1) for (const py of [y, y + h / 2, y + h]) top = Math.max(top, ground(px, py));
  return { x: round(x, 1), y: round(y, 1), w: round(w, 1), h: round(h, 1), bottom: 0, top: round(top + rise, 1), kind };
}

/** 散落的岩石 */
function rocks(rand: () => number, ground: Terrain['ground'], layout: LevelLayout, n: number, skip: (p: Vec2) => boolean): Obstacle[] {
  const out: Obstacle[] = [];
  for (let k = 0; k < n * 6 && out.length < n; k++) {
    const w = 1.5 + rand() * 2.5;
    const h = 1.5 + rand() * 2.5;
    const x = 3 + rand() * (layout.width - 6 - w);
    const y = 3 + rand() * (layout.height - 6 - h);
    if (skip({ x: x + w / 2, y: y + h / 2 })) continue;
    out.push(block(ground, x, y, w, h, 1 + rand() * 1.2, 'rock'));
  }
  return out;
}

/** 起點附近、敵人、腳本生成點和目標周圍要留空 */
function keyPoints(layout: LevelLayout): Vec2[] {
  const script = layout.script;
  return [
    layout.start.center,
    ...(layout.start.spots ?? []),
    ...layout.enemies.flatMap((e) => [e.center, ...(e.spots ?? []), ...('route' in e.mission ? e.mission.route : [])]),
    ...(script?.spawns ?? []).map((s) => s.at),
    ...(script?.objects ?? []).map((o) => o.pos),
    ...layout.objectives.flatMap((o) => (o.type === 'escape' || o.type === 'escort' ? [o.zone.center] : o.type === 'capture' ? o.zones.map((z) => z.center) : [])),
  ];
}

const nearKey = (layout: LevelLayout, r: number) => {
  const points = keyPoints(layout);
  return (p: Vec2): boolean => points.some((q) => dist(p, q) < r);
};

// ───────────── 各張地圖 ─────────────

function forest(layout: LevelLayout): Terrain {
  const rand = seeded(101);
  const ground = (x: number, y: number): number => round(1 + Math.sin(x * 0.17) * 0.35 + Math.cos(y * 0.11 + x * 0.04) * 0.3);
  const open = (p: Vec2, pad: number): boolean =>
    toPath(p, FOREST.trail) < FOREST.trailWidth / 2 + pad || FOREST.clearings.some((c) => dist(p, c.at) < c.r + pad);
  const key = nearKey(layout, 6);
  const foliage = sow(rand, layout, 6.5, (p) => open(p, 1), trees(rand, 2.8, 4.4, [0.55, 0.85]));
  // 草叢裡躲著的怪
  foliage.push({ x: 50, y: 70, r: 3.5, density: 0.9, kind: 'bushes' }, { x: 66, y: 108, r: 3.5, density: 0.9, kind: 'bushes' });
  // 走不過去的密林：離小路和空地遠一點
  const obstacles: Obstacle[] = [];
  for (let y = 6; y < layout.height - 6; y += 13) {
    for (let x = 6; x < layout.width - 6; x += 13) {
      if (rand() > 0.55) continue;
      const w = Math.min(4 + rand() * 5, layout.width - 1 - x);
      const h = Math.min(4 + rand() * 5, layout.height - 1 - y);
      const c = { x: x + w / 2, y: y + h / 2 };
      if (open(c, 6) || key(c)) continue;
      obstacles.push(block(ground, x, y, w, h, 6, 'thicket'));
    }
  }
  obstacles.push(...rocks(rand, ground, layout, 10, (p) => open(p, 2) || key(p)));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function bridge(layout: LevelLayout): Terrain {
  const rand = seeded(202);
  const { river, bridge: b } = BRIDGE;
  const ground = (x: number, y: number): number => round(1 + Math.sin(y * 0.13) * 0.2 + Math.cos(x * 0.09) * 0.15);
  const surfaces: Surface[] = [
    { kind: 'shallows', path: [[river.x, 0], [river.x, layout.height]], width: river.deep + river.shallows * 2, look: 'river' },
    { kind: 'deep', path: [[river.x, 0], [river.x, layout.height]], width: river.deep },
    { kind: 'bridge', path: [[b.from.x, b.from.y], [b.to.x, b.to.y]], width: b.width },
  ];
  const key = nearKey(layout, 8);
  const wet = (p: Vec2): boolean => Math.abs(p.x - river.x) < river.deep / 2 + river.shallows + 2;
  // 兩岸的樹，橋頭和路留空
  const road = (p: Vec2): boolean => Math.abs(p.y - b.from.y) < 10;
  const foliage = sow(rand, layout, 9, (p) => wet(p) || road(p) || key(p) || rand() < 0.35, trees(rand, 2.5, 4, [0.45, 0.75]));
  const obstacles = rocks(rand, ground, layout, 8, (p) => wet(p) || road(p) || key(p));
  return { ground, obstacles, foliage, surfaces, scenery: [] };
}

function bandits(layout: LevelLayout): Terrain {
  const rand = seeded(303);
  const { road, roadWidth, barricade, ridge } = BANDIT_ROAD;
  const ground = (x: number, y: number): number => {
    const hill = Math.max(0, 1 - dist({ x, y }, ridge.at) / ridge.r);
    const valley = Math.min(1, Math.abs(y - 45) / 40) * 1.2;
    return round(0.8 + valley + hill * hill * (3 - 2 * hill) * ridge.height + Math.sin(x * 0.15) * 0.15);
  };
  const onRoad = (p: Vec2, pad: number): boolean => toPath(p, road) < roadWidth / 2 + pad;
  const key = nearKey(layout, 5);
  // 路兩側的樹林；山脊上稀疏
  const foliage = sow(rand, layout, 7, (p) => onRoad(p, 2) || key(p) || dist(p, ridge.at) < ridge.r * 0.6 || rand() < 0.3, trees(rand, 2.6, 4.2, [0.5, 0.8]));
  foliage.push({ x: 56, y: 58, r: 4, density: 0.8, kind: 'bushes' }, { x: 62, y: 29, r: 4, density: 0.8, kind: 'bushes' });
  // 路障：兩段，中間留一道縫
  const obstacles: Obstacle[] = [
    block(ground, barricade.x, barricade.y, barricade.w, 4, 1.3, 'barricade'),
    block(ground, barricade.x, barricade.y + 8, barricade.w, 3, 1.3, 'barricade'),
    ...rocks(rand, ground, layout, 12, (p) => onRoad(p, 3) || key(p)),
  ];
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function hold(layout: LevelLayout): Terrain {
  const rand = seeded(404);
  const { hill, ruins } = HOLD;
  const ground = (x: number, y: number): number => {
    const t = Math.max(0, 1 - dist({ x, y }, hill.at) / hill.r);
    return round(0.6 + t * t * (3 - 2 * t) * hill.height + Math.sin(x * 0.21 + y * 0.07) * 0.12);
  };
  const key = nearKey(layout, 6);
  const obstacles: Obstacle[] = [
    ...ruins.map((r) => block(ground, r.x, r.y, r.w, r.h, 2.2, 'ruin')),
    ...rocks(rand, ground, layout, 10, (p) => dist(p, hill.at) < hill.r + 4 || key(p)),
  ];
  // 小丘外圍的樹林；小丘上空曠
  const foliage = sow(rand, layout, 8, (p) => dist(p, hill.at) < hill.r + 8 || key(p) || rand() < 0.4, trees(rand, 2.6, 4, [0.45, 0.75]));
  return { ground, obstacles, foliage, surfaces: [], scenery: [] };
}

function swamp(layout: LevelLayout): Terrain {
  const rand = seeded(505);
  const { bogs, pools, dykes, dykeWidth } = SWAMP;
  const nearDyke = (p: Vec2): number => Math.min(...dykes.map((d) => toPath(p, d)));
  const ground = (x: number, y: number): number => {
    const d = nearDyke({ x, y });
    const raised = Math.max(0, 1 - Math.max(0, d - dykeWidth / 2) / 3);
    return round(0.5 + raised * 0.6 + Math.sin(x * 0.23) * 0.08 + Math.cos(y * 0.19) * 0.08);
  };
  // 沼澤：小圓拼成大片，避開土埂
  const surfaces: Surface[] = [];
  for (let y = 2; y < layout.height; y += 4.5) {
    for (let x = 2; x < layout.width; x += 4.5) {
      const p = { x: round(x + (rand() - 0.5) * 1.5, 1), y: round(y + (rand() - 0.5) * 1.5, 1) };
      if (!bogs.some((b) => dist(p, b.at) < b.r) || nearDyke(p) < dykeWidth / 2 + 3) continue;
      surfaces.push({ kind: 'swamp', x: p.x, y: p.y, r: 3.4 });
    }
  }
  for (const pool of pools) {
    surfaces.push({ kind: 'shallows', x: pool.at.x, y: pool.at.y, r: pool.r + 2.5, look: 'swamp' });
    surfaces.push({ kind: 'deep', x: pool.at.x, y: pool.at.y, r: pool.r });
  }
  const key = nearKey(layout, 6);
  // 蘆葦（草叢）和乾地上的稀疏樹
  const foliage: Foliage[] = [
    { x: 40, y: 32, r: 4, density: 0.85, kind: 'bushes' },
    { x: 66, y: 44, r: 4, density: 0.85, kind: 'bushes' },
    { x: 60, y: 86, r: 4, density: 0.85, kind: 'bushes' },
    ...sow(rand, layout, 9, (p) => nearDyke(p) < dykeWidth || key(p) || pools.some((q) => dist(p, q.at) < q.r + 4) || rand() < 0.55, (p) =>
      rand() < 0.5 ? { x: p.x, y: p.y, r: round(2 + rand() * 1.5, 1), density: 0.6, kind: 'bushes' } : trees(rand, 2.4, 3.6, [0.4, 0.65])(p),
    ),
  ];
  return { ground, obstacles: [], foliage, surfaces, scenery: [] };
}

function escort(layout: LevelLayout): Terrain {
  const rand = seeded(606);
  const { road, roadWidth, village, woods } = ESCORT;
  const ground = (x: number, y: number): number => round(0.9 + Math.sin(x * 0.07) * 0.3 + Math.cos(y * 0.12 + x * 0.03) * 0.2);
  const onRoad = (p: Vec2): boolean => toPath(p, road) < roadWidth / 2 + 2;
  const key = nearKey(layout, 6);
  const foliage = woods.flatMap((w) =>
    sow(rand, layout, 5, (p) => dist(p, w.at) > w.r || onRoad(p) || key(p), trees(rand, 2.4, 3.6, [0.55, 0.85])),
  );
  const obstacles: Obstacle[] = [
    ...village.map((h) => block(ground, h.x, h.y, h.w, h.h, 3, 'hut')),
    // 田邊的籬笆
    block(ground, 30, 14, 14, 0.4, 1, 'fence'),
    block(ground, 32, 66, 16, 0.4, 1, 'fence'),
    block(ground, 84, 54, 0.4, 10, 1, 'fence'),
    ...rocks(rand, ground, layout, 8, (p) => onRoad(p) || key(p) || woods.some((w) => dist(p, w.at) < w.r + 2)),
  ];
  // 東邊的渡口：一條淺河
  const surfaces: Surface[] = [{ kind: 'shallows', path: [[127, 0], [127, layout.height]], width: 5, look: 'river' }];
  return { ground, obstacles, foliage, surfaces, scenery: [] };
}

function night(layout: LevelLayout): Terrain {
  const rand = seeded(707);
  const { camp, tents, fires } = NIGHT;
  const ground = (x: number, y: number): number => round(1 + Math.sin(x * 0.16) * 0.25 + Math.cos(y * 0.14) * 0.2);
  const key = nearKey(layout, 6);
  const foliage = sow(rand, layout, 6, (p) => dist(p, camp.at) < camp.r + 6 || key(p) || rand() < 0.2, trees(rand, 2.8, 4.2, [0.55, 0.85]));
  const obstacles: Obstacle[] = [
    ...tents.map((t) => block(ground, t.x, t.y, t.w, t.h, 2, 'hut')),
    ...rocks(rand, ground, layout, 8, (p) => dist(p, camp.at) < camp.r + 3 || key(p)),
  ];
  const scenery: Scenery[] = fires.map((f) => ({ kind: 'fire', x: f.x, y: f.y, r: 0.7 }));
  return { ground, obstacles, foliage, surfaces: [], scenery };
}

const BUILDERS: Readonly<Record<EncounterId, (layout: LevelLayout) => Terrain>> = { forest, bridge, bandits, hold, swamp, escort, night };

const NAMES: Readonly<Record<EncounterId, string>> = {
  forest: '林中突破',
  bridge: '橋上包夾',
  bandits: '盜賊攔路',
  hold: '霧中守點',
  swamp: '沼澤行軍',
  escort: '護送平民',
  night: '營地夜襲',
};

// ───────────── 產生、檢查、寫檔 ─────────────

function build(id: EncounterId): MapData {
  const layout = ENCOUNTER_LAYOUTS[id];
  const t = BUILDERS[id](layout);
  const heights: number[] = [];
  for (let y = 0; y <= layout.height; y++) for (let x = 0; x <= layout.width; x++) heights.push(t.ground(x, y));
  const map = parseMap({
    version: MAP_VERSION,
    id: `enc-${id}`,
    name: NAMES[id],
    width: layout.width,
    height: layout.height,
    heights,
    obstacles: t.obstacles,
    foliage: t.foliage,
    surfaces: t.surfaces,
    scenery: t.scenery,
  });
  // 檢查：所有重要位置都在起點那一塊走得到的地方
  const surface = new SurfaceMap(map.surfaces, map.width, map.height);
  const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, surface.hasDeep ? (x, y) => surface.isDeep(x, y) : null);
  const start = layout.start.center;
  const home = grid.componentAt(start.x, start.y);
  if (home < 0) throw new Error(`${id}：起點走不到`);
  for (const p of keyPoints(layout)) if (!grid.nearestOpen(p, home, 2)) throw new Error(`${id}：走不到 (${p.x}, ${p.y})`);
  return map;
}

function write(map: MapData): void {
  const rows: string[] = [];
  const row = map.width + 1;
  for (let y = 0; y <= map.height; y++) rows.push('    ' + map.heights.slice(y * row, (y + 1) * row).join(','));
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
    `  "scenery": ${list(map.scenery)}`,
    `  "heights": [\n${rows.join(',\n')}\n  ]`,
  ];
  writeFileSync(fileURLToPath(new URL(`../src/sim/data/maps/${map.id}.json`, import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
  console.log(`${map.id} ${map.name}：${map.width}×${map.height} m，障礙物 ${map.obstacles.length}、植被 ${map.foliage.length}、地表 ${map.surfaces.length}`);
}

for (const id of ENCOUNTER_IDS) write(build(id));
