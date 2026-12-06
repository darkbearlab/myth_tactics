import type { SkillId } from '../../sim/data/skills';
import type { UnitKind } from '../../sim/data/units';
import type { HeroId } from './heroes';

/**
 * 戰役骨架的資料（設計師在 2026-12-06 同意；SPEC §18）。全部是【暫定】佔位值。
 * 關卡、旁白和地圖位置放在介面層（src/ui/story.ts），這裡只放規則和數字。
 */

/** 金幣和聲望；聲望也是一種貨幣 */
export interface Purse {
  readonly gold: number;
  readonly renown: number;
}

/** 徵兵的地方：難民營（便宜、大多是民兵）、酒館（金幣買一般兵）、高等兵（要花聲望） */
export type MarketSource = 'camp' | 'tavern' | 'elite';

export interface OfferDef {
  /** 在同一段整備內不重複 */
  readonly id: string;
  readonly source: MarketSource;
  readonly kind: UnitKind;
  readonly price: Purse;
  /** 這段整備最多能買幾個 */
  readonly stock: number;
}

/** 額外目標；目前只有「所有隊長生還」 */
export type BonusGoal = 'captainsAlive';

/** 戰場：介面層依這個代碼選地圖 */
export type StageField = 'trial' | 'trialDark';

export interface StageDef {
  readonly field: StageField;
  /** 勝利的基本獎勵 */
  readonly reward: Purse;
  readonly bonus: { readonly goal: BonusGoal; readonly reward: Purse };
  /** 這一場開打前的整備可以徵的兵 */
  readonly market: readonly OfferDef[];
}

const camp = (stock: number): OfferDef => ({ id: 'camp-militia', source: 'camp', kind: 'militia', price: { gold: 10, renown: 0 }, stock });

const tavern = (kind: UnitKind, gold: number, stock: number): OfferDef => ({ id: `tavern-${kind}`, source: 'tavern', kind, price: { gold, renown: 0 }, stock });

/** 骨架只有兩場，都用分組試驗的地圖；第二場是全黑版本 */
export const STAGES: readonly StageDef[] = [
  {
    field: 'trial',
    reward: { gold: 150, renown: 1 },
    bonus: { goal: 'captainsAlive', reward: { gold: 60, renown: 1 } },
    market: [camp(4)],
  },
  {
    field: 'trialDark',
    reward: { gold: 200, renown: 1 },
    bonus: { goal: 'captainsAlive', reward: { gold: 80, renown: 1 } },
    market: [
      camp(4),
      tavern('guard', 60, 2),
      tavern('polearm', 50, 2),
      tavern('archer', 55, 2),
      tavern('skirmisher', 50, 1),
      { id: 'elite-greatsword', source: 'elite', kind: 'greatsword', price: { gold: 80, renown: 2 }, stock: 1 },
    ],
  },
];

/** 一開始的分組：隊長兵種和隊員兵種 */
export interface StartBandDef {
  /** 兵種，或英雄的代號 */
  readonly captain: UnitKind | { readonly hero: HeroId };
  readonly skill: SkillId;
  readonly members: readonly UnitKind[];
}

export const START: {
  readonly purse: Purse;
  readonly bands: readonly StartBandDef[];
  readonly companions: readonly HeroId[];
  /** 開局就在預備隊的英雄隊長；整備時設成隊長才上場 */
  readonly reserve: readonly HeroId[];
} = {
  purse: { gold: 120, renown: 0 },
  // 第一批英雄放進開局，方便試玩（SPEC §19.6）；之後改成在路線上遇到
  companions: ['herbalist', 'maiden'],
  // 其他騎士也先全部放進預備隊，方便試玩（SPEC §19.8）；之後改成在不同路線上遇到
  reserve: ['witness', 'pure', 'sun', 'hunter', 'elder', 'hothead', 'steward', 'youth'],
  bands: [
    { captain: { hero: 'champion' }, skill: 'challenge', members: ['guard', 'polearm', 'polearm', 'archer'] },
    { captain: 'skirmisher', skill: 'fury', members: ['skirmisher', 'archer', 'archer'] },
  ],
};

/** 新的隊長目前都裝這一招 */
export const DEFAULT_SKILL: SkillId = 'fury';
