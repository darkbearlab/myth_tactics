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

describe('單位卡的兵種圖示（設計師在 2026-12-07 要求）', () => {
  it('每個兵種都有圖示；每名英雄都有自己的圖示', async () => {
    const { iconKeys } = await import('../src/ui/kindIcons');
    expect([...iconKeys().kinds].sort()).toEqual(Object.keys(UNIT_DEFS).sort());
    expect([...iconKeys().heroes].sort()).toEqual(Object.keys(HEROES).sort());
  });
});

describe('名稱不加編號（設計師在 2026-12-07 要求）', () => {
  // 同日稍晚設計師要求小兵改成「兵種 名字」（tests/names.test.ts），這裡只確認仍然不加編號
  it('小兵不寫編號，英雄寫稱號', async () => {
    const { soldierName } = await import('../src/app/campaignFlow');
    expect(soldierName({ id: 19, kind: 'militia' } as never)).toMatch(/^民兵 [^\d]+$/);
    expect(soldierName({ id: 3, kind: 'guard', hero: 'champion' } as never)).toBe('首席騎士');
  });
});
