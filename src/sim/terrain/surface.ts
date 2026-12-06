import { SURFACE_RULES } from '../data/surface';
import type { Surface, SurfaceKind, SurfaceLook } from './mapData';

const KINDS: readonly (SurfaceKind | null)[] = [null, 'swamp', 'river', 'shallows', 'deep', 'bridge'];

/** 點到線段的距離 */
function toSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-12)));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function covers(s: Surface, x: number, y: number): boolean {
  if ('r' in s) return Math.hypot(x - s.x, y - s.y) <= s.r;
  for (let i = 1; i < s.path.length; i++) {
    const [ax, ay] = s.path[i - 1]!;
    const [bx, by] = s.path[i]!;
    if (toSegment(x, y, ax, ay, bx, by) <= s.width / 2) return true;
  }
  return false;
}

/**
 * 地表查詢（SPEC §3.8）：預先算好每個 0.5 m 格子的種類，後面的形狀蓋過前面的。
 * 只依地圖資料決定，所以結果固定。
 */
export class SurfaceMap {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;

  constructor(
    readonly surfaces: readonly Surface[],
    width: number,
    height: number,
  ) {
    const cell = SURFACE_RULES.cell;
    this.cols = Math.ceil(width / cell);
    this.rows = Math.ceil(height / cell);
    this.cells = new Uint8Array(this.cols * this.rows);
    if (surfaces.length === 0) return;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = (c + 0.5) * cell;
        const y = (r + 0.5) * cell;
        for (const s of surfaces) if (covers(s, x, y)) this.cells[r * this.cols + c] = KINDS.indexOf(s.kind);
      }
    }
  }

  /** 這一點是不能進入的深水 */
  isDeep(x: number, y: number): boolean {
    return this.kindAt(x, y) === 'deep';
  }

  get hasDeep(): boolean {
    return this.surfaces.some((s) => s.kind === 'deep');
  }

  kindAt(x: number, y: number): SurfaceKind | null {
    const c = Math.floor(x / SURFACE_RULES.cell);
    const r = Math.floor(y / SURFACE_RULES.cell);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return null;
    return KINDS[this.cells[r * this.cols + c]!]!;
  }

  /** 外觀：淺灘看起來像河流或沼澤，只是顏色比較淺；underBridge 是 true 時，看橋下的地表 */
  lookAt(x: number, y: number, underBridge = false): { kind: SurfaceKind; look: SurfaceLook } | null {
    let found: Surface | null = null;
    for (const s of this.surfaces) if ((!underBridge || s.kind !== 'bridge') && covers(s, x, y)) found = s;
    if (!found) return null;
    return { kind: found.kind, look: found.look ?? (found.kind === 'swamp' ? 'swamp' : 'river') };
  }
}
