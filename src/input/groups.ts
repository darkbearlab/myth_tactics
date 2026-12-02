import type { UnitKind } from '../sim/data/units';

const LAST_SLOT = 9;

/** 數字鍵的兵種順序；新增兵種時往後加，才不會改變原本的按鍵 */
export const KIND_KEYS: readonly UnitKind[] = ['guard', 'polearm', 'skirmisher', 'archer', 'grenadier', 'sapper', 'giant'];

/** 前幾個數字鍵固定選取兵種 */
export function kindOfSlot(slot: number): UnitKind | null {
  return KIND_KEYS[slot - 1] ?? null;
}

export const KIND_SLOTS: readonly number[] = KIND_KEYS.map((_, i) => i + 1);

/** 剩下的數字鍵是自訂編隊 */
export const CUSTOM_SLOTS: readonly number[] = Array.from(
  { length: LAST_SLOT - KIND_KEYS.length },
  (_, i) => KIND_KEYS.length + 1 + i,
);

/** 分組試驗中，數字鍵 1、2、3… 依序選取各組，不再選取兵種（SPEC §17.2） */
export const BAND_SLOTS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** 畫面上顯示的按鍵 */
export const slotKey = (slot: number): string => (slot === 10 ? '0' : String(slot));

/** 兩組編號的內容相同；順序不同也算相同 */
export function sameIds(a: readonly number[], b: readonly number[]): boolean {
  const set = new Set(a);
  return a.length === b.length && b.every((id) => set.has(id));
}
