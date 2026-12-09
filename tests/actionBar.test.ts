/** 動作條（SPEC §7.6）：準備、恢復、踉蹌和倒地的顯示 */
import { describe, expect, it } from 'vitest';
import { POISE_RULES } from '../src/sim/data/combat';
import { ACTION_BAR_FLASH, actionBar } from '../src/view/actionBar';

const T = (s: number): number => Math.round(s * 30);
const idle = { status: 'active' as const, action: null, stumbleUntil: 0, riseUntil: 0 };
const act = (phase: 'windup' | 'recovery', ticksLeft: number, ticksTotal: number) =>
  ({ ...idle, action: { kind: 'melee' as const, targetId: 2, phase, ticksLeft, ticksTotal } });

describe('動作條', () => {
  it('沒在做事、陣亡時不顯示', () => {
    expect(actionBar(idle, 100)).toBeNull();
    expect(actionBar({ ...act('windup', 5, 10), status: 'dead' }, 100)).toBeNull();
  });

  it('準備從左往右填滿，恢復從右往左退掉', () => {
    expect(actionBar(act('windup', 10, 10), 0)).toEqual({ kind: 'windup', fill: 0, flash: false });
    expect(actionBar(act('windup', 3, 12), 0)!.fill).toBeCloseTo(0.75);
    expect(actionBar(act('recovery', 3, 12), 0)).toEqual({ kind: 'recovery', fill: 0.25, flash: false });
  });

  it('踉蹌：一開始閃紅、整條滿，之後紅色倒數到 0', () => {
    const start = 100;
    const u = { ...act('recovery', 5, 10), stumbleUntil: start + T(POISE_RULES.stumble) };
    expect(actionBar(u, start)).toEqual({ kind: 'stumble', fill: 1, flash: true });
    const after = actionBar(u, start + T(ACTION_BAR_FLASH))!;
    expect(after.flash).toBe(false);
    expect(after.fill).toBeLessThan(1);
    expect(actionBar(u, start + T(POISE_RULES.stumble) - 1)!.fill).toBeGreaterThan(0);
    // 踉蹌結束後回到原本的動作
    expect(actionBar(u, start + T(POISE_RULES.stumble))!.kind).toBe('recovery');
  });

  it('倒地：倒地加爬起來一起倒數，優先於其他狀態', () => {
    const start = 100;
    const total = T(POISE_RULES.down) + T(POISE_RULES.rise);
    const u = { ...idle, stumbleUntil: start + 5, riseUntil: start + total };
    expect(actionBar(u, start)).toEqual({ kind: 'down', fill: 1, flash: true });
    expect(actionBar(u, start + total / 2)).toEqual({ kind: 'down', fill: 0.5, flash: false });
    expect(actionBar(u, start + total)).toBeNull();
  });
});
