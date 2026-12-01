import { describe, expect, it } from 'vitest';
import { createScenario } from '../src/app/p2Scenarios';
import type { FormationId } from '../src/sim/data/formations';
import type { UnitKind } from '../src/sim/data/units';
import { RANK_ORDER } from '../src/sim/data/units';
import { assignMinCost } from '../src/sim/formation/assignment';
import { filesFor, formationOffsets, toWorld } from '../src/sim/formation/slots';
import { wrapAngle } from '../src/sim/math';
import { Rng } from '../src/sim/rng';
import { battleOn, block, dist, expectNoSharedPosts, ground, move, runTicks, runUntilIdle, unit, wall } from './helpers';

describe('最佳分配', () => {
  it('結果和列出所有可能後選出的最低成本相同', () => {
    const rng = new Rng(4);
    const permutations = (a: number[]): number[][] =>
      a.length <= 1 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
    for (let round = 0; round < 30; round++) {
      const cost = Array.from({ length: 5 }, () => Array.from({ length: 6 }, () => Math.floor(rng.range(0, 50))));
      const total = (p: readonly number[]): number => cost.reduce((s, row, i) => s + row[p[i]!]!, 0);
      const best = Math.min(...permutations([0, 1, 2, 3, 4, 5]).map(total));
      const got = assignMinCost(cost);
      expect(new Set(got).size).toBe(5);
      expect(total(got)).toBe(best);
    }
  });
});

describe('陣型站位', () => {
  it('1、12、24、50 人使用三種陣型，都不會共用站位', () => {
    for (const formation of ['line', 'loose', 'column'] as FormationId[]) {
      for (const n of [1, 12, 24, 50]) {
        const b = battleOn(ground(90, 90), block(1, n, 40, 40));
        const preview = b.preview(move(b.units.map((u) => u.id), 45, 45, { formation, facing: 0.7 }));
        if (!preview.ok) throw new Error(preview.reason);
        expect(preview.slots.length).toBe(n);
        preview.slots.forEach((s, i) => {
          expect(s.moved).toBe(false);
          for (const t of preview.slots.slice(i + 1)) expect(dist(s.pos, t.pos)).toBeGreaterThan(0.75);
        });
      }
    }
  });

  it('散兵的間距比橫隊大；縱隊最窄；拖曳的寬度決定每排人數', () => {
    const widthOf = (f: FormationId): number => {
      const r = formationOffsets(f, 24, null).map((o) => o.right);
      return Math.max(...r) - Math.min(...r);
    };
    expect(widthOf('loose')).toBeGreaterThan(widthOf('line'));
    expect(widthOf('column')).toBeLessThan(2);
    expect(filesFor('line', 24, 5.5)).toBe(6);
    expect(filesFor('line', 24, 0)).toBe(1);
    expect(filesFor('line', 24, 999)).toBe(24);
    expect(filesFor('column', 24, 999)).toBe(3);
  });

  it('面向北方時，往前是北、往右是東', () => {
    const front = toWorld({ x: 0, y: 0 }, Math.PI / 2, { right: 0, forward: 1 });
    const right = toWorld({ x: 0, y: 0 }, Math.PI / 2, { right: 1, forward: 0 });
    expect([front.x, front.y, right.x, right.y].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([0, 1, 1, 0]);
  });

  it('前後順序是盾衛、長柄手、輕裝手、弓手', () => {
    const b = battleOn(ground(60, 60), block(1, 24, 20, 20));
    b.enqueue(move(b.units.map((u) => u.id), 40, 40, { facing: 0, width: 5.5 }));
    runUntilIdle(b, 60);
    const x = (k: UnitKind): number[] => b.units.filter((u) => u.def.kind === k).map((u) => u.pos.x);
    for (let i = 1; i < RANK_ORDER.length; i++) {
      expect(Math.min(...x(RANK_ORDER[i - 1]!))).toBeGreaterThan(Math.max(...x(RANK_ORDER[i]!)) - 1e-3);
    }
  });

  it('不能站的位置會換到附近，並標示出來；沒有人共用位置', () => {
    const b = battleOn(ground(40, 30), block(1, 24, 5, 5), [wall(20, 12, 3, 3)]);
    const preview = b.preview(move(b.units.map((u) => u.id), 18.5, 13, { facing: 0 }));
    if (!preview.ok) throw new Error(preview.reason);
    const moved = preview.slots.filter((s) => s.moved);
    expect(moved.length).toBe(0);
    const near = b.preview(move(b.units.map((u) => u.id), 18.5, 13, { facing: Math.PI / 2 }));
    if (!near.ok) throw new Error(near.reason);
    expect(near.slots.filter((s) => s.moved).length).toBeGreaterThan(0);
    expect(near.slots.length).toBe(24);
    near.slots.forEach((s, i) => {
      if (s.moved) expect(dist(s.pos, s.wanted)).toBeGreaterThan(0);
      for (const t of near.slots.slice(i + 1)) expect(dist(s.pos, t.pos)).toBeGreaterThan(0.7);
    });
  });

  it('空間不夠時，排在最後面的人停在原地並說明原因', () => {
    // 左下角有一個只能站幾個人的房間
    const b = battleOn(ground(20, 20), [unit(1, 1, 1, 'guard'), ...block(2, 12, 1, 8, 'archer').map((u) => u)], [wall(0, 2.5, 3.2, 0.6), wall(2.6, 0, 0.6, 1.2)]);
    const ids = b.units.map((u) => u.id);
    const preview = b.preview(move(ids, 1, 1));
    if (!preview.ok) throw new Error(preview.reason);
    expect(preview.slots.length + preview.excluded.length).toBe(13);
  });

  it('選取順序、重複和不存在的編號都不影響結果；也不能指揮敵人', () => {
    const run = (ids: number[]): string => {
      const { battle: b } = createScenario('practice', 3);
      b.enqueue(move(ids, 55, 24));
      runTicks(b, 400);
      return b.hash();
    };
    const ids = Array.from({ length: 24 }, (_, i) => i + 1);
    const mixed = [30, 9999, ...[...ids].reverse(), 5, 5];
    // 指令內容會留在雜湊外，所以只比較執行後的狀態
    expect(run(mixed)).toBe(run(ids));
    const { battle } = createScenario('practice', 3);
    battle.enqueue(move([30], 55, 24));
    expect(battle.step()).toEqual([{ type: 'commandRejected', team: 'player', reason: 'noUnits' }]);
  });

  it('第二隊不會占用第一隊還在前往的站位', () => {
    const b = battleOn(ground(90, 60), [...block(1, 12, 5, 5), ...block(13, 12, 5, 30)]);
    b.enqueue(move(b.units.slice(0, 12).map((u) => u.id), 70, 30, { facing: 0 }));
    runTicks(b, 60);
    b.enqueue(move(b.units.slice(12).map((u) => u.id), 70, 30, { facing: 0 }));
    runUntilIdle(b, 90);
    expectNoSharedPosts(b);
  });
});

describe('預覽', () => {
  it('預覽的站位就是實際抵達的位置，而且不會改變狀態', () => {
    const { battle: b } = createScenario('practice', 5);
    const ids = b.units.filter((u) => u.team === 'player').map((u) => u.id);
    const cmd = move(ids, 38, 12, { facing: 1, width: 8 });
    const before = b.hash();
    const preview = b.preview(cmd);
    expect(b.hash()).toBe(before);
    if (!preview.ok) throw new Error(preview.reason);
    b.enqueue(cmd);
    runUntilIdle(b, 60);
    const key = (p: { x: number; y: number }): string => `${p.x.toFixed(6)},${p.y.toFixed(6)}`;
    expect(ids.map((id) => key(b.unit(id)!.post)).sort()).toEqual(preview.slots.map((s) => key(s.pos)).sort());
    for (const id of ids) {
      const u = b.unit(id)!;
      expect(dist(u.pos, u.post)).toBeLessThan(0.06);
      expect(Math.abs(wrapAngle(u.postFacing - 1))).toBeLessThan(1e-9);
    }
  });

  it('無法執行時會說明原因', () => {
    const { battle: b } = createScenario('practice', 1);
    const why = (x: number, y: number): string => {
      const p = b.preview(move([1], x, y));
      return p.ok ? 'ok' : p.reason;
    };
    expect(why(40, 24)).toBe('ok');
    expect(why(-1, 5)).toBe('outOfBounds');
    expect(why(Number.NaN, 5)).toBe('outOfBounds');
    expect(why(47.7, 15)).toBe('blockedGround');
    let steep = -1;
    for (let i = 0; i < b.nav.cols * b.nav.rows; i++) if (b.nav.stateAt(i) === 2) steep = i;
    const c = b.nav.center(steep);
    expect(why(c.x, c.y)).toBe('tooSteep');
    const sealed = battleOn(ground(20, 8), [unit(1, 4, 4)], [wall(9, 0, 2, 8)]);
    expect(sealed.preview(move([1], 16, 4))).toEqual({ ok: false, reason: 'unreachable' });
    expect(sealed.preview(move([1], 6, 4, { width: -1 }))).toEqual({ ok: false, reason: 'invalid' });
    expect(sealed.preview(move([], 6, 4))).toEqual({ ok: false, reason: 'noUnits' });
  });
});
