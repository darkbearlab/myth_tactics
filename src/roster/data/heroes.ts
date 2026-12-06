import type { SkillId } from '../../sim/data/skills';
import type { UnitDef, UnitKind } from '../../sim/data/units';
import { UNIT_DEFS } from '../../sim/data/units';

/**
 * 英雄（設計師在 2026-12-06 同意；SPEC §19）。全部是【暫定】佔位值。
 * 英雄是獨一無二的人：captain 只當隊長，數值另外定，不再乘上隊長加成；
 * companion 是獨立的同行者，自己一組、不收隊員、不會潰散。
 * 名稱放在介面層（src/ui/text.ts），這裡只放代號和數值。
 */
export type HeroId = 'champion' | 'herbalist';

export interface HeroDef {
  readonly id: HeroId;
  /** 外觀和動作沿用的兵種 */
  readonly kind: UnitKind;
  readonly role: 'captain' | 'companion';
  readonly skill: SkillId;
  readonly def: UnitDef;
}

const skirmisher = UNIT_DEFS.skirmisher;

export const HEROES: Readonly<Record<HeroId, HeroDef>> = {
  /** 首席騎士：輕裝、出手極快、每一刀都讓對方失衡；身邊只有一名敵人時幾乎不會輸 */
  champion: {
    id: 'champion',
    kind: 'skirmisher',
    role: 'captain',
    skill: 'challenge',
    def: {
      ...skirmisher,
      tags: ['evade', 'duelist'],
      maxHp: 260,
      defense: 0.25,
      speed: 3.8,
      melee: { ...skirmisher.melee, accuracy: 1, damage: [16, 22], windup: 0.25, recovery: 0.35, stagger: 1 },
      poise: 3,
    },
  },
  /** 草藥婦：平民，幾乎不能打；會慢慢包紮受傷的我方 */
  herbalist: {
    id: 'herbalist',
    kind: 'herbalist',
    role: 'companion',
    skill: 'bandage',
    def: UNIT_DEFS.herbalist,
  },
};

export const HERO_IDS = Object.keys(HEROES) as HeroId[];

/** 草藥婦的被動「搶救」：每場勝利後，最多救回幾名陣亡的人（重傷但活下來）【暫定】 */
export const RESCUE_PER_BATTLE = 1;
