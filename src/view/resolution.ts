import { DYNAMIC_RESOLUTION } from './viewConfig';

/**
 * 動態解析度：只看每幀實際花的時間，決定畫面倍率（1 是原本的解析度）。
 * 只影響畫面清晰度，不影響戰鬥。push 回傳 true 代表倍率改變了。
 */
export class ResolutionScaler {
  scale = 1;
  private readonly frames: number[] = [];
  private calm = 0;
  private wait: number = DYNAMIC_RESOLUTION.waitFrames;

  constructor(private readonly rules = DYNAMIC_RESOLUTION) {}

  push(ms: number): boolean {
    const R = this.rules;
    this.frames.push(ms);
    if (this.frames.length > R.window) this.frames.shift();
    if (this.frames.length < R.window) return false;
    const average = this.frames.reduce((a, b) => a + b, 0) / this.frames.length;
    if (average > R.slowMs && this.scale > R.min) {
      this.scale = Math.max(R.min, Math.round((this.scale - R.step) * 100) / 100);
      // 降過一次，之後要穩定更久才升回去，避免來回跳
      this.wait = Math.min(R.maxWaitFrames, this.wait * 2);
      this.reset();
      return true;
    }
    this.calm = average < R.fastMs ? this.calm + 1 : 0;
    if (this.calm >= this.wait && this.scale < 1) {
      this.scale = Math.min(1, Math.round((this.scale + R.step) * 100) / 100);
      this.reset();
      return true;
    }
    return false;
  }

  reset(): void {
    this.frames.length = 0;
    this.calm = 0;
  }
}
