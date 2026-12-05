import type { RoutTendency } from '../../sim/data/bands';
import type { UnitKind } from '../../sim/data/units';
import type { SkillId } from '../../sim/data/skills';

/** 一名隊員：兵種和潰散傾向 */
export interface BandMemberDef {
  readonly kind: UnitKind;
  readonly rout: RoutTendency;
}

/** 一個分組：有兵種的隊長，帶著幾名隊員 */
export interface BandDef {
  readonly captain: UnitKind;
  /** 隊長裝的主動技能（SPEC §17.5）；之後戰役中可以換，換招只要改這個欄位 */
  readonly skill?: SkillId;
  readonly members: readonly BandMemberDef[];
}

/**
 * 隊長是同兵種的強化版【暫定】（設計師在 2026-12-02 要求加強；2026-12-05 再加強成生命 ×3、傷害 ×1.5）：
 * 生命乘上 hp、失衡門檻加上 poise、近戰和射擊傷害乘上 damage、命中率加上 accuracy、近戰防禦加上 defense
 */
export const CAPTAIN_BOOST = { hp: 3, poise: 2, damage: 1.5, accuracy: 0.1, defense: 0.1 } as const;

/** 分組試驗的固定編組【暫定】（SPEC §17.1）；三種潰散傾向都有人 */
export const TRIAL_BANDS: readonly BandDef[] = [
  {
    captain: 'guard',
    skill: 'fury',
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
    captain: 'skirmisher',
    skill: 'fury',
    members: [
      { kind: 'skirmisher', rout: 'scatter' },
      { kind: 'archer', rout: 'home' },
      { kind: 'archer', rout: 'join' },
      { kind: 'grenadier', rout: 'scatter' },
    ],
  },
  // 第 3 組（設計師在 2026-12-06 要求分組可以更多、加入民兵）：長柄手隊長帶民兵【暫定】；民兵一定亂逃
  {
    captain: 'polearm',
    skill: 'fury',
    members: [
      { kind: 'militia', rout: 'scatter' },
      { kind: 'militia', rout: 'scatter' },
      { kind: 'militia', rout: 'scatter' },
    ],
  },
];
