/** 游標地形說明（SPEC §3.6～§3.8） */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import { SURFACE_RULES } from '../src/sim/data/surface';
import { groundLines } from '../src/ui/groundInfo';
import { ground, unit } from './helpers';

describe('游標地形說明', () => {
  const b = new Battle({
    seed: 1,
    terrain: ground(60, 40),
    obstacles: [{ x: 40, y: 10, w: 4, h: 0.5, bottom: 0, top: 2, kind: 'wall' }],
    foliage: [{ x: 10, y: 30, r: 3, density: 0.6, kind: 'bushes' }],
    surfaces: [{ kind: 'swamp', x: 50, y: 30, r: 5 }, { kind: 'shallows', x: 50, y: 30, r: 1, look: 'swamp' }],
    spawns: [unit(1, 5, 5)],
    combat: true,
    vision: true,
  });

  it('列出視野和高度；空地沒有特別影響', () => {
    const lines = groundLines(b, { x: 6, y: 6 });
    expect(lines[0]).toContain('看得到');
    expect(lines[1]).toContain('1.0 m');
    expect(lines.at(-1)).toContain('空地');
    expect(groundLines(b, { x: 58, y: 38 })[0]).toContain('沒去過');
  });

  it('沼澤的影響用資料檔的數值', () => {
    const line = groundLines(b, { x: 53, y: 30 }).find((l) => l.startsWith('沼澤'))!;
    expect(line).toContain(`${Math.round(SURFACE_RULES.speed.swamp * 100)}%`);
    expect(line).toContain(`×${SURFACE_RULES.spreadFactor}`);
    expect(groundLines(b, { x: 50, y: 30 }).some((l) => l.startsWith('沼澤淺灘'))).toBe(true);
  });

  it('矮牆和灌木', () => {
    expect(groundLines(b, { x: 41, y: 10.2 }).some((l) => l.startsWith('矮牆'))).toBe(true);
    expect(groundLines(b, { x: 10, y: 30 }).some((l) => l.startsWith('灌木') && l.includes('1.8 m'))).toBe(true);
  });

  it('分階段：關閉沒有內容；簡要一行名稱；詳細只有文字；完整才有數值', () => {
    const at = { x: 53, y: 30 };
    expect(groundLines(b, at, 'off')).toEqual([]);
    expect(groundLines(b, at, 'brief')).toEqual(['沒去過・沼澤']);
    const detail = groundLines(b, at, 'detail');
    expect(detail.some((l) => l.startsWith('沼澤：') && !/\d/.test(l))).toBe(true);
    expect(detail.some((l) => l.startsWith('地面高度'))).toBe(false);
    const full = groundLines(b, at, 'full');
    expect(full.some((l) => l.startsWith('地面高度'))).toBe(true);
    expect(full.some((l) => l.startsWith('沼澤：') && l.includes('%'))).toBe(true);
    expect(groundLines(b, { x: 6, y: 6 }, 'brief')).toEqual(['看得到・空地']);
  });
});
