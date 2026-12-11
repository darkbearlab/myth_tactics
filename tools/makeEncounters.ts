/**
 * 產生遭遇戰的七張地圖：npm run map:encounters（SPEC §24）
 * 地形依 src/sim/data/encounters.ts 的幾何資料產生；植被和岩石用固定種子的亂數擺放，每次產生的結果相同。
 * 寫入前檢查：起點、每組的起點、敵人、腳本生成的位置、物件和目標區域都在同一塊走得到的地方。
 */
import type { EncounterId } from '../src/sim/data/encounters';
import { BANDIT_ROAD, BRIDGE, ENCOUNTER_IDS, ENCOUNTER_LAYOUTS, ESCORT, FOREST, HOLD, NIGHT, SWAMP } from '../src/sim/data/encounters';
import type { LevelLayout } from '../src/sim/data/levelLayouts';
import type { Vec2 } from '../src/sim/math';
import type { Foliage, Obstacle, Scenery, Surface } from '../src/sim/terrain/mapData';
import type { Terrain } from './mapKit';
import { block, buildMap, dist, nearKey, rocks, round, seeded, sow, toPath, trees, writeMap } from './mapKit';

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
    // 村裡的水井和田邊的乾草堆
    ...[block(ground, 15, 30, 1.6, 1.6, 2.2, 'well'), block(ground, 34, 8, 2.5, 2.5, 2, 'haystack'), block(ground, 40, 69.5, 2.2, 2.2, 1.8, 'haystack')].filter(
      (o) => !key({ x: o.x + o.w / 2, y: o.y + o.h / 2 }),
    ),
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
    ...tents.map((t) => block(ground, t.x, t.y, t.w, t.h, 2, 'tent')),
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

for (const id of ENCOUNTER_IDS) {
  const layout = ENCOUNTER_LAYOUTS[id];
  writeMap(buildMap(`enc-${id}`, NAMES[id], [layout], BUILDERS[id](layout)));
}
