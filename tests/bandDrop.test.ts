/** 單位卡列的拖曳規則（SPEC §17.2） */
import { describe, expect, it } from 'vitest';
import type { StripBand } from '../src/ui/bandDrop';
import { dropAt, moveBand } from '../src/ui/bandDrop';

// 第 1 組：隊長 1、隊員 2、3；第 2 組：隊長 4、隊員 5
const BANDS: StripBand[] = [
  { id: 10, cards: [1, 2, 3] },
  { id: 20, cards: [4, 5] },
];
const member = (id: number) => ({ id, captain: false });
const captain = (id: number) => ({ id, captain: true });

describe('單位卡列的拖曳', () => {
  it('隊員放到另一名隊長右邊，就換到那一組', () => {
    expect(dropAt(BANDS, member(2), 5)).toEqual({ drop: { type: 'assign', bandId: 20 }, slot: 5 });
    // 剛好放在第 2 組隊長右邊
    expect(dropAt(BANDS, member(3), 4).drop).toEqual({ type: 'assign', bandId: 20 });
    expect(dropAt(BANDS, member(5), 2).drop).toEqual({ type: 'assign', bandId: 10 });
  });

  it('隊員放回自己這一組，什麼都不做；最前面算成第一組', () => {
    expect(dropAt(BANDS, member(2), 3).drop).toBeNull();
    // 放在第 2 組隊長左邊，屬於第 1 組
    expect(dropAt(BANDS, member(5), 3).drop).toEqual({ type: 'assign', bandId: 10 });
    expect(dropAt(BANDS, member(5), 0)).toEqual({ drop: { type: 'assign', bandId: 10 }, slot: 1 });
  });

  it('拖隊長時只能放在兩組之間，整組換位置', () => {
    expect(dropAt(BANDS, captain(4), 0)).toEqual({ drop: { type: 'reorder', before: 10 }, slot: 0 });
    expect(dropAt(BANDS, captain(4), 1).drop).toEqual({ type: 'reorder', before: 10 });
    expect(dropAt(BANDS, captain(1), 5)).toEqual({ drop: { type: 'reorder', before: null }, slot: 5 });
    // 放在自己前面或後面都等於沒動
    expect(dropAt(BANDS, captain(1), 0).drop).toBeNull();
    expect(dropAt(BANDS, captain(1), 3).drop).toBeNull();
    expect(dropAt(BANDS, captain(4), 5).drop).toBeNull();
  });

  it('移動整組後，順序跟著改變', () => {
    expect(moveBand([10, 20, 30], 30, 10)).toEqual([30, 10, 20]);
    expect(moveBand([10, 20, 30], 10, null)).toEqual([20, 30, 10]);
    expect(moveBand([10, 20, 30], 10, 30)).toEqual([20, 10, 30]);
  });
});
