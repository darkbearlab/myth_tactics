import { describe, expect, it } from 'vitest';
import { battleOn, dist, ground, move, unit } from './helpers';

/**
 * 一起移動（設計師在 2026-12-09 決定，SPEC §6.3）：同一道移動指令的人都用最慢的人的速度，並排出發就差不多同時到達；
 * 按住 Alt（rush）時每個人用自己的速度前往。
 */
function arrivals(rush: boolean): Map<number, number> {
  // 盾衛 2.4 m/s、輕裝手 3.8 m/s、弓手 3 m/s，並排走 30 m
  const b = battleOn(ground(60, 40), [unit(1, 5, 18, 'guard'), unit(2, 5, 20, 'skirmisher'), unit(3, 5, 22, 'archer')]);
  b.enqueue(move([1, 2, 3], 35, 20, { formation: 'loose', ...(rush ? { rush: true } : {}) }));
  const arrived = new Map<number, number>();
  for (let t = 0; t < 30 * 30 && arrived.size < 3; t++) {
    b.step();
    for (const u of b.units) if (!arrived.has(u.id) && dist(u.pos, { x: 35, y: 20 }) < 3) arrived.set(u.id, t / 30);
  }
  return arrived;
}

describe('整隊移動的速度', () => {
  it('平常：快的人放慢，大家差不多一起到達', () => {
    const t = arrivals(false);
    expect(t.size).toBe(3);
    const times = [...t.values()];
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(1.5);
  });

  it('按住 Alt：每個人用自己的速度，快的人先到很多', () => {
    const t = arrivals(true);
    expect(t.size).toBe(3);
    expect(t.get(1)! - t.get(2)!).toBeGreaterThan(3);
  });
});
