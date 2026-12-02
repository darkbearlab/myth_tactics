/**
 * 五關和分組試驗的自動對戰：npm run autobattle -- [每關幾場]
 * 只用來找當機、違反規則、打不完和極端結果，不能代表真人難度，也不會用來調平衡。
 * 使用「一路進攻」和「先處理警戒中的敵人」兩種打法，檢查敵人會不會分批應戰。
 */
import { performance } from 'node:perf_hooks';
import type { LevelBattle } from '../src/app/levelBattle';
import { countKinds, createBandBattle, createLevelBattle } from '../src/app/levelBattle';
import { summarize } from '../src/app/stats';
import { TRIAL_BANDS } from '../src/roster/data/bands';
import { deploy, standardCampaign } from '../src/roster/roster';
import type { LevelDef } from '../src/sim/data/levels';
import { BAND_TRIAL, LEVELS } from '../src/sim/data/levels';
import { checkBodies } from '../tests/helpers';
import type { PilotStyle } from './autopilot';
import { Autopilot } from './autopilot';

const RUNS = Number(process.argv[2] ?? 3);
const LIMIT_SECONDS = 1800;
const NAMES: Readonly<Record<PilotStyle, string>> = { rush: '一路進攻', careful: '逐批清除', hold: '遇敵堅守' };
let unfinished = 0;

const average = (list: readonly number[]): string => (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1);

interface Case {
  readonly title: string;
  readonly level: LevelDef;
  readonly mine: number;
  create(seed: number): LevelBattle;
}

const cases: Case[] = LEVELS.map((level, i) => {
  const deployment = deploy(standardCampaign(i));
  return { title: `第 ${i + 1} 關 ${level.id}`, level, mine: deployment.deployed.length, create: (seed) => createLevelBattle(level, deployment, seed) };
});
const bandSize = TRIAL_BANDS.reduce((n, b) => n + 1 + b.members.length, 0);
cases.push({ title: '分組試驗', level: BAND_TRIAL, mine: bandSize, create: (seed) => createBandBattle(BAND_TRIAL, TRIAL_BANDS, seed) });

for (const { title, level, mine, create } of cases) {
  const foes = level.enemies.reduce((s, e) => s + countKinds(e.kinds).length, 0);
  console.log(`${title}（${mine} 對 ${foes}，${level.width}×${level.height} m）`);
  for (const style of ['rush', 'careful', 'hold'] as const) {
    let wins = 0;
    let stalled = 0;
    const seconds: number[] = [];
    const survivors: number[] = [];
    const killed: number[] = [];
    const awake: number[] = [];
    const costs: number[] = [];
    for (let seed = 1; seed <= RUNS; seed++) {
      const { battle } = create(seed);
      const pilot = new Autopilot(style);
      let most = 0;
      while (!battle.outcome && battle.tick < LIMIT_SECONDS * 30) {
        for (const c of pilot.commands(battle)) battle.enqueue(c);
        const t = performance.now();
        battle.step();
        costs.push(performance.now() - t);
        if (battle.tick % 15 === 0) {
          checkBodies(battle);
          most = Math.max(most, battle.units.filter((u) => battle.awareness(u.id)?.alerted).length);
        }
      }
      if (!battle.outcome) stalled++;
      if (battle.outcome === 'victory') wins++;
      seconds.push(battle.tick / 30);
      survivors.push(battle.units.filter((u) => u.team === 'player').length);
      killed.push(foes - battle.units.filter((u) => u.team === 'enemy').length);
      awake.push(most);
    }
    unfinished += stalled;
    const c = summarize(costs);
    console.log(
      `　${NAMES[style]}：勝 ${wins}／${RUNS}，打不完 ${stalled}，平均 ${average(seconds)} 秒；` +
        `平均生還 ${average(survivors)}、打倒 ${average(killed)}、最多同時警戒 ${average(awake)} 人；` +
        `sim 平均 ${c.avg.toFixed(2)}、95% ≤ ${c.p95.toFixed(2)}、最慢 ${c.max.toFixed(1)} ms`,
    );
  }
}
if (unfinished > 0) process.exitCode = 1;
