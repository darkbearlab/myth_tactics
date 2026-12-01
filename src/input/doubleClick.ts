import type { ScreenPoint } from './controls';
import { DOUBLE_CLICK_MS, DOUBLE_CLICK_PIXELS } from './keys';

/**
 * 判斷連續點擊。只看時間和位置，不看點到什麼：
 * 第一下會改變選取和面板內容，第二下不一定會點到同一個東西。
 */
export class DoubleClick {
  private last: { readonly p: ScreenPoint; readonly time: number } | null = null;

  /** time 是毫秒；第二下之後只要繼續連點，也算雙擊 */
  hit(p: ScreenPoint, time: number): boolean {
    const prev = this.last;
    this.last = { p, time };
    return (
      prev !== null &&
      time - prev.time <= DOUBLE_CLICK_MS &&
      Math.hypot(p.x - prev.p.x, p.y - prev.p.y) <= DOUBLE_CLICK_PIXELS
    );
  }

  clear(): void {
    this.last = null;
  }
}
