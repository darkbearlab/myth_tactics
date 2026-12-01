export interface Summary {
  readonly count: number;
  readonly avg: number;
  readonly p95: number;
  readonly max: number;
}

/** 平均、第 95 百分位（最近序位法）和最大值 */
export function summarize(values: readonly number[]): Summary {
  if (values.length === 0) return { count: 0, avg: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.ceil(sorted.length * 0.95) - 1;
  return {
    count: sorted.length,
    avg: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    p95: sorted[at]!,
    max: sorted[sorted.length - 1]!,
  };
}

/** 只保留最近幾筆，給即時顯示使用 */
export class RollingSamples {
  private readonly values: number[] = [];

  constructor(private readonly size: number) {}

  push(v: number): void {
    this.values.push(v);
    if (this.values.length > this.size) this.values.shift();
  }

  summary(): Summary {
    return summarize(this.values);
  }

  clear(): void {
    this.values.length = 0;
  }
}
