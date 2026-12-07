import type { WorldBattle } from '../roster/data/worldMap';
import type { LevelDef } from '../sim/data/levels';
import { BAND_TRIAL } from '../sim/data/levels';

/**
 * 世界地圖原型的戰鬥（SPEC §23.5）：先共用分組試驗的地圖，只留下部分敵人，目標是打倒他們。
 * 哪些敵人、幾隊都是【暫定】；正式的地點會有自己的地圖和腳本。
 */
const fight = (squads: readonly string[]): LevelDef => ({
  ...BAND_TRIAL,
  enemies: BAND_TRIAL.enemies.filter((s) => squads.includes(s.id)),
  objectives: [{ type: 'defeat', squads }],
});

/** 遭遇戰有幾種敵人組合，依種子挑一種 */
const ENCOUNTERS: readonly LevelDef[] = [fight(['westCamp', 'innerPatrol']), fight(['southCamp']), fight(['westCamp', 'outerPatrol'])];

const EVENTS: Readonly<Record<Exclude<WorldBattle, 'encounter'>, LevelDef>> = {
  manor: fight(['westCamp', 'innerPatrol', 'southCamp']),
  ruins: fight(['westCamp', 'middleCamp']),
  ferry: fight(['southCamp', 'innerPatrol']),
  butcher: fight(['westCamp', 'middleCamp', 'outerPatrol']),
};

export function worldBattle(kind: WorldBattle, pick: number): LevelDef {
  if (kind === 'encounter') return ENCOUNTERS[Math.floor(pick * ENCOUNTERS.length) % ENCOUNTERS.length]!;
  return EVENTS[kind];
}
