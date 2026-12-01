/** 種子亂數（mulberry32）。sim 的隨機一律從這裡取得。 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /** [0, 1) 的浮點數 */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** [min, max) 的浮點數 */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** 內部狀態；要放進狀態雜湊 */
  get state(): number {
    return this.s;
  }
}
