import { describe, expect, it } from 'vitest';
import { NAME_COUNT, personalName } from '../src/ui/names';
import { TEXT } from '../src/ui/text';
import { soldierName } from '../src/app/campaignFlow';

describe('小兵的名字', () => {
  it('同一個編號永遠同一個名字', () => {
    expect(personalName(7)).toBe(personalName(7));
  });

  it('名單裡沒有重複，前面整份名單長度的人都不同名', () => {
    const names = Array.from({ length: NAME_COUNT }, (_, i) => personalName(i + 1));
    expect(new Set(names).size).toBe(NAME_COUNT);
  });

  it('小兵寫「兵種 名字」，騎士只有稱號', () => {
    expect(soldierName({ id: 3, kind: 'militia', battles: 0, merits: 0, level: 0 })).toBe(`民兵 ${personalName(3)}`);
    expect(soldierName({ id: 4, kind: 'skirmisher', battles: 0, merits: 0, level: 0, hero: 'champion' })).toBe('首席騎士');
  });

  it('有名字的隨行人員寫「稱號 名字」；關鍵人物（湖的化身）只有稱號', () => {
    expect(soldierName({ id: 9, kind: 'herbalist', battles: 0, merits: 0, level: 0, hero: 'herbalist' })).toBe(`草藥婦 ${personalName(9)}`);
    expect(soldierName({ id: 10, kind: 'maiden', battles: 0, merits: 0, level: 0, hero: 'maiden' })).toBe('湖的化身');
  });

  it('每名騎士都寫了沒有名字的原因', () => {
    for (const k of ['champion', 'witness', 'pure', 'sun', 'hunter', 'elder', 'hothead', 'steward', 'youth'] as const) {
      expect(TEXT.nameless[k].length).toBeGreaterThan(10);
    }
  });
});
