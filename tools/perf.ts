/**
 * sim 效能測試：npm run perf
 * 50 對 50 持續移動，包含窄路和坡地。每次預熱 10 秒，再量 60 秒，共 3 次（SPEC §14）。
 * 每次都要達標；P2 還沒有近戰和射箭，所以不能代表完整戰鬥。
 */
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { createScenario } from '../src/app/p2Scenarios';
import { summarize } from '../src/app/stats';
import { TICK_RATE } from '../src/sim/constants';
import { PATHING } from '../src/sim/data/pathing';

const WARMUP_SECONDS = 10;
const MEASURE_SECONDS = 60;
const RUNS = 3;
const SEED = Number(process.argv[2] ?? 1);
const LIMIT = { avg: 4, p95: 8, max: 16 } as const;

console.log(`場景：P2 移動測試，50 對 50，種子 ${SEED}（沒有近戰和射箭）`);
console.log(`環境：${cpus()[0]?.model.trim() ?? '未知處理器'}，Node ${process.version}`);
const hashes = new Set<string>();
let failed = false;
for (let run = 1; run <= RUNS; run++) {
  const { battle, driver } = createScenario('stress', SEED);
  const samples: number[] = [];
  let moving = 0;
  for (let i = 0; i < (WARMUP_SECONDS + MEASURE_SECONDS) * TICK_RATE; i++) {
    const t = performance.now();
    for (const c of driver?.commands(battle) ?? []) battle.enqueue(c);
    battle.step();
    const cost = performance.now() - t;
    if (i < WARMUP_SECONDS * TICK_RATE) continue;
    samples.push(cost);
    for (const u of battle.units) if (u.pos !== u.prevPos) moving++;
  }
  hashes.add(battle.hash());
  const s = summarize(samples);
  const ok = s.avg <= LIMIT.avg && s.p95 <= LIMIT.p95 && s.max <= LIMIT.max;
  failed ||= !ok;
  const p = battle.pathStats;
  console.log(
    `第 ${run} 次：平均 ${s.avg.toFixed(3)} ms、95% ≤ ${s.p95.toFixed(3)} ms、最慢 ${s.max.toFixed(3)} ms → ${ok ? '通過' : '未通過'}` +
      `（${s.count} 拍，平均 ${(moving / s.count).toFixed(0)}／${battle.units.length} 人在移動）`,
  );
  console.log(
    `　尋路：請求 ${p.requested}（指令 ${p.reasons.order}、繞路 ${p.reasons.detour}、卡住 ${p.reasons.stuck}），` +
      `完成 ${p.completed}、失敗 ${p.failed}、取消 ${p.cancelled}；單拍最多搜尋 ${p.nodesMaxTick}／${PATHING.maxNodesPerTick} 格`,
  );
}
console.log(`標準：平均 ≤ ${LIMIT.avg} ms、95% ≤ ${LIMIT.p95} ms、最慢 ≤ ${LIMIT.max} ms`);
console.log(`最後的狀態雜湊：${[...hashes].join(', ')}（${hashes.size === 1 ? `${RUNS} 次相同` : '不一致！'}）`);
if (failed || hashes.size !== 1) process.exitCode = 1;
