import { describe, expect, it } from 'vitest';
import { FrameClock } from '../src/app/frameClock';
import { createScenario } from '../src/app/p2Scenarios';
import { summarize } from '../src/app/stats';
import { DT, TICK_RATE } from '../src/sim/constants';
import { turnToward, wrapAngle } from '../src/sim/math';
import { unitPose } from '../src/view/unitPose';

describe('畫面位置', () => {
  it('兩拍之間任何時刻，腳底都剛好在地面上', () => {
    const { battle: b, driver } = createScenario('stress', 2);
    for (let i = 0; i < 20 * TICK_RATE; i++) {
      for (const c of driver!.commands(b)) b.enqueue(c);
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
