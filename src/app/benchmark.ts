import { BENCHMARK } from './config';
import type { Summary } from './stats';
import { summarize } from './stats';

export type BenchmarkPhase = 'warmup' | 'running' | 'done';

export interface BenchmarkResult {
  readonly frame: Summary;
  readonly cpu: Summary;
  readonly sim: Summary;
  readonly averageFps: number;
  readonly fpsPass: boolean;
  readonly p95Pass: boolean;
}

/** 收集一次畫面效能測試的資料；時間由外部傳入，所以可以自動測試 */
export class BenchmarkRun {
  private elapsedMs = 0;
  private readonly frames: number[] = [];
  private readonly cpu: number[] = [];
  private readonly sim: number[] = [];

  get phase(): BenchmarkPhase {
    if (this.elapsedMs < BENCHMARK.warmupSeconds * 1000) return 'warmup';
    return this.elapsedMs < (BENCHMARK.warmupSeconds + BENCHMARK.measureSeconds) * 1000 ? 'running' : 'done';
  }

  /** 這個階段還剩幾秒 */
  get secondsLeft(): number {
    const end = this.phase === 'warmup' ? BENCHMARK.warmupSeconds : BENCHMARK.warmupSeconds + BENCHMARK.measureSeconds;
    return Math.max(0, Math.ceil(end - this.elapsedMs / 1000));
  }

  /** 加入一幀：距離上一幀的時間、這一幀的 CPU 耗時，以及這一幀每一拍的 sim 耗時 */
  add(frameMs: number, cpuMs: number, simMs: readonly number[]): void {
    const measuring = this.phase === 'running';
    this.elapsedMs += frameMs;
    if (!measuring) return;
    this.frames.push(frameMs);
    this.cpu.push(cpuMs);
    this.sim.push(...simMs);
  }

  result(): BenchmarkResult {
    const frame = summarize(this.frames);
    const averageFps = frame.avg > 0 ? 1000 / frame.avg : 0;
    return {
      frame,
      cpu: summarize(this.cpu),
      sim: summarize(this.sim),
      averageFps,
      // 直接使用原始數字判斷，不先四捨五入
      fpsPass: averageFps >= BENCHMARK.minAverageFps,
      p95Pass: frame.count > 0 && frame.p95 <= BENCHMARK.maxP95FrameMs,
    };
  }
}
