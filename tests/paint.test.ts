import { describe, expect, it } from 'vitest';
import type { Store } from '../src/app/save';
import { loadPaint, loadPaintUnits, savePaint, savePaintUnits } from '../src/app/save';
import { PAINT_SHADERS, paintRadius } from '../src/view/paintPass';
import { PAINT_MAX_RADIUS, PAINT_STYLE_IDS, PAINT_STYLES, PAINT_UNIT_IDS, PAINT_UNIT_STYLES } from '../src/view/viewConfig';

const PAINT = PAINT_STYLES.blocks;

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
  it('沒有存過是關閉，每一種風格存了再讀回來一樣，舊的「開」當成色塊版', () => {
    const store = memory();
    expect(loadPaint(store)).toBe('off');
    for (const id of PAINT_STYLE_IDS) {
      savePaint(store, id);
      expect(loadPaint(store)).toBe(id);
    }
    savePaint(store, 'off');
    expect(loadPaint(store)).toBe('off');
    store.value = 'on';
    expect(loadPaint(store)).toBe('blocks');
    store.value = 'garbage';
    expect(loadPaint(store)).toBe('off');
  });

  it('有色塊版、照目標 A、B、C 做的三版、Heckel 教學版和 painterly-pass 版；照參考圖做的人物不套濾鏡', () => {
    expect(PAINT_STYLE_IDS).toEqual(['blocks', 'light', 'knife', 'close', 'heckel', 'painterly']);
    expect(PAINT_STYLES.heckel.engine).toBe('heckel');
    expect(PAINT_STYLES.heckel.world.noise).toBe(0);
    expect(PAINT_STYLES.painterly.engine).toBe('painterlyPass');
    expect(PAINT_STYLES.painterly.moving.radius).toBe(0);
    for (const id of ['light', 'knife', 'close'] as const) expect(PAINT_STYLES[id].moving.radius).toBe(0);
    for (const id of PAINT_STYLE_IDS) expect(PAINT_STYLES[id].world.radius).toBeLessThanOrEqual(PAINT_MAX_RADIUS);
  });

  it('人物的濾鏡可以分開選：沒有存過是跟著世界，每一種存了再讀回來一樣', () => {
    const store = memory();
    expect(loadPaintUnits(store)).toBe('world');
    for (const id of PAINT_UNIT_IDS) {
      savePaintUnits(store, id);
      expect(loadPaintUnits(store)).toBe(id);
    }
    savePaintUnits(store, 'world');
    expect(loadPaintUnits(store)).toBe('world');
    expect(loadPaintUnits(null)).toBe('world');
    expect(PAINT_UNIT_STYLES.none.moving.radius).toBe(0);
    expect(PAINT_UNIT_STYLES.heckel.heckel).toBe(true);
    expect(PAINT_UNIT_STYLES.heckel.moving.radius).toBeGreaterThan(0);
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
    expect(loadPaint(broken)).toBe('off');
    expect(() => savePaint(broken, 'blocks')).not.toThrow();
    expect(loadPaint(null)).toBe('off');
  });

  it('筆觸半徑跟著畫面高度等比例放大，但不超過迴圈上限，也不小於 1', () => {
    expect(paintRadius(PAINT.world.radius, 1080)).toBeCloseTo(PAINT.world.radius);
    expect(paintRadius(PAINT.moving.radius, 2160)).toBe(Math.min(PAINT_MAX_RADIUS, PAINT.moving.radius * 2));
    expect(paintRadius(PAINT.world.radius, 10000)).toBe(PAINT_MAX_RADIUS);
    expect(paintRadius(PAINT.world.radius, 10)).toBe(1);
  });

  it('色塊版：世界的筆觸比人物大，人物才不會被抹掉', () => {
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
