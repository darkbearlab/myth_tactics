import { describe, expect, it } from 'vitest';
import type { Store } from '../src/app/save';
import { loadPaint, savePaint } from '../src/app/save';
import { PAINT_SHADERS, paintRadius } from '../src/view/paintPass';
import { PAINT, PAINT_MAX_RADIUS } from '../src/view/viewConfig';

function memory(): Store & { value: string | null } {
  const store = {
    value: null as string | null,
    getItem: () => store.value,
    setItem: (_key: string, value: string) => {
      store.value = value;
    },
  };
  return store;
}

describe('厚塗濾鏡（SPEC §10.2）', () => {
  it('沒有存過是關閉，存了再讀回來一樣', () => {
    const store = memory();
    expect(loadPaint(store)).toBe(false);
    savePaint(store, true);
    expect(loadPaint(store)).toBe(true);
    savePaint(store, false);
    expect(loadPaint(store)).toBe(false);
  });

  it('瀏覽器不能存檔時視為關閉，也不會出錯', () => {
    const broken: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadPaint(broken)).toBe(false);
    expect(() => savePaint(broken, true)).not.toThrow();
    expect(loadPaint(null)).toBe(false);
  });

  it('筆觸半徑跟著畫面高度等比例放大，但不超過迴圈上限，也不小於 1', () => {
    expect(paintRadius(PAINT.world.radius, 1080)).toBeCloseTo(PAINT.world.radius);
    expect(paintRadius(PAINT.moving.radius, 2160)).toBe(Math.min(PAINT_MAX_RADIUS, PAINT.moving.radius * 2));
    expect(paintRadius(PAINT.world.radius, 10000)).toBe(PAINT_MAX_RADIUS);
    expect(paintRadius(PAINT.world.radius, 10)).toBe(1);
  });

  it('世界的筆觸比人物大，人物才不會被抹掉', () => {
    expect(PAINT.world.radius).toBeGreaterThan(PAINT.moving.radius);
    expect(PAINT.world.radius).toBeLessThanOrEqual(PAINT_MAX_RADIUS);
  });

  it('著色器沒有把 GLSL 的保留字當變數名稱（會編譯失敗）', () => {
    const reserved = ['patch', 'sample', 'input', 'output', 'filter', 'active', 'common', 'partition', 'superp', 'centroid', 'flat', 'smooth', 'layout', 'resource', 'buffer', 'shared'];
    for (const src of PAINT_SHADERS) {
      for (const word of reserved) expect(src).not.toMatch(new RegExp(`\b(float|vec[234]|int|bool|mat[234])\s+${word}\b`));
    }
  });

  it('藏色取色環三角的另外兩色、不改亮度：著色器的算法照搬到這裡驗算', () => {
    expect(PAINT_SHADERS[0]).toContain('h < 0.5 ? c.gbr : c.brg');
    const LUMA = [0.2126, 0.7152, 0.0722];
    const luma = (c: number[]): number => c.reduce((s, v, i) => s + v * LUMA[i]!, 0);
    const hidden = (c: number[], h: number): number[] => {
      const turned = h < 0.5 ? [c[1]!, c[2]!, c[0]!] : [c[2]!, c[0]!, c[1]!];
      const tl = luma(turned);
      const tint = turned.map((v) => tl + (v - tl) * PAINT.hiddenChroma);
      const target = tint.map((v) => (v * luma(c)) / luma(tint));
      return target;
    };
    const hue = (c: number[]): number => {
      const [r, g, b] = c as [number, number, number];
      return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
    };
    for (const c of [[0.3, 0.25, 0.2], [0.05, 0.12, 0.06], [0.1, 0.11, 0.16]]) {
      for (const h of [0.2, 0.8]) {
        const out = hidden(c, h);
        expect(luma(out)).toBeCloseTo(luma(c), 10);
        // 色相差 120 度（色環三角）
        const diff = (((hue(out) - hue(c)) % 360) + 360) % 360;
        expect(Math.min(Math.abs(diff - 120), Math.abs(diff - 240))).toBeLessThan(1);
      }
    }
  });
});
