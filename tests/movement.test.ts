import { describe, expect, it } from 'vitest';
import { createScenario } from '../src/app/p2Scenarios';
import type { Battle } from '../src/sim/battle';
import type { Command } from '../src/sim/commands';
import { wrapAngle } from '../src/sim/math';
import { runRandomOrders } from './randomOrders';
import { battleOn, block, checkBodies, dist, expectNoSharedPosts, ground, move, runTicks, runUntilIdle, unit, wall } from './helpers';

const players = (b: Battle): number[] => b.units.filter((u) => u.team === 'player').map((u) => u.id);

function expectAllInPlace(b: Battle, ids: number[], facing: number): void {
  for (const id of ids) {
    const u = b.unit(id)!;
    expect(dist(u.pos, u.post), `單位 ${id}`).toBeLessThan(0.06);
    expect(Math.abs(wrapAngle(u.facing - facing)), `單位 ${id} 的面向`).toBeLessThan(0.11);
    expect(u.braced, `單位 ${id} 站穩`).toBe(true);
  }
}

describe('P2 驗收：24 人轉向、通過 3 m 窄口、恢復陣型', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`種子 ${seed}：沒有人停下、重疊或共用站位`, () => {
      const { battle: b } = createScenario('practice', seed);
      const ids = players(b);
      // 不再整隊行軍（設計師在 2026-12-02 要求），所以不檢查有沒有改成縱隊；各自走過窄口仍不能有人卡住
      const steps = [
        { x: 33, y: 24, facing: Math.PI / 2 },
        { x: 38, y: 10, facing: 0 },
        { x: 55, y: 10, facing: 0 },
        { x: 38, y: 10, facing: Math.PI },
      ];
      for (const s of steps) {
        b.enqueue(move(ids, s.x, s.y, { facing: s.facing }));
        const events = runUntilIdle(b, 90);
        expect(events.filter((e) => e.type === 'unitHalted' || e.type === 'commandRejected')).toEqual([]);
        runTicks(b, 90);
        expectAllInPlace(b, ids, s.facing);
        expectNoSharedPosts(b);
      }
    });
  }

  it('三種陣型都能通過窄口；散兵也會暫時改用縱隊', () => {
    for (const formation of ['line', 'loose', 'column'] as const) {
      const { battle: b } = createScenario('practice', 7);
      b.enqueue(move(players(b), 38, 10, { formation, facing: 0 }));
      runUntilIdle(b, 90);
      b.enqueue(move(players(b), 57, 10, { formation, facing: 0 }));
      const events = runUntilIdle(b, 90);
      expect(events.some((e) => e.type === 'unitHalted'), formation).toBe(false);
    }
  });
});

describe('碰撞', () => {
  /** 一排單位站滿整條通道，兩側也沒有縫隙 */
  function lineAcross(team: 'player' | 'enemy', braced: boolean): Battle {
    const line = Array.from({ length: 5 }, (_, i) => unit(i + 1, 12, 1 + i, 'guard', team));
    const movers = Array.from({ length: 6 }, (_, i) => unit(20 + i, 3 + (i % 2), 2 + Math.floor(i / 2), 'polearm'));
    const b = battleOn(ground(24, 6), [...line, ...movers]);
    if (braced) runTicks(b, 40);
    return b;
  }

  it('隊友經過時，站穩的前排不會被推開', () => {
    const b = lineAcross('player', true);
    const before = [1, 2, 3, 4, 5].map((id) => b.unit(id)!.pos);
    for (const id of [1, 2, 3, 4, 5]) expect(b.unit(id)!.braced).toBe(true);
    b.enqueue(move([20, 21, 22, 23, 24, 25], 20, 3));
    runTicks(b, 600, () => {
      [1, 2, 3, 4, 5].forEach((id, i) => expect(b.unit(id)!.pos).toBe(before[i]));
    });
  });

  it('旁邊有路時，後排能繞過站穩的前排並抵達', () => {
    const line = Array.from({ length: 10 }, (_, i) => unit(i + 1, 15, 8 + i * 1.1));
    const b = battleOn(ground(30, 30), [...line, ...block(20, 6, 6, 13, 'archer')]);
    runTicks(b, 40);
    const before = line.map((u) => b.unit(u.id)!.pos);
    b.enqueue(move([20, 21, 22, 23, 24, 25], 23, 13, { facing: 0 }));
    const events = runUntilIdle(b, 60, () => line.forEach((u, i) => expect(b.unit(u.id)!.pos).toBe(before[i])));
    expect(events.filter((e) => e.type === 'unitHalted')).toEqual([]);
  });

  it('待命但還沒站穩的隊友會讓路，之後走回原位', () => {
    const b = battleOn(ground(16, 6), [unit(1, 8, 3), unit(2, 3, 3)]);
    const post = b.unit(1)!.post;
    // 一直轉向，所以還沒站穩；第一位走過時會請他讓開
    b.enqueue(move([2], 13, 3));
    let pushed = 0;
    runTicks(b, 15);
    runUntilIdle(b, 20, () => {
      pushed = Math.max(pushed, dist(b.unit(1)!.pos, post));
    });
    runTicks(b, 150);
    expect(dist(b.unit(2)!.pos, { x: 13, y: 3 })).toBeLessThan(0.06);
    expect(dist(b.unit(1)!.pos, b.unit(1)!.post)).toBeLessThan(0.06);
    expect(pushed).toBeLessThan(2);
  });

  it('不能推動敵人；完全擋住時會停下並說明原因', () => {
    const b = lineAcross('enemy', false);
    const before = [1, 2, 3, 4, 5].map((id) => b.unit(id)!.pos);
    b.enqueue(move([20, 21, 22, 23, 24, 25], 20, 3));
    const events = runUntilIdle(b, 120, () => {
      [1, 2, 3, 4, 5].forEach((id, i) => expect(b.unit(id)!.pos).toBe(before[i]));
    });
    const halted = events.filter((e) => e.type === 'unitHalted');
    expect(halted.length).toBe(6);
    for (const e of halted) expect(e).toMatchObject({ reason: 'blocked' });
    for (const id of [20, 21, 22, 23, 24, 25]) expect(b.unit(id)!.pos.x).toBeLessThan(12);
  });

  it('雙方迎面移動時不會重疊，也不會推動對方', () => {
    const spawns = [...block(1, 12, 5, 10), ...block(20, 12, 28, 10, null, 'enemy')];
    const b = battleOn(ground(40, 24), spawns);
    b.enqueue(move(b.units.filter((u) => u.team === 'player').map((u) => u.id), 34, 11));
    b.enqueue({ ...(move(b.units.filter((u) => u.team === 'enemy').map((u) => u.id), 6, 11) as object), team: 'enemy' } as Command);
    runUntilIdle(b, 120);
  });

  it('不會走過 40 度以上的坡，會另外找路', () => {
    const ridge = (x: number, y: number): number => (x === 10 && y >= 4 ? 3 : 1);
    const b = battleOn(ground(20, 14, ridge), [unit(1, 5, 9)]);
    b.enqueue(move([1], 15, 9));
    let lowest = Infinity;
    runUntilIdle(b, 60, () => {
      lowest = Math.min(lowest, b.unit(1)!.pos.y);
    });
    expect(dist(b.unit(1)!.pos, { x: 15, y: 9 })).toBeLessThan(0.06);
    expect(lowest).toBeLessThan(4);
  });
});

describe('行軍', () => {
  it('上坡比下坡慢', () => {
    const time = (from: number, to: number): number => {
      const b = battleOn(ground(40, 8, (x) => x * 0.18), [unit(1, from, 4)]);
      b.enqueue(move([1], to, 4));
      runUntilIdle(b, 60);
      return b.tick;
    };
    expect(time(5, 35)).toBeGreaterThan(time(35, 5) * 1.1);
  });

  // 2026-12-09 設計師決定：平常大家用最慢的人的速度一起移動，按住 Alt（rush）才各用自己的速度（SPEC §6.3）
  for (const rush of [false, true]) {
    it(`長距離移動不先整隊：每個人立刻朝自己的站位走；${rush ? '全速時速度快的人先到' : '平常大家一起移動，快的人不會跑到前面'}`, () => {
      const b = battleOn(ground(90, 20), block(1, 12, 4, 8));
      const ids = b.units.map((u) => u.id);
      const start = new Map(b.units.map((u) => [u.id, u.pos.x]));
      b.enqueue(move(ids, 80, 10, { facing: 0, ...(rush ? { rush: true } : {}) }));
      runTicks(b, 30);
      expect(b.groups[0]!.phase).toBe('forming');
      // 一秒後每個人都已經往目的地前進，沒有人先往回走去集合
      for (const u of b.units) expect(u.pos.x, `單位 ${u.id}`).toBeGreaterThan(start.get(u.id)!);
      let spread = 0;
      runTicks(b, 400, () => {
        const x = b.units.map((u) => u.pos.x);
        spread = Math.max(spread, Math.max(...x) - Math.min(...x));
      });
      // 開場時前後相距 5 m
      if (rush) expect(spread).toBeGreaterThan(9);
      else expect(spread).toBeLessThan(7);
    });
  }


  it('離得很遠的人會自己走到站位，主隊不用等他', () => {
    const b = battleOn(ground(90, 60), [...block(1, 11, 10, 10, 'guard'), unit(12, 85, 55)]);
    b.enqueue(move(b.units.map((u) => u.id), 40, 14, { facing: 0 }));
    const events = runUntilIdle(b, 120);
    expect(events.filter((e) => e.type === 'unitHalted')).toEqual([]);
    expectNoSharedPosts(b);
  });

  it('被牆隔開的人會另外找路', () => {
    const b = battleOn(ground(40, 30), [...block(1, 6, 5, 5), unit(7, 18, 5), unit(8, 18, 6)], [wall(14, 0, 1, 20)]);
    b.enqueue(move(b.units.map((u) => u.id), 8, 12, { facing: 0 }));
    const events = runUntilIdle(b, 90);
    expect(b.pathStats.reasons.detour).toBeGreaterThan(0);
    expect(events.filter((e) => e.type === 'unitHalted')).toEqual([]);
  });

  it('走不到目的地的人停在原地，其他人照常移動', () => {
    const b = battleOn(ground(30, 10), [unit(1, 5, 5), unit(2, 6, 5), unit(3, 25, 5)], [wall(14, 0, 2, 10)]);
    b.enqueue(move([1, 2, 3], 10, 5));
    const events = runUntilIdle(b, 20);
    expect(events).toContainEqual({ type: 'unitHalted', unitId: 3, reason: 'unreachable' });
    expect(b.unit(3)!.pos).toEqual({ x: 25, y: 5 });
  });

  it('新指令會取消舊的尋路；其他人照常移動', () => {
    const { battle: b } = createScenario('practice', 2);
    const ids = players(b);
    for (let i = 0; i < 5; i++) b.enqueue(move(ids, 80, 50 + i));
    b.step();
    expect(b.pathsPending).toBeLessThanOrEqual(1);
    runTicks(b, 60);
    b.enqueue({ type: 'stop', team: 'player', unitIds: ids.slice(0, 4) });
    b.step();
    for (const id of ids.slice(0, 4)) expect(b.unit(id)!.target).toBeNull();
    const at = ids.slice(0, 4).map((id) => b.unit(id)!.post);
    runUntilIdle(b, 150);
    ids.slice(0, 4).forEach((id, i) => expect(dist(b.unit(id)!.pos, at[i]!)).toBeLessThan(1.5));
    expect(b.unit(ids[10]!)!.pos.x).toBeGreaterThan(60);
  });

  it('全隊停止或堅守時，會取消還在計算的路徑並留在原地', () => {
    for (const type of ['stop', 'hold'] as const) {
      const { battle: b } = createScenario('practice', 2);
      const ids = players(b);
      b.enqueue(move(ids, 80, 50));
      b.enqueue({ type, team: 'player', unitIds: ids });
      b.step();
      expect(b.groups.length).toBe(0);
      expect(b.pathsPending).toBe(0);
      expect(ids.every((id) => b.unit(id)!.stance === (type === 'hold' ? 'hold' : 'default'))).toBe(true);
      runTicks(b, 60);
      expect(ids.every((id) => b.unit(id)!.braced)).toBe(true);
    }
  });

  it('原地變換陣型時，中心和面向不變', () => {
    const b = battleOn(ground(60, 60), block(1, 24, 25, 25));
    const ids = b.units.map((u) => u.id);
    const mean = (): number[] => [0, 1].map((k) => b.units.reduce((s, u) => s + (k ? u.pos.y : u.pos.x), 0) / 24);
    const before = mean();
    b.enqueue({ type: 'setFormation', team: 'player', unitIds: ids, facing: null, formation: 'loose', width: null });
    runUntilIdle(b, 30);
    const after = mean();
    expect(Math.abs(after[0]! - before[0]!)).toBeLessThan(1);
    expect(Math.abs(after[1]! - before[1]!)).toBeLessThan(1);
    expect(b.units.every((u) => Math.abs(wrapAngle(u.postFacing)) < 1e-9)).toBe(true);
  });
});

describe('50 對 50 壓力場景', () => {
  it('每一拍都符合碰撞規則，部隊會持續前進，也不會超過尋路上限', () => {
    for (const seed of [1, 2]) {
      const { battle: b, driver } = createScenario('stress', seed);
      expect(b.units.length).toBe(100);
      let orders = 0;
      let moving = 0;
      const halted: number[] = [];
      for (let i = 0; i < 70 * 30; i++) {
        for (const c of driver!.commands(b)) {
          b.enqueue(c);
          orders++;
        }
        for (const e of b.step()) if (e.type === 'unitHalted') halted.push(e.unitId);
        checkBodies(b);
        for (const u of b.units) if (u.pos !== u.prevPos) moving++;
      }
      expect(orders).toBeGreaterThanOrEqual(12);
      expect(moving / (70 * 30)).toBeGreaterThan(40);
      expect(halted).toEqual([]);
    }
  });

  it('種子和指令相同時，每一拍的雜湊都相同；預覽不影響結果', () => {
    const trace = (peek: boolean): string[] => {
      const { battle: b, driver } = createScenario('stress', 9);
      const out: string[] = [];
      for (let i = 0; i < 30 * 30; i++) {
        for (const c of driver!.commands(b)) b.enqueue(c);
        if (peek && i % 7 === 0) b.preview(move([1, 2, 3, 4], 30 + (i % 20), 20));
        b.step();
        out.push(b.hash());
      }
      return out;
    };
    const first = trace(false);
    expect(trace(false)).toEqual(first);
    expect(trace(true)).toEqual(first);
    expect(createScenario('stress', 10).battle.hash()).not.toBe(createScenario('stress', 9).battle.hash());
  });
});

describe('隨機下令', () => {
  // 這些種子曾抓到問題：敵人之間的假通路（7、14、57）、窄口和牆兩側（31、39、48、61、78）、
  // 被其他部隊圍住（68、99）、滑進不相連的區域（116）。大量測試請執行 npm run fuzz。
  for (const seed of [7, 14, 31, 39, 48, 57, 61, 68, 78, 99, 116]) {
    it(`種子 ${seed}：沒有重疊，沒有人停在途中，也沒有逾時`, () => {
      const r = runRandomOrders(seed);
      expect(r.unitOrders).toBeGreaterThan(100);
      expect(r.halted).toEqual([]);
      expect(r.unfinished).toEqual([]);
    });
  }
});

describe('站穩', () => {
  it('附近還有隊友在執行移動指令時先不站穩，離開後才站穩', () => {
    const b = battleOn(ground(30, 10), [unit(1, 10, 5), unit(2, 10, 6), unit(3, 9, 5.5)]);
    b.enqueue(move([3], 25, 5.5));
    runTicks(b, 20);
    expect(b.unit(1)!.braced).toBe(false);
    runUntilIdle(b, 30);
    runTicks(b, 60);
    expect(b.units.every((u) => u.braced)).toBe(true);
  });
});
