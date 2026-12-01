/**
 * sim 效能測試：npm run perf
 * 每次預熱 10 秒，再量 60 秒，共 3 次（SPEC §14）。
 * P1 只有直線移動，結果只供參考；P2 起才使用正式場景驗收。
 */
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { createP1Battle, P1Patrol } from '../src/app/p1Scenario';
import { summarize } from '../src/app/stats';
import { TICK_RATE } from '../src/sim/constants';

const WARMUP_SECONDS = 10;
const MEASURE_SECONDS = 60;
const RUNS = 3;
const SEED = 1;

console.log(`場景：P1 巡走（只有直線移動，不代表完整戰鬥），種子 ${SEED}`);
console.log(`環境：${cpus()[0]?.model.trim() ?? '未知處理器'}，Node ${process.version}`);
const hashes = new Set<string>();
for (let run = 1; run <= RUNS; run++) {
  const battle = createP1Battle(SEED);
  const patrol = new P1Patrol();
  const samples: number[] = [];
  for (let i = 0; i < (WARMUP_SECONDS + MEASURE_SECONDS) * TICK_RATE; i++) {
    const t = performance.now();
    for (const c of patrol.commands(battle)) battle.enqueue(c);
    battle.step();
    const cost = performance.now() - t;
    if (i >= WARMUP_SECONDS * TICK_RATE) samples.push(cost);
  }
  hashes.add(battle.hash());
  const s = summarize(samples);
  console.log(`第 ${run} 次：平均 ${s.avg.toFixed(4)} ms、95% ≤ ${s.p95.toFixed(4)} ms、最慢 ${s.max.toFixed(4)} ms（${s.count} 拍，${battle.units.length} 個單位）`);
}
console.log(`最後的狀態雜湊：${[...hashes].join(', ')}（${hashes.size === 1 ? '三次相同' : '不一致！'}）`);
if (hashes.size !== 1) process.exitCode = 1;
