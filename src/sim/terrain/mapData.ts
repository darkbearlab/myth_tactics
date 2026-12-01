/**
 * 地圖資料格式（SPEC §3.1）。
 * 第 2 版有高度和障礙物；地表、部署區和增援位置在 P4 加入，到時提高版本號。
 */
export const MAP_VERSION = 2;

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
}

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
}

export type MapErrorCode = 'notObject' | 'badVersion' | 'badId' | 'badName' | 'badSize' | 'badHeightCount' | 'badHeight' | 'badObstacle';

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
  const valid =
    isNumber(x) && isNumber(y) && isNumber(w) && isNumber(h) && isNumber(bottom) && isNumber(top) &&
    w > 0 && h > 0 && top > bottom && x >= 0 && y >= 0 && x + w <= width && y + h <= height;
  if (!valid) throw new MapDataError('badObstacle', { index });
  return { x, y, w, h, bottom, top };
}

const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** 檢查並取出地圖資料；有錯就丟出 MapDataError，不會自動修正 */
export function parseMap(raw: unknown): MapData {
  if (typeof raw !== 'object' || raw === null) throw new MapDataError('notObject');
  const m = raw as Record<string, unknown>;
  if (m.version !== MAP_VERSION) throw new MapDataError('badVersion', { expected: MAP_VERSION });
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
  return { version: m.version, id: m.id, name: m.name, width, height, heights: checked, obstacles };
}
