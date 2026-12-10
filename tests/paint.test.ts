import { describe, expect, it } from 'vitest';
import type { Store } from '../src/app/save';
import { ShaderLib } from 'three';
import { loadPaint, loadUnitBlocks, savePaint, saveUnitBlocks } from '../src/app/save';
import { FIGURE_PAINT_ON, figureMaterial } from '../src/view/figures/figurePaint';
import { PAINT_SHADERS, paintRadius } from '../src/view/paintPass';
import { FIGURE_PAINT, PAINT, PAINT_LAYER, PAINT_MAX_RADIUS, PAINT_SCALE_IDS, PAINT_SCALES } from '../src/view/viewConfig';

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
  it('沒有存過是關閉，每一種解析度存了再讀回來一樣；之前試驗風格的舊設定當成關閉', () => {
    const store = memory();
    expect(loadPaint(store)).toBe('off');
    for (const id of PAINT_SCALE_IDS) {
      savePaint(store, id);
      expect(loadPaint(store)).toBe(id);
    }
    savePaint(store, 'off');
    expect(loadPaint(store)).toBe('off');
    for (const old of ['on', 'blocks', 'heckel', 'painterly', 'garbage']) {
      store.value = old;
      expect(loadPaint(store)).toBe('off');
    }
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
    expect(() => savePaint(broken, 'full')).not.toThrow();
    expect(loadPaint(null)).toBe('off');
  });

  it('有全解析度、3/4 和一半三種', () => {
    expect(PAINT_SCALES).toEqual({ full: 1, threeQuarter: 0.75, half: 0.5 });
  });

  it('筆觸半徑跟著畫面高度等比例放大，但不超過迴圈上限，也不小於 1', () => {
    expect(paintRadius(PAINT.world.radius, 1080)).toBeCloseTo(PAINT.world.radius);
    expect(paintRadius(PAINT.world.radius, 2160)).toBe(Math.min(PAINT_MAX_RADIUS, PAINT.world.radius * 2));
    expect(paintRadius(PAINT.world.radius, 10000)).toBe(PAINT_MAX_RADIUS);
    expect(paintRadius(PAINT.world.radius, 10)).toBe(1);
  });

  it('世界的筆觸在 1080 高時約 2～4 像素，人物的比世界小，人物才不會被抹掉', () => {
    expect(PAINT.world.radius).toBeGreaterThanOrEqual(2);
    expect(PAINT.world.radius).toBeLessThanOrEqual(4);
    expect(PAINT.moving.radius).toBeLessThan(PAINT.world.radius);
    expect(PAINT.grain).toBeLessThanOrEqual(0.03);
  });

  it('世界、人物、遊戲標記是三個不同的圖層', () => {
    expect(new Set(Object.values(PAINT_LAYER)).size).toBe(3);
  });

  it('權重和最一致的那塊相比（不是 1／變異數），暗、低對比的畫面才不會變成平均模糊', () => {
    const kuwahara = PAINT_SHADERS.find((s) => s.includes('sharpness'))!;
    expect(kuwahara).toContain('pow((least + 1e-4) / (sig[k] + 1e-4), sharpness)');
    expect(PAINT.world.sharpness).toBeGreaterThanOrEqual(8);
    expect(PAINT.moving.sharpness).toBeGreaterThanOrEqual(8);
  });

  it('著色器沒有把 GLSL 的保留字當變數名稱（會編譯失敗）', () => {
    const reserved = ['patch', 'sample', 'input', 'output', 'filter', 'active', 'common', 'partition', 'superp', 'centroid', 'flat', 'smooth', 'layout', 'resource', 'buffer', 'shared'];
    for (const src of PAINT_SHADERS) {
      for (const word of reserved) expect(src).not.toMatch(new RegExp(`\b(float|vec[234]|int|bool|mat[234])\s+${word}\b`));
    }
  });
});

describe('人物色塊（樣品，SPEC §10.3）', () => {
  it('沒有存過是關閉，存了再讀回來一樣；壞掉的儲存當成關閉', () => {
    const store = memory();
    expect(loadUnitBlocks(store)).toBe(false);
    saveUnitBlocks(store, true);
    expect(loadUnitBlocks(store)).toBe(true);
    saveUnitBlocks(store, false);
    expect(loadUnitBlocks(store)).toBe(false);
    const broken: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadUnitBlocks(broken)).toBe(false);
    expect(() => saveUnitBlocks(broken, true)).not.toThrow();
  });

  it('材質改的地方在 three.js 的 Lambert 著色器裡都找得到（找不到就會悄悄沒有效果）', () => {
    const material = figureMaterial();
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: ShaderLib.lambert.vertexShader,
      fragmentShader: ShaderLib.lambert.fragmentShader,
    };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms.paintOn).toBe(FIGURE_PAINT_ON);
    expect(shader.vertexShader).toContain('vPaintLocal = position');
    expect(shader.vertexShader).toContain('objectNormal = normalize(mix(objectNormal');
    expect(shader.fragmentShader).toContain('if (paintOn > 0.5)');
    expect(shader.fragmentShader).toContain('varying vec3 vPaintLocal');
  });

  it('數值在合理範圍：暗面比亮面暗，門檻在 0～1 之間', () => {
    expect(FIGURE_PAINT.shade).toBeLessThan(FIGURE_PAINT.lit);
    expect(FIGURE_PAINT.threshold).toBeGreaterThan(0);
    expect(FIGURE_PAINT.threshold).toBeLessThan(1);
    expect(FIGURE_PAINT.edge).toBeGreaterThan(0);
    expect(FIGURE_PAINT.edge).toBeLessThan(1);
    expect(FIGURE_PAINT.round).toBeGreaterThanOrEqual(0);
    expect(FIGURE_PAINT.round).toBeLessThanOrEqual(1);
  });
});
