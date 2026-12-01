import type { UnitState } from './unit';

const SIZE = 2;

/**
 * 快速查詢附近的單位。每拍開始時重建一次；同一拍內單位會小幅移動，
 * 所以查詢範圍要多加 MARGIN，再由呼叫者用目前位置計算實際距離。
 */
export class SpatialIndex {
  /** 兩個單位一拍內合計最多移動的距離，再多留一點（公尺） */
  static readonly MARGIN = 1.1;
  private readonly cells = new Map<number, UnitState[]>();

  private key(cx: number, cy: number): number {
    return (cy + 8) * 4096 + cx + 8;
  }

  /** units 要依編號排序 */
  rebuild(units: readonly UnitState[]): void {
    this.cells.clear();
    for (const u of units) {
      const k = this.key(Math.floor(u.pos.x / SIZE), Math.floor(u.pos.y / SIZE));
      const list = this.cells.get(k);
      if (list) list.push(u);
      else this.cells.set(k, [u]);
    }
  }

  /** 可能在範圍內的單位；順序固定 */
  near(x: number, y: number, r: number): UnitState[] {
    const reach = r + SpatialIndex.MARGIN;
    const x1 = Math.floor((x + reach) / SIZE);
    const y1 = Math.floor((y + reach) / SIZE);
    const out: UnitState[] = [];
    for (let cy = Math.floor((y - reach) / SIZE); cy <= y1; cy++) {
      for (let cx = Math.floor((x - reach) / SIZE); cx <= x1; cx++) {
        const list = this.cells.get(this.key(cx, cy));
        if (list) for (const u of list) out.push(u);
      }
    }
    return out;
  }
}
