import type { UnitKind } from '../../sim/data/units';

/** 沒有填的兵種就是 0 人 */
export type Strength = Readonly<Partial<Record<UnitKind, number>>>;

/** 戰役開始時的全部兵力【暫定】 */
export const STARTING_FORCE: Strength = { guard: 7, polearm: 5, skirmisher: 3, archer: 5 };

/**
 * 進入每一關前補充的新兵【暫定】；第一關沒有。
 * 不管陣亡多少，補充人數都一樣，不會補滿。
 */
export const RECRUITS: readonly Strength[] = [
  {},
  { guard: 1, polearm: 1, grenadier: 2 },
  { guard: 1, sapper: 2, archer: 1 },
  { giant: 1, polearm: 1, skirmisher: 1, archer: 1 },
  { guard: 2, sapper: 1, grenadier: 1 },
];
