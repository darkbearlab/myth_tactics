import type { UnitKind } from '../../sim/data/units';
import type { Purse } from './campaign';
import type { HeroId } from './heroes';

/**
 * 世界地圖原型的資料（SPEC §23；設計師在 2026-12-07 同意方向）。全部是【暫定】佔位值。
 * 地名和傳聞的文字放在介面層（src/ui/worldText.ts），這裡只放代號和數字。
 * 座標和過場地圖相同：x 往右 0～100，y 往下 0～70。
 */

export type WorldNodeId =
  | 'capital'
  | 'village'
  | 'landing'
  | 'convent'
  | 'cross'
  | 'southFord'
  | 'northFord'
  | 'eastManor'
  | 'westManor'
  | 'market'
  | 'tollTown'
  | 'woods'
  | 'lake'
  | 'riverTown'
  | 'hillTown'
  | 'harbor'
  | 'mineTown'
  | 'northTown'
  | 'oldWood';

/** 地點的性質：事件依這個挑地點（同一種的地點裡隨機選一個，增加重玩度） */
export type SiteTag = 'ford';

/** 會陷落、可以收復的城鎮（SPEC §23.7） */
export type TownId = 'market' | 'tollTown' | 'riverTown' | 'hillTown' | 'harbor' | 'mineTown' | 'northTown';

export interface WorldNodeDef {
  readonly id: WorldNodeId;
  readonly at: { readonly x: number; readonly y: number };
  readonly tags?: readonly SiteTag[];
  /** 霧擴散的中心：不能進入（設計師在 2026-12-07 要求） */
  readonly blocked?: true;
}

export interface RoadDef {
  readonly a: WorldNodeId;
  readonly b: WorldNodeId;
  /** 散開霧時要走幾天 */
  readonly days: number;
  /** 要花多少名聲打通（名聲是另一種貨幣，設計師在 2026-12-07 決定） */
  readonly renown?: number;
}

export const WORLD_NODES: readonly WorldNodeDef[] = [
  { id: 'capital', at: { x: 56, y: 47 } },
  { id: 'village', at: { x: 66, y: 46 } },
  { id: 'landing', at: { x: 78, y: 55 } },
  { id: 'convent', at: { x: 72, y: 32 } },
  { id: 'cross', at: { x: 44, y: 46 } },
  { id: 'southFord', at: { x: 46, y: 60 }, tags: ['ford'] },
  { id: 'northFord', at: { x: 60, y: 19 }, tags: ['ford'] },
  { id: 'eastManor', at: { x: 80, y: 39 } },
  { id: 'westManor', at: { x: 27, y: 51 } },
  { id: 'market', at: { x: 45, y: 34 } },
  { id: 'tollTown', at: { x: 68, y: 22 } },
  { id: 'woods', at: { x: 56, y: 30 } },
  { id: 'lake', at: { x: 41, y: 16 } },
  { id: 'riverTown', at: { x: 36, y: 58 } },
  { id: 'hillTown', at: { x: 31, y: 25 } },
  { id: 'harbor', at: { x: 83, y: 47 } },
  { id: 'mineTown', at: { x: 62, y: 58 } },
  { id: 'northTown', at: { x: 50, y: 9 } },
  { id: 'oldWood', at: { x: 30, y: 36 }, blocked: true },
];

/**
 * 天數約是 2026-12-07 第一版的 1.5 倍（設計師先要求拉長，再改成「多一點點就好」：天數主要花在騎士的系列任務上）。
 * 要名聲的路要花名聲打通，打通後一直開著。
 */
export const WORLD_ROADS: readonly RoadDef[] = [
  { a: 'capital', b: 'village', days: 2 },
  { a: 'capital', b: 'cross', days: 2 },
  { a: 'capital', b: 'southFord', days: 3 },
  { a: 'capital', b: 'woods', days: 3, renown: 2 },
  { a: 'village', b: 'landing', days: 3 },
  { a: 'village', b: 'eastManor', days: 3 },
  { a: 'village', b: 'convent', days: 3 },
  { a: 'convent', b: 'eastManor', days: 2 },
  { a: 'convent', b: 'tollTown', days: 3 },
  { a: 'tollTown', b: 'northFord', days: 2 },
  { a: 'tollTown', b: 'woods', days: 2 },
  { a: 'northFord', b: 'lake', days: 3 },
  { a: 'woods', b: 'market', days: 2 },
  { a: 'market', b: 'cross', days: 2 },
  { a: 'market', b: 'lake', days: 5, renown: 3 },
  { a: 'cross', b: 'westManor', days: 3 },
  { a: 'cross', b: 'southFord', days: 3 },
  { a: 'westManor', b: 'riverTown', days: 2 },
  { a: 'riverTown', b: 'southFord', days: 2 },
  { a: 'lake', b: 'hillTown', days: 3 },
  { a: 'hillTown', b: 'market', days: 3 },
  { a: 'landing', b: 'harbor', days: 2 },
  { a: 'eastManor', b: 'harbor', days: 3 },
  { a: 'capital', b: 'mineTown', days: 3 },
  { a: 'mineTown', b: 'landing', days: 3 },
  { a: 'mineTown', b: 'southFord', days: 3 },
  { a: 'northFord', b: 'northTown', days: 2 },
  { a: 'lake', b: 'northTown', days: 3 },
  // 通往霧心的路：畫出來，但不能走
  { a: 'market', b: 'oldWood', days: 4 },
  { a: 'westManor', b: 'oldWood', days: 4 },
  { a: 'lake', b: 'oldWood', days: 4 },
  { a: 'hillTown', b: 'oldWood', days: 2 },
];

/** 戰鬥的種類；介面層依這個挑地圖和敵人 */
export type WorldBattle = 'encounter' | 'ferry';

/** 一串事件（SPEC §23.3）：時限內是主要事件，過期後換成另一件，也可能被別串的結果蓋掉 */
export type ChainId = 'ferry';

export interface EventDef {
  /** 有戰鬥時先打，贏了才有結果；沒有戰鬥就直接發生 */
  readonly battle?: WorldBattle;
  /** 加入的人：英雄進預備隊或同行者，小兵進預備隊 */
  readonly joins?: readonly { readonly kind: UnitKind; readonly hero?: HeroId }[];
}

export interface ChainDef {
  readonly id: ChainId;
  readonly site: SiteTag;
  /** 第幾天開始有（含），以及第幾天失效（含這一天起就換成 late） */
  readonly appear: number;
  readonly expire: number | null;
  /** 開始和失效的天數會隨機前後移動幾天 */
  readonly jitter: number;
  readonly main: EventDef;
  /** 過期後的事件；沒有代表過期就什麼都沒有 */
  readonly late?: EventDef;
}

const militia: { kind: UnitKind } = { kind: 'militia' };

/**
 * 老騎士的莊園和屠宰場在 2026-12-07 被凱和老騎士的系列任務取代；
 * 同日暴烈騎士改由兩兄弟的系列任務加入，渡口留著，改成救被困的村民（設計師決定，SPEC §23.8）。
 */
export const CHAINS: readonly ChainDef[] = [
  // 渡口：時限內救下等船的村民；太晚只剩空的渡口
  {
    id: 'ferry',
    site: 'ford',
    appear: 6,
    expire: 22,
    jitter: 2,
    main: { battle: 'ferry' },
    late: {},
  },
];

export const WORLD_RULES = {
  /** 原型從第 1 天開始，第 50 天結束（設計師要求天數到了就結束；2026-12-07 從 18 天改成 50 天） */
  startDay: 1,
  lastDay: 50,
  start: 'capital' as WorldNodeId,
  /** 還在霧裡的路多走幾天（設計師要求：沒走過或霧蓋回的路成本增加） */
  fogDays: 1,
  /** 霧多久蓋回：base + perHop × 離霧心幾步 − 經過的天數 / shrinkEvery，最少 minDays */
  refog: { base: 8, perHop: 4, shrinkEvery: 10, minDays: 4 },
  /**
   * 路上每走一天判定一次，一趟最多遇到一件：敵對的遭遇戰（一定要打）或平民的故事（可以不管）。
   * 霧裡敵人比較多，走過的路比較常遇到人。
   */
  encounter: { hostile: { fog: 0.12, clear: 0.05 }, story: { fog: 0.05, clear: 0.08 } },
  /** 傳聞：剩幾天以下算「撐不了幾天」 */
  urgentDays: 6,
  /** 情報：花金幣聽到幾步以內的消息 */
  intel: { gold: 20, reach: 2 },
  /** 整修道路：花名聲讓一條相連的路少走幾天，最少剩幾天 */
  roadWork: { renown: 2, days: 1, minDays: 1 },
} as const;

/** 打贏各種戰鬥的獎勵（全部【暫定】）；原型的戰鬥直接結算（SPEC §23.5） */
export type Difficulty = 'easy' | 'normal' | 'hard';

export const WORLD_REWARDS: {
  readonly hostile: Purse;
  readonly story: Readonly<Record<Difficulty, Purse>>;
  readonly retake: Readonly<Record<Difficulty, Purse>>;
  readonly event: Purse;
} = {
  // 敵對的遭遇戰只給一點金幣；名聲來自平民的故事、收復城鎮和事件（設計師在 2026-12-07 決定）
  hostile: { gold: 15, renown: 0 },
  story: { easy: { gold: 10, renown: 1 }, normal: { gold: 20, renown: 2 }, hard: { gold: 35, renown: 3 } },
  retake: { easy: { gold: 60, renown: 2 }, normal: { gold: 90, renown: 3 }, hard: { gold: 130, renown: 4 } },
  event: { gold: 0, renown: 1 },
};

/** 平民的故事（佔位）：幾乎都會打起來，難易不同；沒有戰鬥的直接給獎勵 */
export type StoryId = 'wagon' | 'well' | 'chapel' | 'deserters' | 'grave';

export const STORIES: readonly { readonly id: StoryId; readonly difficulty: Difficulty; readonly battle: boolean }[] = [
  { id: 'wagon', difficulty: 'normal', battle: true },
  { id: 'well', difficulty: 'easy', battle: true },
  { id: 'chapel', difficulty: 'hard', battle: true },
  { id: 'deserters', difficulty: 'normal', battle: true },
  { id: 'grave', difficulty: 'easy', battle: false },
];

/**
 * 特殊兵種的整場戰役上限（設計師在 2026-12-07 決定）：用金幣買，買一個少一個，
 * 死了也不會補回來。
 */
export const SPECIAL_CAPS: Readonly<Partial<Record<UnitKind, number>>> = { skirmisher: 6, greatsword: 4, grenadier: 3, sapper: 3 };

export interface TownDef {
  readonly id: TownId;
  readonly retake: Difficulty;
  /** 收復後酒館賣的特殊兵種（金幣） */
  readonly tavern: readonly { readonly kind: UnitKind; readonly gold: number }[];
}

export const TOWNS: readonly TownDef[] = [
  { id: 'market', retake: 'normal', tavern: [{ kind: 'skirmisher', gold: 40 }, { kind: 'greatsword', gold: 70 }] },
  { id: 'tollTown', retake: 'normal', tavern: [{ kind: 'grenadier', gold: 60 }, { kind: 'skirmisher', gold: 40 }] },
  { id: 'riverTown', retake: 'easy', tavern: [{ kind: 'skirmisher', gold: 40 }, { kind: 'sapper', gold: 60 }] },
  { id: 'hillTown', retake: 'hard', tavern: [{ kind: 'greatsword', gold: 70 }, { kind: 'grenadier', gold: 60 }, { kind: 'sapper', gold: 60 }] },
  { id: 'harbor', retake: 'easy', tavern: [{ kind: 'skirmisher', gold: 40 }, { kind: 'grenadier', gold: 60 }] },
  { id: 'mineTown', retake: 'normal', tavern: [{ kind: 'sapper', gold: 60 }, { kind: 'greatsword', gold: 70 }] },
  { id: 'northTown', retake: 'hard', tavern: [{ kind: 'greatsword', gold: 70 }, { kind: 'skirmisher', gold: 40 }, { kind: 'grenadier', gold: 60 }] },
];

/**
 * 隨行人員名單（設計師在 2026-12-07 要求做成方便插拔）：在收復的城鎮用聲望請來同行。
 * 加一個人只要在這裡加一行：英雄代號、要多少聲望、可能出現在哪些城鎮（開局依種子挑一座）。
 * 之後可以加入弩手、密探、外族戰士等原創的人；他們都有名字（HEROES 的 named）。
 * 騎士和關鍵人物不在這裡：湖的化身仍然要通過她的驗證關卡才加入（§19.6），不走酒館。
 */
export interface CompanionOffer {
  readonly hero: HeroId;
  readonly renown: number;
  readonly towns: readonly TownId[];
}

export const WORLD_COMPANIONS: readonly CompanionOffer[] = [{ hero: 'herbalist', renown: 4, towns: ['market', 'riverTown', 'harbor', 'mineTown'] }];

/**
 * 騎士的系列任務（設計師在 2026-12-07 決定；SPEC §23.8）：騎士不是打一場就加入，
 * 而是在幾場分開的戰鬥裡暫時同行，全部完成後才正式加入。每一步在不同的地點、隔幾天才出現，
 * 地點不是順著路走下去的連續地點。所有騎士共用這個結構，加一位騎士只要在 KNIGHT_QUESTS 加一筆。
 *
 * 錯過一步（開放的天數過了還沒到）：這一步延後幾天，從備用地點重挑一個；
 * 錯過太多次，騎士就永遠不會加入（例如林中騎士狩獵失敗死了）。
 */
export type QuestId = 'youthHunt' | 'sunGraves' | 'kayEctor' | 'brothers' | 'tristan' | 'maimed';

/** 每一步的參戰限制；沒有代表整支隊伍都能上 */
export interface QuestLimit {
  /** 最多幾組 */
  readonly bands?: number;
  /** 最多幾個人（含隊長） */
  readonly people?: number;
}

/**
 * 玩家怎麼知道這一步在哪裡：
 * near：在那裡或相鄰的地點聽到傳聞；town：在收復的城鎮的酒館聽到（進城的按鈕會有紅點）；
 * told：上一步打完騎士親口說；none：沒有提示，剛好經過才遇得到；
 * road：在路上遇到，和平民的故事同一個池子；在上一步的地點 around 步以內走動時優先抽到。
 * 沒寫的話第一步是 near，之後是 told。
 */
export type QuestHint = 'near' | 'town' | 'told' | 'none' | 'road';

export interface QuestStepDef {
  /** 可能出現的地點：第一次從這裡挑，錯過後也從這裡重挑（會避開上一步和上一次的地點） */
  readonly sites: readonly WorldNodeId[];
  readonly hint?: QuestHint;
  /** 只挑上一步的地點幾步以內的地點（例如剛好在附近救了他）；沒寫就避開上一步的鄰居 */
  readonly around?: number;
  /** 騎士帶著重傷上場：開場的生命比例（原型直接結算，先只顯示文字） */
  readonly wounded?: number;
  /** 錯過這一步就永遠失去這位騎士（例如重傷的他沒人救） */
  readonly lastChance?: true;
  /** 沒有戰鬥：只有對話，看完就完成這一步 */
  readonly battle?: false;
  /** 放在已經收復的城鎮（從收復的城鎮裡挑，不用 sites） */
  readonly inTown?: true;
  /** 回到第幾步的地點（不用 sites） */
  readonly sameAs?: number;
  /** 上一步完成後隔幾天出現（第一步從開局算），在範圍內依種子挑 */
  readonly after: readonly [number, number];
  /** 出現後開放幾天 */
  readonly open: number;
  readonly limit?: QuestLimit;
  readonly prize: Purse;
}

/** 系列任務完成後加入的人：騎士（英雄），或一般兵種 */
export type QuestJoin = { readonly hero: HeroId } | { readonly kind: UnitKind };

export interface KnightQuestDef {
  readonly id: QuestId;
  /** 全部完成後加入的人（可以不只一位騎士，也可以帶著小兵） */
  readonly joins: readonly QuestJoin[];
  /** 什麼時候開始：收復了幾座城鎮之後才開始算天數；沒寫就是開局就開始 */
  readonly startAfter?: { readonly retaken: number };
  readonly steps: readonly QuestStepDef[];
  /** 錯過後延後幾天重新出現 */
  readonly retry: number;
  /** 最多能錯過幾次；再錯過一次騎士就永遠不會加入 */
  readonly patience: number;
}

/** 系列任務會用到的中途地點：沒有其他事件、不是城鎮，也不是霧心 */
export const KNIGHT_QUESTS: readonly KnightQuestDef[] = [
  // 林中騎士：擊退野獸 → 少數人跟他追蹤獵物 → 全隊和他一起打倒巨獸
  {
    id: 'youthHunt',
    joins: [{ hero: 'youth' }],
    retry: 3,
    patience: 2,
    steps: [
      { sites: ['woods', 'convent', 'cross', 'village'], after: [3, 10], open: 10, prize: { gold: 10, renown: 1 } },
      { sites: ['lake', 'convent', 'landing', 'cross', 'village'], after: [4, 8], open: 8, limit: { bands: 1 }, prize: { gold: 10, renown: 1 } },
      { sites: ['lake', 'woods', 'landing', 'village', 'convent'], after: [5, 9], open: 8, prize: { gold: 30, renown: 3 } },
    ],
  },
  // 日盛騎士：墳地鬧鬼（很多個他的屍體）→ 他替農民清掉怪物的巢穴 → 重傷的他被我們救下
  {
    id: 'sunGraves',
    joins: [{ hero: 'sun' }],
    retry: 3,
    patience: 2,
    steps: [
      { sites: ['convent', 'village', 'cross', 'landing'], hint: 'town', after: [8, 16], open: 12, prize: { gold: 10, renown: 1 } },
      { sites: ['village', 'cross', 'landing', 'woods', 'convent'], hint: 'town', after: [4, 7], open: 8, prize: { gold: 20, renown: 2 } },
      {
        sites: ['village', 'cross', 'landing', 'woods', 'convent', 'lake'],
        hint: 'none',
        around: 2,
        after: [5, 8],
        open: 6,
        wounded: 0.3,
        lastChance: true,
        prize: { gold: 30, renown: 3 },
      },
    ],
  },
  // 屠夫騎士（凱）和老騎士（艾克特）：酒館裡煮肉湯的凱 → 路上遇到帶著農民的老騎士 → 回到那座城鎮，父子相認，一起擋下怪物
  {
    id: 'kayEctor',
    joins: [{ hero: 'steward' }, { hero: 'elder' }, militia, militia],
    startAfter: { retaken: 1 },
    retry: 3,
    patience: 2,
    steps: [
      { sites: [], inTown: true, hint: 'town', battle: false, after: [2, 5], open: 14, prize: { gold: 0, renown: 1 } },
      { sites: [], sameAs: 0, hint: 'road', around: 2, after: [3, 6], open: 10, prize: { gold: 20, renown: 2 } },
      { sites: [], sameAs: 0, after: [2, 4], open: 8, prize: { gold: 30, renown: 3 } },
    ],
  },
  // 潔身騎士和暴烈騎士（兩兄弟）：酒館裡喝醉鬧事的弟弟 → 弟弟被怪物圍住，哥哥帶著村民趕來 → 回到城鎮大吵一架，和好後一起擋下怪物
  {
    id: 'brothers',
    joins: [{ hero: 'pure' }, { hero: 'hothead' }],
    startAfter: { retaken: 2 },
    retry: 3,
    patience: 2,
    steps: [
      { sites: [], inTown: true, hint: 'town', battle: false, after: [2, 5], open: 12, prize: { gold: 0, renown: 1 } },
      { sites: ['village', 'cross', 'landing', 'convent', 'woods'], after: [3, 6], open: 8, prize: { gold: 20, renown: 2 } },
      { sites: [], sameAs: 0, after: [2, 4], open: 8, prize: { gold: 30, renown: 3 } },
    ],
  },
  // 獵人騎士（崔斯坦）和白帆之槍（伊索德）：見人就殺的獵人 → 清醒的他在路上找到首席 → 決戰馬克國王，被關住的伊索德一起被放出來
  {
    id: 'tristan',
    joins: [{ hero: 'hunter' }, { hero: 'sail' }],
    retry: 3,
    patience: 2,
    steps: [
      { sites: ['village', 'cross', 'convent', 'landing', 'woods'], after: [10, 18], open: 10, prize: { gold: 10, renown: 1 } },
      { sites: [], sameAs: 0, hint: 'road', around: 2, battle: false, after: [4, 8], open: 10, prize: { gold: 0, renown: 2 } },
      { sites: ['lake', 'woods', 'landing', 'convent'], after: [3, 6], open: 6, lastChance: true, prize: { gold: 40, renown: 4 } },
    ],
  },
  // 斷手騎士（貝德維爾）：湖邊和怪物打的他沒認出首席 → 摩根在路上告訴首席霧是梅林弄的 → 首席把真相告訴到處打聽的他 → 路上和怪物打的他加入
  {
    id: 'maimed',
    joins: [{ hero: 'witness' }],
    retry: 3,
    patience: 2,
    steps: [
      { sites: ['lake'], after: [6, 12], open: 10, prize: { gold: 10, renown: 1 } },
      { sites: [], sameAs: 0, hint: 'road', around: 3, battle: false, after: [3, 6], open: 12, prize: { gold: 0, renown: 1 } },
      { sites: ['village', 'cross', 'landing', 'convent', 'woods'], hint: 'near', battle: false, after: [3, 6], open: 10, prize: { gold: 0, renown: 2 } },
      { sites: ['village', 'cross', 'landing', 'convent', 'woods', 'lake'], hint: 'road', around: 2, after: [3, 6], open: 8, prize: { gold: 30, renown: 3 } },
    ],
  },
];
