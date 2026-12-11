/**
 * 地圖資料格式（SPEC §3.1）。
 * 第 2 版有高度和障礙物；第 3 版加入障礙物種類和植被（SPEC §3.7）；第 4 版加入地表（SPEC §3.8）；
 * 第 5 版加入城鎮建築的種類和佈景（SPEC §3.9）。
 * 舊版仍可讀取：沒有的欄位當成空的。
 */
export const MAP_VERSION = 5;
const OLDEST_VERSION = 2;

/** 實心障礙物的種類；規則只看高度，種類決定外觀 */
/** house 石屋、timber 木骨架屋、ruin 燒毀的殘牆、tower 塔、cityWall 城牆、keep 城堡主塔、barricade 路障（SPEC §3.9） */
/** thicket 是走不過去、也看不穿的密林（SPEC §22.12） */
/** 種類只決定外觀和介面的名字；規則一律看長方體（墓碑、帳篷、水井、乾草堆見 SPEC §10.5） */
export type ObstacleKind = 'rock' | 'hut' | 'wall' | 'house' | 'timber' | 'ruin' | 'tower' | 'cityWall' | 'keep' | 'barricade' | 'palisade' | 'fence' | 'thicket' | 'grave' | 'tent' | 'well' | 'haystack';
export const OBSTACLE_KINDS: readonly ObstacleKind[] = ['rock', 'hut', 'wall', 'house', 'timber', 'ruin', 'tower', 'cityWall', 'keep', 'barricade', 'palisade', 'fence', 'thicket', 'grave', 'tent', 'well', 'haystack'];

/**
 * 佈景：只有外觀，不擋路、不擋視線，規則完全不讀（SPEC §3.9）。
 * fire 是場景裡一直在燒的火（中心和半徑）；arch 是城門通道上方的拱門（範圍和底、頂高度），人從下面走過。
 */
export type Scenery =
  | { readonly kind: 'fire'; readonly x: number; readonly y: number; readonly r: number }
  | { readonly kind: 'arch'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly bottom: number; readonly top: number };

/** 植被的外觀；規則只看濃密程度 */
export type FoliageKind = 'trees' | 'bushes';
export const FOLIAGE_KINDS: readonly FoliageKind[] = ['trees', 'bushes'];

/** 一叢植被：圓形，可以穿過，會遮蔽視線（SPEC §3.7） */
export interface Foliage {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** 濃密程度（0～1） */
  readonly density: number;
  readonly kind: FoliageKind;
}

/** 地圖允許的高度範圍（公尺）【暫定】 */
export const MAP_HEIGHT_RANGE = { min: 0, max: 8 } as const;

/** 長方體障礙物。P2 的障礙物都會擋路；視線和投射物的規則在 P3 加入。 */
export interface Obstacle {
  /** 西南角的位置 */
  readonly x: number;
  readonly y: number;
  /** 東西向和南北向的長度 */
  readonly w: number;
  readonly h: number;
  /** 底部和頂部的高度 */
  readonly bottom: number;
  readonly top: number;
  /** 沒有填的是岩石（測試用的障礙物） */
  readonly kind?: ObstacleKind;
}

/**
 * 地表種類（SPEC §3.8）：淺灘可以正常通過，只是外觀不同；深水不能進入；橋蓋在深水上，可以正常通過
 */
export type SurfaceKind = 'swamp' | 'river' | 'shallows' | 'deep' | 'bridge';
export const SURFACE_KINDS: readonly SurfaceKind[] = ['swamp', 'river', 'shallows', 'deep', 'bridge'];

/**
 * 外觀：淺灘用 look 決定看起來像河流還是沼澤。
 * rubble 是瓦礫堆（設計師在 2026-12-06 要求）：規則和沼澤完全一樣，只能用在 swamp，外觀是碎石和焦木。
 */
export type SurfaceLook = 'river' | 'swamp' | 'rubble';
export const SURFACE_LOOKS: readonly SurfaceLook[] = ['river', 'swamp', 'rubble'];

/** 一塊地表：圓形，或有寬度的折線 */
export type Surface =
  | { readonly kind: SurfaceKind; readonly x: number; readonly y: number; readonly r: number; readonly look?: SurfaceLook }
  | { readonly kind: SurfaceKind; readonly path: readonly (readonly [number, number])[]; readonly width: number; readonly look?: SurfaceLook };

export interface MapData {
  readonly version: number;
  readonly id: string;
  readonly name: string;
  /** 東西向長度（公尺，整數） */
  readonly width: number;
  /** 南北向長度（公尺，整數） */
  readonly height: number;
  /** 高度點：由南到北逐列排列，每列由西到東，共 (width + 1) × (height + 1) 個 */
  readonly heights: readonly number[];
  readonly obstacles: readonly Obstacle[];
  readonly foliage: readonly Foliage[];
  /** 後面的蓋過前面的 */
  readonly surfaces: readonly Surface[];
  /** 沒有填的當成空的 */
  readonly scenery: readonly Scenery[];
}

export type MapErrorCode =
  | 'notObject'
  | 'badVersion'
  | 'badId'
  | 'badName'
  | 'badSize'
  | 'badHeightCount'
  | 'badHeight'
  | 'badObstacle'
  | 'badFoliage'
  | 'badSurface'
  | 'badScenery';

/** 地圖資料有錯。只帶代碼和數值，顯示文字由介面決定。 */
export class MapDataError extends Error {
  constructor(
    readonly code: MapErrorCode,
    readonly detail: Readonly<Record<string, number>> = {},
  ) {
    super(`${code} ${JSON.stringify(detail)}`);
    this.name = 'MapDataError';
  }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseObstacle(raw: unknown, index: number, width: number, height: number): Obstacle {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const { x, y, w, h, bottom, top } = o;
  const kind = o.kind === undefined ? 'rock' : OBSTACLE_KINDS.find((k) => k === o.kind);
  const valid =
    isNumber(x) && isNumber(y) && isNumber(w) && isNumber(h) && isNumber(bottom) && isNumber(top) && kind !== undefined &&
    w > 0 && h > 0 && top > bottom && x >= 0 && y >= 0 && x + w <= width && y + h <= height;
  if (!valid) throw new MapDataError('badObstacle', { index });
  return { x, y, w, h, bottom, top, kind };
}

function parseFoliage(raw: unknown, index: number, width: number, height: number): Foliage {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const { x, y, r, density } = o;
  const kind = FOLIAGE_KINDS.find((k) => k === o.kind);
  const valid =
    isNumber(x) && isNumber(y) && isNumber(r) && isNumber(density) && kind !== undefined &&
    r > 0 && density > 0 && density <= 1 && x >= 0 && y >= 0 && x <= width && y <= height;
  if (!valid) throw new MapDataError('badFoliage', { index });
  return { x, y, r, density, kind };
}

function parseScenery(raw: unknown, index: number, width: number, height: number): Scenery {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const { x, y } = o;
  const inside = isNumber(x) && isNumber(y) && x >= 0 && y >= 0 && x <= width && y <= height;
  if (o.kind === 'fire' && inside && isNumber(o.r) && o.r > 0) return { kind: 'fire', x, y, r: o.r };
  const { w, h, bottom, top } = o;
  if (o.kind === 'arch' && inside && isNumber(w) && isNumber(h) && isNumber(bottom) && isNumber(top) && w > 0 && h > 0 && top > bottom) {
    return { kind: 'arch', x, y, w, h, bottom, top };
  }
  throw new MapDataError('badScenery', { index });
}

function parseSurface(raw: unknown, index: number): Surface {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const kind = SURFACE_KINDS.find((k) => k === o.kind);
  const look = o.look === undefined ? undefined : SURFACE_LOOKS.find((k) => k === o.look);
  const bad = (): never => {
    throw new MapDataError('badSurface', { index });
  };
  if (!kind || (o.look !== undefined && !look) || (look === 'rubble' && kind !== 'swamp')) bad();
  const extra = look ? { look } : {};
  if (Array.isArray(o.path)) {
    const points = (o.path as unknown[]).map((p) => (Array.isArray(p) && p.length === 2 && isNumber(p[0]) && isNumber(p[1]) ? ([p[0], p[1]] as const) : bad()));
    if (points.length < 2 || !isNumber(o.width) || o.width <= 0) bad();
    return { kind: kind!, path: points, width: o.width as number, ...extra };
  }
  if (!isNumber(o.x) || !isNumber(o.y) || !isNumber(o.r) || o.r <= 0) bad();
  return { kind: kind!, x: o.x as number, y: o.y as number, r: o.r as number, ...extra };
}

const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** 檢查並取出地圖資料；有錯就丟出 MapDataError，不會自動修正 */
export function parseMap(raw: unknown): MapData {
  if (typeof raw !== 'object' || raw === null) throw new MapDataError('notObject');
  const m = raw as Record<string, unknown>;
  if (typeof m.version !== 'number' || m.version < OLDEST_VERSION || m.version > MAP_VERSION) {
    throw new MapDataError('badVersion', { expected: MAP_VERSION });
  }
  if (typeof m.id !== 'string' || m.id === '') throw new MapDataError('badId');
  if (typeof m.name !== 'string' || m.name === '') throw new MapDataError('badName');
  if (!isSize(m.width) || !isSize(m.height)) throw new MapDataError('badSize');
  const expected = (m.width + 1) * (m.height + 1);
  if (!Array.isArray(m.heights) || m.heights.length !== expected) {
    throw new MapDataError('badHeightCount', { expected, actual: Array.isArray(m.heights) ? m.heights.length : 0 });
  }
  const heights = m.heights as unknown[];
  const checked: number[] = [];
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (typeof h !== 'number' || !Number.isFinite(h) || h < MAP_HEIGHT_RANGE.min || h > MAP_HEIGHT_RANGE.max) {
      throw new MapDataError('badHeight', { index: i });
    }
    checked.push(h);
  }
  if (!Array.isArray(m.obstacles)) throw new MapDataError('badObstacle', { index: -1 });
  const { width, height } = m;
  const obstacles = Array.from(m.obstacles as unknown[], (o, i) => parseObstacle(o, i, width, height));
  // 第 2 版沒有植被
  if (m.version >= 3 && !Array.isArray(m.foliage)) throw new MapDataError('badFoliage', { index: -1 });
  const foliage = Array.from((m.foliage ?? []) as unknown[], (f, i) => parseFoliage(f, i, width, height));
  // 第 4 版才有地表
  if (m.version >= 4 && !Array.isArray(m.surfaces)) throw new MapDataError('badSurface', { index: -1 });
  const surfaces = Array.from((m.surfaces ?? []) as unknown[], (s, i) => parseSurface(s, i));
  if (m.scenery !== undefined && !Array.isArray(m.scenery)) throw new MapDataError('badScenery', { index: -1 });
  const scenery = Array.from((m.scenery ?? []) as unknown[], (s, i) => parseScenery(s, i, width, height));
  return { version: m.version, id: m.id, name: m.name, width, height, heights: checked, obstacles, foliage, surfaces, scenery };
}
