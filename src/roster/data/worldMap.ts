import type { UnitKind } from '../../sim/data/units';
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
  | 'oldWood';

/** 地點的性質：事件依這個挑地點（同一種的地點裡隨機選一個，增加重玩度） */
export type SiteTag = 'ford' | 'manor' | 'market';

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
  /** 要多少聲望才能走 */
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
  { id: 'eastManor', at: { x: 80, y: 39 }, tags: ['manor'] },
  { id: 'westManor', at: { x: 27, y: 51 }, tags: ['manor'] },
  { id: 'market', at: { x: 45, y: 34 }, tags: ['market'] },
  { id: 'tollTown', at: { x: 68, y: 22 }, tags: ['market'] },
  { id: 'woods', at: { x: 56, y: 30 } },
  { id: 'lake', at: { x: 41, y: 16 } },
  { id: 'oldWood', at: { x: 30, y: 36 }, blocked: true },
];

export const WORLD_ROADS: readonly RoadDef[] = [
  { a: 'capital', b: 'village', days: 1 },
  { a: 'capital', b: 'cross', days: 1 },
  { a: 'capital', b: 'southFord', days: 2 },
  { a: 'capital', b: 'woods', days: 2, renown: 2 },
  { a: 'village', b: 'landing', days: 2 },
  { a: 'village', b: 'eastManor', days: 2 },
  { a: 'village', b: 'convent', days: 2 },
  { a: 'convent', b: 'eastManor', days: 1 },
  { a: 'convent', b: 'tollTown', days: 2 },
  { a: 'tollTown', b: 'northFord', days: 1 },
  { a: 'tollTown', b: 'woods', days: 1 },
  { a: 'northFord', b: 'lake', days: 2 },
  { a: 'woods', b: 'market', days: 1 },
  { a: 'market', b: 'cross', days: 1 },
  { a: 'market', b: 'lake', days: 3, renown: 3 },
  { a: 'cross', b: 'westManor', days: 2 },
  { a: 'cross', b: 'southFord', days: 2 },
  { a: 'westManor', b: 'southFord', days: 2 },
  // 通往霧心的路：畫出來，但不能走
  { a: 'market', b: 'oldWood', days: 2 },
  { a: 'westManor', b: 'oldWood', days: 2 },
  { a: 'lake', b: 'oldWood', days: 2 },
];

/** 戰鬥的種類；介面層依這個挑地圖和敵人 */
export type WorldBattle = 'encounter' | 'manor' | 'ruins' | 'ferry' | 'butcher';

/** 一串事件（SPEC §23.3）：時限內是主要事件，過期後換成另一件，也可能被別串的結果蓋掉 */
export type ChainId = 'manor' | 'ferry' | 'butcher';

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

export const CHAINS: readonly ChainDef[] = [
  // 老騎士的莊園：早到護送村民，老騎士和幾名民兵加入；晚到莊園已毀，老騎士死了
  {
    id: 'manor',
    site: 'manor',
    appear: 1,
    expire: 7,
    jitter: 1,
    main: { battle: 'manor', joins: [{ kind: 'polearm', hero: 'elder' }, militia, militia, militia] },
    late: { battle: 'ruins' },
  },
  // 渡口：時限內救下暴烈騎士；太晚只找到他的劍
  {
    id: 'ferry',
    site: 'ford',
    appear: 3,
    expire: 10,
    jitter: 1,
    main: { battle: 'ferry', joins: [{ kind: 'greatsword', hero: 'hothead' }] },
    late: {},
  },
  // 屠宰場：屠夫騎士一直都在，但會被莊園的結果蓋掉（老騎士死了，他的反應不同）
  {
    id: 'butcher',
    site: 'market',
    appear: 5,
    expire: 16,
    jitter: 1,
    main: { battle: 'butcher', joins: [{ kind: 'polearm', hero: 'steward' }] },
  },
];

export const WORLD_RULES = {
  /** 原型從第 1 天開始，第 50 天結束（設計師要求天數到了就結束；2026-12-07 從 18 天改成 50 天，要留時間給收復市鎮） */
  startDay: 1,
  lastDay: 50,
  start: 'capital' as WorldNodeId,
  /** 還在霧裡的路多走幾天（設計師要求：沒走過或霧蓋回的路成本增加） */
  fogDays: 1,
  /** 霧多久蓋回：base + perHop × 離霧心幾步 − 經過的天數 / shrinkEvery，最少 minDays */
  refog: { base: 3, perHop: 2, shrinkEvery: 4, minDays: 2 },
  /** 每走一天遇到遭遇戰的機率：霧裡比較高；一趟最多一場 */
  encounter: { fog: 0.3, clear: 0.12 },
  /** 打贏一場給多少聲望（設計師要求：先按勝利直接給） */
  renownPerWin: 1,
  /** 傳聞：剩幾天以下算「撐不了幾天」 */
  urgentDays: 3,
} as const;
