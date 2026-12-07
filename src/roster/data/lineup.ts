import type { UnitKind } from '../../sim/data/units';
import type { Purse } from './campaign';

/**
 * 測試陣容（設計師在 2026-12-08 要求，SPEC §24.2）：在入口選單先存好之後試玩遭遇戰用的隊伍。
 * 介面和戰役在城鎮裡相同（酒館、編制）；給一筆測試用的錢，照戰役的價錢買（設計師選定）。
 * 全部是【暫定】佔位值。
 */
export const LINEUP = {
  /** 一開始（和重設後）的錢 */
  purse: { gold: 3000, renown: 60 } as Purse,
  /** 酒館賣的兵種和金幣價錢：一般兵照戰役整備，特殊兵種照世界地圖的酒館；沒有數量上限 */
  soldiers: [
    { kind: 'militia', gold: 10 },
    { kind: 'guard', gold: 60 },
    { kind: 'polearm', gold: 50 },
    { kind: 'archer', gold: 55 },
    { kind: 'skirmisher', gold: 40 },
    { kind: 'greatsword', gold: 70 },
    { kind: 'grenadier', gold: 60 },
    { kind: 'sapper', gold: 60 },
  ] as readonly { readonly kind: UnitKind; readonly gold: number }[],
  /** 騎士和隨行人員的聲望價錢；每人只能請一次 */
  knightRenown: 3,
  companionRenown: 4,
} as const;
