import type { RoutTendency } from '../../sim/data/bands';
import type { UnitKind } from '../../sim/data/units';
import type { HeroId } from './heroes';

/** 一名隊員：兵種和潰散傾向 */
export interface BandMemberDef {
  readonly kind: UnitKind;
  readonly rout: RoutTendency;
}

/**
 * 一個分組：英雄隊長帶著幾名隊員。
 * 小兵不能當隊長（設計師在 2026-12-06 決定）；隊長的技能和數值都用英雄自己的。
 */
export interface BandDef {
  readonly captain: HeroId;
  readonly members: readonly BandMemberDef[];
}

/** 分組試驗的固定編組【暫定】（SPEC §17.1）；三種潰散傾向都有人 */
export const TRIAL_BANDS: readonly BandDef[] = [
  {
    // 小兵不能當隊長之後，各組改由兵種相近的英雄帶領【暫定】
    captain: 'pure',
    members: [
      { kind: 'guard', rout: 'join' },
      { kind: 'polearm', rout: 'home' },
      { kind: 'polearm', rout: 'scatter' },
      { kind: 'archer', rout: 'join' },
      // 大劍士（設計師在 2026-12-05 要求加入戰鬥）：試驗時先放在第 1 組【暫定】
      { kind: 'greatsword', rout: 'join' },
    ],
  },
  {
    captain: 'champion',
    members: [
      { kind: 'skirmisher', rout: 'scatter' },
      { kind: 'archer', rout: 'home' },
      { kind: 'archer', rout: 'join' },
      { kind: 'grenadier', rout: 'scatter' },
    ],
  },
  // 第 3 組（設計師在 2026-12-06 要求分組可以更多、加入民兵）：老騎士帶民兵【暫定】；民兵一定亂逃
  {
    captain: 'elder',
    members: [
      { kind: 'militia', rout: 'scatter' },
      { kind: 'militia', rout: 'scatter' },
      { kind: 'militia', rout: 'scatter' },
    ],
  },
];

/** 城鎮建築樣品（SPEC §3.9）：第一關的編組，首席騎士帶盾衛、長柄手和兩名弓手【暫定】 */
export const TOWN_SAMPLE_BANDS: readonly BandDef[] = [
  {
    captain: 'champion',
    members: [
      { kind: 'guard', rout: 'join' },
      { kind: 'polearm', rout: 'home' },
      { kind: 'archer', rout: 'join' },
      { kind: 'archer', rout: 'scatter' },
    ],
  },
];
