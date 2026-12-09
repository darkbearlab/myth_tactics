/**
 * 地圖工具共用的小工具（遭遇戰、騎士的系列關卡）：固定種子的亂數、植被、障礙物，以及產生、檢查、寫檔。
 * 只在地圖工具裡用，不進遊戲。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LevelLayout } from '../src/sim/data/levelLayouts';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { withBridges } from '../src/sim/terrain/bridges';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Foliage, MapData, Obstacle, ObstacleKind, Scenery, Surface } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';
import { SurfaceMap } from '../src/sim/terrain/surface';

// ───────────── 小工具 ─────────────

/** 固定種子的亂數（mulberry32）；只在地圖工具裡用 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;

export function toSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** 點到折線的距離 */
export function toPath(p: Vec2, path: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) best = Math.min(best, toSegment(p, path[i - 1]!, path[i]!));
  return best;
}

export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export interface Terrain {
  readonly ground: (x: number, y: number) => number;
  readonly obstacles: Obstacle[];
  readonly foliage: Foliage[];
  readonly surfaces: Surface[];
  readonly scenery: Scenery[];
}

/** 在格點上加一點亂數擺植被；skip 回傳 true 的地方不放 */
export function sow(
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

export const trees = (rand: () => number, min: number, max: number, density: [number, number]) => (p: Vec2): Foliage => ({
  x: p.x,
  y: p.y,
  r: round(min + rand() * (max - min), 1),
  density: round(density[0] + rand() * (density[1] - density[0])),
  kind: 'trees',
});

/** 長方體障礙物：頂部比範圍內最高的地面再高 rise */
export function block(ground: Terrain['ground'], x: number, y: number, w: number, h: number, rise: number, kind: ObstacleKind): Obstacle {
  let top = 0;
  for (let px = x; px <= x + w; px += 1) for (const py of [y, y + h / 2, y + h]) top = Math.max(top, ground(px, py));
  return { x: round(x, 1), y: round(y, 1), w: round(w, 1), h: round(h, 1), bottom: 0, top: round(top + rise, 1), kind };
}

/** 散落的岩石 */
export function rocks(rand: () => number, ground: Terrain['ground'], layout: LevelLayout, n: number, skip: (p: Vec2) => boolean): Obstacle[] {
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
export function keyPoints(layout: LevelLayout): Vec2[] {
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

export const nearKey = (layout: LevelLayout, r: number) => {
  const points = keyPoints(layout);
  return (p: Vec2): boolean => points.some((q) => dist(p, q) < r);
};

// ───────────── 產生、檢查、寫檔 ─────────────

/** 依地形產生地圖，並檢查所有重要位置都在起點那一塊走得到的地方；extra 是其他也要走得到的位置 */
export function buildMap(id: string, name: string, layouts: readonly LevelLayout[], t: Terrain): MapData {
  const layout = layouts[0]!;
  const heights: number[] = [];
  for (let y = 0; y <= layout.height; y++) for (let x = 0; x <= layout.width; x++) heights.push(t.ground(x, y));
  const map = parseMap({
    version: MAP_VERSION,
    id,
    name,
    width: layout.width,
    height: layout.height,
    heights,
    obstacles: t.obstacles,
    foliage: t.foliage,
    surfaces: t.surfaces,
    scenery: t.scenery,
  });
  const surface = new SurfaceMap(map.surfaces, map.width, map.height);
  const grid = new NavGrid(withBridges(new Heightfield(map), map.surfaces), map.obstacles, MAX_BODY_RADIUS, surface.hasDeep ? (x, y) => surface.isDeep(x, y) : null);
  for (const l of layouts) {
    const start = l.start.center;
    const home = grid.componentAt(start.x, start.y);
    if (home < 0) throw new Error(`${id}：起點走不到`);
    for (const p of keyPoints(l)) if (!grid.nearestOpen(p, home, 2)) throw new Error(`${id}：走不到 (${p.x}, ${p.y})`);
  }
  return map;
}

export function writeMap(map: MapData): void {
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
