import type { RoutTendency } from '../../sim/data/bands';
import type { UnitKind } from '../../sim/data/units';

/** 一名隊員：兵種和潰散傾向 */
export interface BandMemberDef {
  readonly kind: UnitKind;
  readonly rout: RoutTendency;
}

/** 一個分組：有兵種的隊長，帶著幾名隊員 */
export interface BandDef {
  readonly captain: UnitKind;
  readonly members: readonly BandMemberDef[];
}

/**
 * 隊長是同兵種的強化版【暫定】（設計師在 2026-12-02 要求加強）：
 * 生命乘上 hp、失衡門檻加上 poise、近戰和射擊傷害乘上 damage、命中率加上 accuracy、近戰防禦加上 defense
 */
export const CAPTAIN_BOOST = { hp: 2.5, poise: 2, damage: 1.3, accuracy: 0.1, defense: 0.1 } as const;

/** 分組試驗的固定編組【暫定】（SPEC §17.1）；三種潰散傾向都有人 */
export const TRIAL_BANDS: readonly BandDef[] = [
  {
    captain: 'guard',
    members: [
      { kind: 'guard', rout: 'join' },
      { kind: 'polearm', rout: 'home' },
      { kind: 'polearm', rout: 'scatter' },
      { kind: 'archer', rout: 'join' },
    ],
  },
  {
    captain: 'skirmisher',
    members: [
      { kind: 'skirmisher', rout: 'scatter' },
      { kind: 'archer', rout: 'home' },
      { kind: 'archer', rout: 'join' },
      { kind: 'grenadier', rout: 'scatter' },
    ],
  },
];
