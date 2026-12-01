import { DT } from '../sim/constants';

/** 把實際經過的時間換成固定節拍（SPEC §2.2）。暫停和倍速只影響推進幾拍，不影響每拍長度。 */
export class FrameClock {
  paused = false;
  speed = 1;
  /** 因為太慢而捨棄的模擬時間（秒）；用來發現電腦跟不上 */
  droppedSeconds = 0;
  private acc = 0;

  constructor(private readonly maxStepsPerFrame: number) {}

  /** 經過 seconds 秒後，這一幀要推進幾拍 */
  advance(seconds: number): number {
    if (this.paused || seconds <= 0) return 0;
    this.acc += seconds * this.speed;
    // 加上極小的值，避免 1/30 累加的誤差少算一拍
    const wanted = Math.floor(this.acc / DT + 1e-9);
    const steps = Math.min(wanted, this.maxStepsPerFrame);
    this.acc = Math.max(0, this.acc - wanted * DT);
    this.droppedSeconds += (wanted - steps) * DT;
    return steps;
  }

  /** 前後兩拍之間的插值位置（0～1） */
  get alpha(): number {
    return Math.min(1, this.acc / DT);
  }

  reset(): void {
    this.acc = 0;
    this.droppedSeconds = 0;
  }
}
