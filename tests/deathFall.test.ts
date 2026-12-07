import { describe, expect, it } from 'vitest';
import { chooseFall } from '../src/view/figures/deathFall';
import { GORE } from '../src/view/fx/goreConfig';
import motion from '../src/view/figures/motionData.json';

const at = { x: 0, y: 0 };
/** 面向東（+x）：左邊是 +y，右邊是 -y */
const east = 0;
const melee = (x: number, y: number, amount = 10) => ({ by: 'melee' as const, amount, from: { x, y } });

describe('陣亡時往哪裡倒（SPEC §10）', () => {
  it('從前面打來往後倒，從背後打來往前倒', () => {
    expect(['classic', 'back']).toContain(chooseFall(1, 100, at, east, melee(2, 0)).fall);
    expect(chooseFall(1, 100, at, east, melee(-2, 0)).fall).toBe('fwd');
    // 轉了方向也一樣看相對的方向
    expect(chooseFall(1, 100, at, Math.PI / 2, melee(0, -2)).fall).toBe('fwd');
  });

  it('從左邊打來往右倒，從右邊打來往左倒', () => {
    expect(chooseFall(1, 100, at, east, melee(0, 2)).fall).toBe('right');
    expect(chooseFall(1, 100, at, east, melee(0, -2)).fall).toBe('left');
  });

  it('兩種往後倒依人輪流，同一個人永遠一樣', () => {
    const falls = new Set(Array.from({ length: 40 }, (_, i) => chooseFall(i, 100, at, east, melee(2, 0)).fall));
    expect(falls).toEqual(new Set(['classic', 'back']));
    expect(chooseFall(7, 100, at, east, melee(2, 0))).toEqual(chooseFall(7, 100, at, east, melee(2, 0)));
  });

  it('爆炸或很重的近戰被擊飛，並轉身面向打來的方向', () => {
    const blast = chooseFall(1, 100, at, east, { by: 'blast', amount: 5, from: { x: 0, y: -3 } });
    expect(blast.fall).toBe('fly');
    expect(blast.facing).toBeCloseTo(-Math.PI / 2);
    const heavy = chooseFall(1, 100, at, east, melee(-2, 0, 100 * GORE.fall.flyRatio));
    expect(heavy.fall).toBe('fly');
    expect(heavy.facing).toBeCloseTo(Math.PI);
    expect(chooseFall(1, 100, at, east, melee(-2, 0, 100 * GORE.fall.flyRatio - 1)).fall).toBe('fwd');
    // 弓箭不會擊飛
    expect(chooseFall(1, 100, at, east, { by: 'projectile', amount: 100, from: { x: 0, y: 2 } }).fall).toBe('right');
  });

  it('燒死或不知道從哪裡來的，往後倒，不轉身', () => {
    expect(chooseFall(1, 100, at, east, null).facing).toBeNull();
    expect(['classic', 'back']).toContain(chooseFall(1, 100, at, east, { by: 'burn', amount: 5, from: { x: 3, y: 0 } }).fall);
    expect(['classic', 'back']).toContain(chooseFall(1, 100, at, east, { by: 'melee', amount: 5, from: null }).fall);
  });

  it('動作資料：每個方向的倒地都往對的方向倒（方塊人面向 +x、右手在 +z）', () => {
    const end = (k: keyof typeof motion.clips) => motion.clips[k].frames.at(-1)!;
    expect(end('deathFwd')[0]).toBeGreaterThan(0.5);
    expect(end('deathBack')[0]).toBeLessThan(-0.5);
    expect(end('deathFly')[0]).toBeLessThan(-0.5);
    expect(end('deathRight')[2]).toBeGreaterThan(0.5);
    expect(end('deathLeft')[2]).toBeLessThan(-0.5);
  });
});
