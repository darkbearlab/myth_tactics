import { describe, expect, it } from 'vitest';
import { loadP2Map } from '../src/app/p2Scenarios';
import { groupSlotOf, KEYS } from '../src/input/keys';
import { orderFromDrag } from '../src/input/orderDrag';
import { unitAt, unitsInBox } from '../src/input/screenPick';
import { Selection } from '../src/input/selection';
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

  it('只有 1～9 是編隊鍵；快捷鍵沒有重複', () => {
    expect([groupSlotOf('Digit1'), groupSlotOf('Digit9'), groupSlotOf('Digit0'), groupSlotOf('KeyA')]).toEqual([1, 9, null, null]);
    const codes = Object.values(KEYS);
    expect(new Set(codes).size).toBe(codes.length);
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
