import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER } from '../sim/data/units';

const LAST_SLOT = 9;

/** 前幾個數字鍵固定選取兵種，順序和預設的前後排相同 */
export function kindOfSlot(slot: number): UnitKind | null {
  return RANK_ORDER[slot - 1] ?? null;
}

export const KIND_SLOTS: readonly number[] = RANK_ORDER.map((_, i) => i + 1);

/** 剩下的數字鍵是自訂編隊 */
export const CUSTOM_SLOTS: readonly number[] = Array.from(
  { length: LAST_SLOT - RANK_ORDER.length },
  (_, i) => RANK_ORDER.length + 1 + i,
);

/** 兩組編號的內容相同；順序不同也算相同 */
export function sameIds(a: readonly number[], b: readonly number[]): boolean {
  const set = new Set(a);
  return a.length === b.length && b.every((id) => set.has(id));
}
