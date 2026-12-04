/** 地表：沼澤、河流和淺灘（SPEC §3.8） */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import { spreadOf } from '../src/sim/combat/shooting';
import { SURFACE_RULES } from '../src/sim/data/surface';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { Surface } from '../src/sim/terrain/mapData';
import { MAP_VERSION, MapDataError, parseMap } from '../src/sim/terrain/mapData';
import { SurfaceMap } from '../src/sim/terrain/surface';
import { createUnit } from '../src/sim/unit';
import { ground, move, unit } from './helpers';

const RIVER: Surface = { kind: 'river', path: [[20, 0], [20, 40]], width: 6 };
const FORD: Surface = { kind: 'shallows', x: 20, y: 30, r: 4, look: 'river' };
const SWAMP: Surface = { kind: 'swamp', x: 50, y: 20, r: 6 };

describe('地表資料', () => {
  const base = { version: MAP_VERSION, id: 't', name: 't', width: 1, height: 1, heights: [0, 0, 0, 0], obstacles: [], foliage: [] };
  const codeOf = (surfaces: unknown): string => {
    try {
      parseMap({ ...base, surfaces });
      return 'ok';
    } catch (e) {
      return e instanceof MapDataError ? e.code : 'other';
    }
  };

  it('可以讀取圓形和折線；種類、寬度或點不對就拒絕', () => {
    expect(codeOf([RIVER, FORD, SWAMP])).toBe('ok');
    expect(codeOf(undefined)).toBe('badSurface');
    expect(codeOf([{ ...SWAMP, kind: 'lava' }])).toBe('badSurface');
    expect(codeOf([{ ...RIVER, width: 0 }])).toBe('badSurface');
    expect(codeOf([{ kind: 'river', path: [[1, 1]], width: 3 }])).toBe('badSurface');
    expect(codeOf([{ ...FORD, look: 'lava' }])).toBe('badSurface');
    // 第 3 版沒有地表，仍然可以讀取
    expect(parseMap({ ...base, version: 3, surfaces: undefined }).surfaces).toEqual([]);
  });

  it('後面的形狀蓋過前面的：淺灘蓋在河流上', () => {
    const map = new SurfaceMap([RIVER, FORD, SWAMP], 80, 40);
    expect(map.kindAt(20, 10)).toBe('river');
    expect(map.kindAt(22.5, 10)).toBe('river');
    expect(map.kindAt(24, 10)).toBeNull();
    expect(map.kindAt(20, 30)).toBe('shallows');
    expect(map.lookAt(20, 30)).toEqual({ kind: 'shallows', look: 'river' });
    expect(map.kindAt(50, 20)).toBe('swamp');
  });
});

describe('站在沼澤或河流裡', () => {
  const field = (spawns: Parameters<typeof unit>[], surfaces: Surface[] = [RIVER, FORD, SWAMP]): Battle =>
    new Battle({ seed: 1, terrain: ground(80, 40), obstacles: [], surfaces, spawns: spawns.map((s) => unit(...s)), combat: false });

  /** 走 30 m 要多少拍 */
  const crossing = (y: number, surfaces: Surface[]): number => {
    const b = field([[1, 5, y, 'guard']], surfaces);
    b.enqueue(move([1], 35, y));
    let t = 0;
    while (t < 3000 && Math.abs(b.unit(1)!.pos.x - 35) > 0.3) {
      b.step();
      t++;
    }
    return t;
  };

  it('過河比較慢；從淺灘過去和沒有河一樣快', () => {
    const dry = crossing(10, []);
    expect(crossing(10, [RIVER])).toBeGreaterThan(dry + 30);
    expect(crossing(30, [RIVER, FORD])).toBeLessThanOrEqual(dry + 2);
  });

  it('在沼澤或河流裡不能站穩；淺灘可以', () => {
    const b = field([
      [1, 20, 10, 'guard'],
      [2, 50, 20, 'guard'],
      [3, 20, 30, 'guard'],
    ]);
    for (let i = 0; i < 120; i++) b.step();
    expect([b.unit(1)!.mired, b.unit(2)!.mired, b.unit(3)!.mired]).toEqual([true, true, false]);
    expect([b.unit(1)!.braced, b.unit(2)!.braced, b.unit(3)!.braced]).toEqual([false, false, true]);
  });

  it('遠程偏差在水裡乘上 1.5', () => {
    const archer = createUnit(unit(1, 10, 10, 'archer'));
    expect(spreadOf(archer)).toBe(UNIT_DEFS.archer.ranged!.spread);
    archer.mired = true;
    expect(spreadOf(archer)).toBeCloseTo(UNIT_DEFS.archer.ranged!.spread * SURFACE_RULES.spreadFactor, 9);
  });
});
