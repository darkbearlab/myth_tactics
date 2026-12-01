/**
 * 五關自動對戰：npm run autobattle -- [每關幾場]
 * 只用來找當機、違反規則、打不完和極端結果，不能代表真人難度，也不會用來調平衡。
 */
import { performance } from 'node:perf_hooks';
import { createLevelBattle } from '../src/app/levelBattle';
import { summarize } from '../src/app/stats';
import { deploy, newCampaign } from '../src/roster/roster';
import { LEVELS } from '../src/sim/data/levels';
import { checkBodies } from '../tests/helpers';

const RUNS = Number(process.argv[2] ?? 5);
const LIMIT_SECONDS = 1200;
let unfinished = 0;

LEVELS.forEach((level, i) => {
  const size = Object.values(level.strength).reduce((a, b) => a + b, 0);
  const foes = level.enemies.reduce((s, e) => s + Object.values(e.kinds).reduce((a, b) => a + b, 0), 0);
  let wins = 0;
  let stalled = 0;
  const seconds: number[] = [];
  const survivors: number[] = [];
  const costs: number[] = [];
  let arrows = 0;
  let friendlyHits = 0;
  let arrowHits = 0;
  for (let seed = 1; seed <= RUNS; seed++) {
    const deployment = deploy({ ...newCampaign(), levelIndex: i }, level.strength);
    const mission = level.id === 'mound' ? ({ type: 'defend', radius: 14 } as const) : ({ type: 'attack', delay: 3 } as const);
    const { battle } = createLevelBattle(level, deployment, seed, mission);
    while (!battle.outcome && battle.tick < LIMIT_SECONDS * 30) {
      const t = performance.now();
      const events = battle.step();
      costs.push(performance.now() - t);
      for (const e of events) {
        if (e.type === 'shot') arrows++;
        if (e.type === 'damage' && e.by === 'projectile') {
          arrowHits++;
          if (e.friendly) friendlyHits++;
        }
      }
      if (battle.tick % 5 === 0) checkBodies(battle);
    }
    if (!battle.outcome) stalled++;
    if (battle.outcome === 'victory') wins++;
    seconds.push(battle.tick / 30);
    survivors.push(battle.units.filter((u) => u.team === 'player').length);
  }
  unfinished += stalled;
  const t = summarize(seconds);
  const c = summarize(costs);
  console.log(
    `第 ${i + 1} 關 ${level.id}（${size} 對 ${foes}）：勝 ${wins}／${RUNS}，打不完 ${stalled}，` +
      `平均 ${t.avg.toFixed(0)} 秒、最久 ${t.max.toFixed(0)} 秒，平均生還 ${(survivors.reduce((a, b) => a + b, 0) / RUNS).toFixed(1)}`,
  );
  console.log(
    `　箭 ${arrows} 支、命中 ${arrowHits}、其中誤傷 ${friendlyHits}；` +
      `sim 平均 ${c.avg.toFixed(2)}、95% ≤ ${c.p95.toFixed(2)}、最慢 ${c.max.toFixed(1)} ms`,
  );
});
if (unfinished > 0) process.exitCode = 1;
