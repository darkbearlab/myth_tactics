import { describe, expect, it } from 'vitest';
import { FrameClock } from '../src/app/frameClock';
import { createP1Battle, P1Patrol } from '../src/app/p1Scenario';
import { summarize } from '../src/app/stats';
import type { Battle } from '../src/sim/battle';
import { DT, TICK_RATE } from '../src/sim/constants';
import { turnToward, wrapAngle } from '../src/sim/math';
import { unitPose } from '../src/view/unitPose';

/** 跑 seconds 秒，回傳每一拍的雜湊 */
function trace(seed: number, seconds: number, eachTick?: (b: Battle) => void): string[] {
  const b = createP1Battle(seed);
  const patrol = new P1Patrol();
  const out: string[] = [];
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    for (const c of patrol.commands(b)) b.enqueue(c);
    b.step();
    eachTick?.(b);
    out.push(b.hash());
  }
  return out;
}

describe('決定論（SPEC P1 驗收）', () => {
  it('種子和指令相同時，60 秒內每一拍的狀態雜湊都相同', () => {
    expect(trace(42, 60)).toEqual(trace(42, 60));
  });

  it('種子不同時，從第一拍開始就不同', () => {
    expect(trace(42, 1)[0]).not.toBe(trace(43, 1)[0]);
  });

  it('畫面查詢（地形、點選、插值、雜湊）不會改變結果', () => {
    const queried = trace(7, 5, (b) => {
      b.hash();
      b.terrain.raycast({ x: 5, y: 5, z: 30 }, { x: 60, y: 40, z: -5 });
      for (const u of b.units) unitPose(u, b.terrain, 0.37);
    });
    expect(queried).toEqual(trace(7, 5));
  });

  it('還沒執行的指令也包含在雜湊裡', () => {
    const a = createP1Battle(1);
    const before = a.hash();
    a.enqueue({ type: 'move', unitIds: [1], point: { x: 20, y: 20 } });
    expect(a.hash()).not.toBe(before);
  });
});

describe('P1 壓力場景', () => {
  it('100 個單位在 60 秒內每一拍都在移動，而且不會離開地圖', () => {
    const b = createP1Battle(1);
    const patrol = new P1Patrol();
    expect(b.units.length).toBe(100);
    for (let i = 0; i < 60 * TICK_RATE; i++) {
      for (const c of patrol.commands(b)) b.enqueue(c);
      b.step();
      for (const u of b.units) {
        if (u.pos.x === u.prevPos.x && u.pos.y === u.prevPos.y) throw new Error(`第 ${i} 拍：單位 ${u.id} 停止移動`);
        if (!b.terrain.contains(u.pos.x, u.pos.y)) throw new Error(`第 ${i} 拍：單位 ${u.id} 離開地圖`);
      }
    }
  });
});

describe('移動指令', () => {
  it('選取順序、重複和不存在的編號都不影響結果', () => {
    const run = (ids: number[]): string[] => {
      const b = createP1Battle(3);
      b.enqueue({ type: 'move', unitIds: ids, point: { x: 50, y: 30 } });
      const out: string[] = [];
      for (let i = 0; i < 60; i++) {
        b.step();
        out.push(b.hash());
      }
      return out;
    };
    expect(run([9, 3, 3, 1, 9999])).toEqual(run([1, 3, 9]));
  });

  it('下令後再修改原本的物件，不會影響 sim', () => {
    const run = (mutate: boolean): string => {
      const b = createP1Battle(3);
      const cmd = { type: 'move' as const, unitIds: [1, 2], point: { x: 40, y: 20 } };
      b.enqueue(cmd);
      if (mutate) {
        cmd.unitIds.push(3);
        cmd.point.x = 1;
      }
      b.step();
      return b.hash();
    };
    expect(run(true)).toBe(run(false));
  });

  it('整群維持相對位置；點在角落時，整群一起留在地圖內', () => {
    const b = createP1Battle(5);
    const ids = b.units.slice(0, 25).map((u) => u.id);
    const before = b.units.slice(0, 25).map((u) => ({ ...u.pos }));
    b.enqueue({ type: 'move', unitIds: ids, point: { x: 96, y: 64 } });
    b.step();
    b.units.slice(0, 25).forEach((u, i) => {
      expect(b.terrain.contains(u.goal!.x, u.goal!.y)).toBe(true);
      expect(u.goal!.x - b.units[0]!.goal!.x).toBeCloseTo(before[i]!.x - before[0]!.x, 9);
      expect(u.goal!.y - b.units[0]!.goal!.y).toBeCloseTo(before[i]!.y - before[0]!.y, 9);
    });
  });

  it('會剛好抵達目的地，並回報一次', () => {
    const b = createP1Battle(5);
    const u = b.units[0]!;
    const goal = { x: u.pos.x + 3, y: u.pos.y };
    b.enqueue({ type: 'move', unitIds: [u.id], point: goal });
    let arrivals = 0;
    for (let i = 0; i < 60; i++) for (const e of b.step()) if (e.type === 'arrived') arrivals++;
    expect(arrivals).toBe(1);
    expect(u.pos.x).toBeCloseTo(goal.x, 9);
    expect(u.goal).toBeNull();
  });

  it('目的地在地圖外、數字不合法或沒有有效單位時，會拒絕並說明原因', () => {
    const reject = (unitIds: number[], x: number) => {
      const b = createP1Battle(1);
      b.enqueue({ type: 'move', unitIds, point: { x, y: 5 } });
      return b.step().map((e) => (e.type === 'commandRejected' ? e.reason : e.type));
    };
    expect(reject([1], -1)).toEqual(['outOfBounds']);
    expect(reject([1], Number.NaN)).toEqual(['outOfBounds']);
    expect(reject([], 5)).toEqual(['noUnits']);
    expect(reject([9999], 5)).toEqual(['noUnits']);
  });
});

describe('畫面位置', () => {
  it('兩拍之間任何時刻，腳底都剛好在地面上', () => {
    const b = createP1Battle(2);
    const patrol = new P1Patrol();
    for (let i = 0; i < 20 * TICK_RATE; i++) {
      for (const c of patrol.commands(b)) b.enqueue(c);
      b.step();
      if (i % 10 !== 0) continue;
      for (const u of b.units) {
        for (const alpha of [0, 0.3, 0.7, 1]) {
          const { foot } = unitPose(u, b.terrain, alpha);
          expect(foot.z).toBe(b.terrain.heightAt(foot.x, foot.y));
        }
      }
    }
  });

  it('轉向會走較短的一邊，不會繞一大圈', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(turnToward(3.1, -3.1, 0.05)).toBeCloseTo(3.15 - 2 * Math.PI, 12);
    expect(turnToward(0, 1, 5)).toBe(1);
  });
});

describe('固定節拍', () => {
  it('不論畫面更新率是多少，10 秒都會推進 300 拍', () => {
    for (const fps of [30, 60, 75, 144]) {
      const clock = new FrameClock(8);
      let steps = 0;
      for (let i = 0; i < fps * 10; i++) steps += clock.advance(1 / fps);
      expect(steps, `${fps} fps`).toBe(300);
    }
  });

  it('暫停時不推進；0.5 倍速時推進一半', () => {
    const clock = new FrameClock(8);
    clock.paused = true;
    expect(clock.advance(1)).toBe(0);
    clock.paused = false;
    clock.speed = 0.5;
    let steps = 0;
    for (let i = 0; i < 600; i++) steps += clock.advance(1 / 60);
    expect(steps).toBe(150);
  });

  it('卡住太久時限制推進次數，並記錄捨棄的時間', () => {
    const clock = new FrameClock(5);
    expect(clock.advance(1)).toBe(5);
    expect(clock.droppedSeconds).toBeCloseTo(25 * DT, 9);
    expect(clock.alpha).toBeGreaterThanOrEqual(0);
    expect(clock.alpha).toBeLessThanOrEqual(1);
  });
});

describe('效能統計', () => {
  it('平均、第 95 百分位和最大值正確', () => {
    const s = summarize(Array.from({ length: 100 }, (_, i) => 100 - i));
    expect(s).toEqual({ count: 100, avg: 50.5, p95: 95, max: 100 });
    expect(summarize([]).count).toBe(0);
  });
});
