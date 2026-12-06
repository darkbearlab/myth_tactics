import { describe, expect, it } from 'vitest';
import { HEROES } from '../src/roster/data/heroes';
import { UNIT_DEFS } from '../src/sim/data/units';
import { portraitKeys, portraitUrl } from '../src/ui/portraits';

describe('單位卡的立繪（SPEC §10）', () => {
  // 怪物只有敵方使用，設計師在 2026-12-06 決定先擱置；它們的卡片照舊只顯示短名稱
  const SHELVED = new Set(['grunt', 'hulk', 'runner', 'pouncer']);

  it('我方的兵種和英雄都有一張，沒有多餘的檔案', () => {
    const wanted = new Set([...Object.keys(UNIT_DEFS).filter((k) => !SHELVED.has(k)), ...Object.keys(HEROES)]);
    expect(portraitKeys()).toEqual([...wanted].sort());
  });

  it('沒有圖的代碼回傳 null', () => {
    expect(portraitUrl('no-such-unit')).toBeNull();
    expect(portraitUrl('guard')).toEqual(expect.any(String));
  });
});
