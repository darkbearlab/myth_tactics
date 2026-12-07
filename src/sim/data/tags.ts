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
  /** 單挑：身邊只有一名敵人時一定命中、受到的傷害減半（首席騎士） */
  | 'duelist'
  /** 澄明：身邊的邪霧看得穿（湖的化身） */
  | 'clarity'
  /** 見證者：別組隊長陣亡時，潰散的人都改成投靠（斷手騎士） */
  | 'witness'
  /** 號令：指揮範圍 ×1.5（老騎士） */
  | 'herald'
  /** 日盛：開戰後一段時間傷害提高，之後慢慢降回（日盛騎士） */
  | 'sunrise'
  /** 血怒：生命低於一半時傷害提高（暴烈騎士） */
  | 'bloodRage'
  /** 屏息：站著不動一陣子後，射出的箭沒有散布（獵人騎士） */
  | 'steadyAim'
  /** 守誓中：隊長陣亡也不會潰散（守誓的效果） */
  | 'sworn'
  /** 平民：怪物選目標時優先追他（遭遇戰的護送平民，SPEC §24） */
  | 'bait'
  // 攻擊的標籤
  | 'antiLarge'
  | 'breach'
  /** 聖：對怪物傷害提高（潔身騎士） */
  | 'holy';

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
  duelist: { scope: 'unit' },
  clarity: { scope: 'unit' },
  witness: { scope: 'unit' },
  herald: { scope: 'unit' },
  sunrise: { scope: 'unit' },
  bloodRage: { scope: 'unit' },
  steadyAim: { scope: 'unit' },
  sworn: { scope: 'unit' },
  bait: { scope: 'unit' },
  brace: { scope: 'unit' },
  shove: { scope: 'unit' },
  wall: { scope: 'unit' },
  pounce: { scope: 'unit' },
  evade: { scope: 'unit' },
  antiLarge: { scope: 'attack' },
  breach: { scope: 'attack' },
  holy: { scope: 'attack' },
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
  // 潔身騎士打怪物【暫定】
  { attack: 'holy', target: 'monster', category: 'damage', value: 1.3 },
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

/** 單挑（SPEC §19.3）【暫定】：radius 公尺內（中心距離）只有一名敵人時生效；受到的傷害乘上 damageTaken */
export const DUEL_RULES = { radius: 3, damageTaken: 0.5 } as const;

/** 澄明（SPEC §19.7）【暫定】：radius 公尺內的迷霧格子不必在視野扇形內、也不必有視線就看得到 */
export const CLARITY_RULES = { radius: 12 } as const;

/** 騎士的被動（SPEC §19.8）【暫定】；時間是秒 */
export const KNIGHT_RULES = {
  /** 號令：指揮範圍的倍數 */
  heraldRadius: 1.5,
  /** 日盛：前 peak 秒傷害 ×damage，之後到 fade 秒線性降回 1 */
  sunrise: { damage: 1.3, peak: 180, fade: 300 },
  /** 血怒：生命比例低於 below 時傷害 ×damage */
  bloodRage: { below: 0.5, damage: 1.3 },
} as const;
