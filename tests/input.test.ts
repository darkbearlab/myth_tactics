import { describe, expect, it } from 'vitest';
import { loadP2Map } from '../src/app/p2Scenarios';
import { DoubleClick } from '../src/input/doubleClick';
import { CUSTOM_SLOTS, KIND_KEYS, KIND_SLOTS, kindOfSlot, sameIds } from '../src/input/groups';
import { DOUBLE_CLICK_MS, DOUBLE_CLICK_PIXELS, groupSlotOf, KEYS } from '../src/input/keys';
import { orderFromDrag } from '../src/input/orderDrag';
import { CLICK_SLACK, unitAt, unitNear, unitsInBox } from '../src/input/screenPick';
import { Selection } from '../src/input/selection';
import { SOLDIER_KINDS } from '../src/sim/data/units';
import { contourSegments } from '../src/view/contours';

describe('選取與編隊', () => {
  it('點選、Shift 加選或取消、點空地清除', () => {
    const s = new Selection();
    s.click(3, false);
    s.click(1, true);
    expect(s.ids).toEqual([1, 3]);
    s.click(3, true);
    expect(s.ids).toEqual([1]);
    s.click(null, true);
    expect(s.ids).toEqual([1]);
    s.click(null, false);
    expect(s.ids).toEqual([]);
  });

  it('框選會取代目前的選取；按住 Shift 會加選', () => {
    const s = new Selection();
    s.box([5, 2], false);
    s.box([9, 2], true);
    expect(s.ids).toEqual([2, 5, 9]);
    s.box([], false);
    expect(s.size).toBe(0);
  });

  it('編隊可以儲存和選取；沒有選取時不會覆蓋，重設後會清空', () => {
    const s = new Selection();
    expect(s.saveGroup(1)).toBe(false);
    s.box([4, 7], false);
    expect(s.saveGroup(1)).toBe(true);
    s.clear();
    expect(s.saveGroup(1)).toBe(false);
    expect(s.recallGroup(2)).toBe(false);
    expect(s.recallGroup(1)).toBe(true);
    expect(s.ids).toEqual([4, 7]);
    s.reset();
    expect(s.recallGroup(1)).toBe(false);
  });

  it('數字鍵 1～9 和 0 是編隊鍵，0 代表第 10 格；快捷鍵沒有重複（沒有快捷鍵的指令不算）', () => {
    expect([groupSlotOf('Digit1'), groupSlotOf('Digit9'), groupSlotOf('Digit0'), groupSlotOf('KeyA'), groupSlotOf('Numpad1')]).toEqual([1, 9, 10, null, null]);
    const codes = Object.values(KEYS).filter((c) => c !== null);
    // 鏡頭用 WASD 和方向鍵移動（設計師在 2026-12-02 要求）
    expect([KEYS.panUp, KEYS.panLeft, KEYS.panDown, KEYS.panRight]).toEqual(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('雙擊和數字鍵', () => {
  it('時間和距離都夠近才算雙擊；繼續連點也算，清除後重新計算', () => {
    const d = new DoubleClick();
    const p = { x: 100, y: 100 };
    expect(d.hit(p, 1000)).toBe(false);
    expect(d.hit({ x: 100 + DOUBLE_CLICK_PIXELS, y: 100 }, 1000 + DOUBLE_CLICK_MS)).toBe(true);
    expect(d.hit({ x: 100 + DOUBLE_CLICK_PIXELS, y: 100 }, 1100 + DOUBLE_CLICK_MS)).toBe(true);
    d.clear();
    expect(d.hit(p, 2000)).toBe(false);
    expect(d.hit(p, 2001 + DOUBLE_CLICK_MS)).toBe(false);
    expect(d.hit({ x: 101 + DOUBLE_CLICK_PIXELS, y: 100 }, 2002 + DOUBLE_CLICK_MS)).toBe(false);
  });

  it('每個兵種各有一個數字鍵，其餘是自訂編隊，加起來剛好是 1～9', () => {
    expect(KIND_SLOTS.map(kindOfSlot)).toEqual([...KIND_KEYS]);
    // 數字鍵只對應玩家的士兵；怪物只有敵方使用（SPEC §4.4）
    expect([...KIND_KEYS].sort()).toEqual([...SOLDIER_KINDS].sort());
    expect(KIND_KEYS.slice(0, 4)).toEqual(['guard', 'polearm', 'skirmisher', 'archer']);
    expect(CUSTOM_SLOTS.map(kindOfSlot).every((k) => k === null)).toBe(true);
    expect([...KIND_SLOTS, ...CUSTOM_SLOTS]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('比較選取內容時不看順序', () => {
    expect(sameIds([1, 2, 3], [3, 1, 2])).toBe(true);
    expect(sameIds([1, 2], [1, 2, 3])).toBe(false);
    expect(sameIds([1, 2], [1, 4])).toBe(false);
  });

  it('可以查看編隊成員，不會改變選取', () => {
    const s = new Selection();
    s.box([4, 7], false);
    s.saveGroup(5);
    s.clear();
    expect(s.group(5)).toEqual([4, 7]);
    expect(s.group(6)).toEqual([]);
    expect(s.size).toBe(0);
  });
});

describe('右鍵拖曳', () => {
  it('距離很短時視為一般點擊', () => {
    expect(orderFromDrag({ x: 5, y: 5 }, { x: 5.5, y: 5 }, 10)).toEqual({ point: { x: 5, y: 5 }, facing: null, width: null });
  });

  it('多人由西向東拖曳時，中心在線的中間、面向北方，線長就是寬度', () => {
    const o = orderFromDrag({ x: 10, y: 5 }, { x: 18, y: 5 }, 10);
    expect(o.point).toEqual({ x: 14, y: 5 });
    expect(o.facing).toBeCloseTo(Math.PI / 2, 12);
    expect(o.width).toBeCloseTo(8, 12);
    expect(orderFromDrag({ x: 18, y: 5 }, { x: 10, y: 5 }, 10).facing).toBeCloseTo(-Math.PI / 2, 12);
  });

  it('單人移動到起點，並面向拖曳方向', () => {
    expect(orderFromDrag({ x: 10, y: 5 }, { x: 18, y: 5 }, 1)).toEqual({ point: { x: 10, y: 5 }, facing: 0, width: null });
  });
});

describe('畫面點選', () => {
  const units = [
    { id: 1, foot: { x: 100, y: 140 }, head: { x: 100, y: 100 } },
    { id: 2, foot: { x: 112, y: 140 }, head: { x: 112, y: 100 } },
  ];

  it('重疊時選最接近的；離太遠就不選', () => {
    expect(unitAt(units, { x: 102, y: 120 })).toBe(1);
    expect(unitAt(units, { x: 110, y: 120 })).toBe(2);
    expect(unitAt(units, { x: 106, y: 120 })).toBe(1);
    expect(unitAt(units, { x: 160, y: 120 })).toBeNull();
  });

  it('點在腳邊的地面也算點到：離身體邊緣夠近、選最近的、距離相同選編號小的', () => {
    const foes = [
      { id: 5, pos: { x: 10, y: 10 }, radius: 0.35 },
      { id: 3, pos: { x: 12, y: 10 }, radius: 0.35 },
    ];
    expect(unitNear(foes, { x: 10, y: 10 + 0.35 + CLICK_SLACK - 0.01 })).toBe(5);
    expect(unitNear(foes, { x: 10, y: 10 + 0.35 + CLICK_SLACK + 0.01 })).toBeNull();
    expect(unitNear(foes, { x: 11.4, y: 10 })).toBe(3);
    expect(unitNear(foes, { x: 11, y: 10 })).toBe(3);
    // 身體大的敵人，容錯從身體邊緣算
    expect(unitNear([{ id: 1, pos: { x: 0, y: 0 }, radius: 0.6 }], { x: 1.75, y: 0 })).toBe(1);
    expect(unitNear([], { x: 0, y: 0 })).toBeNull();
  });

  it('框到身體中心才算選取', () => {
    expect(unitsInBox(units, { x0: 90, y0: 110, x1: 105, y1: 130 })).toEqual([1]);
    expect(unitsInBox(units, { x0: 90, y0: 130, x1: 130, y1: 150 })).toEqual([]);
  });
});

describe('等高線', () => {
  it('每一點都在地面上，高度也是間隔的整數倍', () => {
    const { terrain } = loadP2Map();
    const points = contourSegments(terrain, 0.5);
    expect(points.length).toBeGreaterThan(1000);
    expect(points.length % 2).toBe(0);
    for (const p of points) {
      expect(Math.abs(p.z - terrain.heightAt(p.x, p.y))).toBeLessThan(1e-9);
      expect(Math.abs(p.z / 0.5 - Math.round(p.z / 0.5))).toBeLessThan(1e-9);
    }
  });
});
