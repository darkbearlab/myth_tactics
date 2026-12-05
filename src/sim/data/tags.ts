/**
 * 標籤與相剋（SPEC §7.8）。標籤只是掛在人或攻擊上的代號；發生什麼事由下面的規則表決定。
 * 敵我共用。數值都是【暫定】佔位值。
 */
export type TagId =
  // 人的類別
  | 'large'
  | 'monster'
  | 'shield'
  // 人的能力：有這個標籤，對應的規則才會運作
  | 'brace'
  | 'shove'
  | 'wall'
  | 'pounce'
  | 'evade'
  // 攻擊的標籤
  | 'antiLarge'
  | 'breach';

export interface TagDef {
  /** unit：說明這個人；attack：掛在攻擊上，打中時才讀取 */
  readonly scope: 'unit' | 'attack';
  /** 帶出的其他標籤，例如之後的「火焰」帶出「反野獸」「反易燃」 */
  readonly implies?: readonly TagId[];
}

export const TAG_DEFS: Readonly<Record<TagId, TagDef>> = {
  large: { scope: 'unit' },
  monster: { scope: 'unit' },
  shield: { scope: 'unit' },
  brace: { scope: 'unit' },
  shove: { scope: 'unit' },
  wall: { scope: 'unit' },
  pounce: { scope: 'unit' },
  evade: { scope: 'unit' },
  antiLarge: { scope: 'attack' },
  breach: { scope: 'attack' },
};

/**
 * 相剋規則的類別。同一次攻擊有好幾條同類規則成立時只取最大（設計師在 2026-12-05 決定），不同類別照常相乘或相加。
 * damage：傷害乘上倍率；defense：目標的近戰防禦降低這麼多；stagger：額外累積的失衡值
 */
export type CounterCategory = 'damage' | 'defense' | 'stagger';

/** 攻擊帶著 attack，而且目標身上有 target 時成立 */
export interface CounterRule {
  readonly attack: TagId;
  readonly target: TagId;
  readonly category: CounterCategory;
  readonly value: number;
}

export const COUNTER_RULES: readonly CounterRule[] = [
  // 長柄手打大型的目標（原本寫在巨人資料裡的 weakTo）
  { attack: 'antiLarge', target: 'large', category: 'damage', value: 1.75 },
];

/**
 * 閃躲（設計師在 2026-12-06 要求）：身上有 tag 的人，被箭碰到時有 chance 的機率閃過，箭繼續飛。
 * 只對一般的箭；會爆炸的榴彈碰到就爆炸。好幾條成立時取最大。
 */
export interface EvadeRule {
  readonly tag: TagId;
  readonly chance: number;
}

export const EVADE_RULES: readonly EvadeRule[] = [
  // 輕裝手【暫定】；之後游擊手之類的兵種也可以掛同一個標籤
  { tag: 'evade', chance: 0.3 },
];

/** 打中時掛在目標身上的暫時效果；代號也是效果的來源，同一個來源再掛上時重新計時，不疊加 */
export type OnHitId = 'breach';

export interface OnHitRule {
  readonly id: OnHitId;
  /** 攻擊帶著這個標籤時成立 */
  readonly attack: TagId;
  /** 被盾牌擋下也算打中（揮空不算） */
  readonly blocked: boolean;
  /** 被壓制的標籤和秒數 */
  readonly suppress: readonly TagId[];
  readonly seconds: number;
}

export const ON_HIT_RULES: readonly OnHitRule[] = [
  // 破陣：被大劍士打中的人暫時不能迎擊，也不能用長柄打大型的目標（設計師在 2026-12-05 決定擋下也算）
  { id: 'breach', attack: 'breach', blocked: true, suppress: ['brace', 'antiLarge'], seconds: 6 },
];
