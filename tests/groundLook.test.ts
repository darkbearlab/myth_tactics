/** 地面外觀的預先計算、蘆葦位置和動態解析度（只影響畫面） */
import { describe, expect, it } from 'vitest';
import { SurfaceMap } from '../src/sim/terrain/surface';
import { bakeGround, blur } from '../src/view/groundBake';
import { reedSpots } from '../src/view/reeds';
import { ResolutionScaler } from '../src/view/resolution';
import { DYNAMIC_RESOLUTION, GROUND_LOOK } from '../src/view/viewConfig';
import { ground } from './helpers';

describe('地面外觀', () => {
  const terrain = ground(40, 30);
  const surface = new SurfaceMap([{ kind: 'swamp', x: 10, y: 15, r: 5 }, { kind: 'river', path: [[30, 0], [30, 30]], width: 4 }], 40, 30);
  const bake = bakeGround(terrain, surface, [{ x: 20, y: 5, w: 4, h: 4, bottom: 0, top: 3, kind: 'hut' }], []);
  const at = (data: Uint8Array, x: number, y: number, ch: number): number => {
    const c = Math.floor(x / GROUND_LOOK.texel);
    const r = Math.floor(y / GROUND_LOOK.texel);
    return data[(r * bake.cols + c) * 4 + ch]!;
  };

  it('地表邊緣是漸變，不是一格一格的鋸齒', () => {
    expect(at(bake.paint, 10, 15, 3)).toBe(255);
    expect(at(bake.paint, 2, 15, 3)).toBe(0);
    const edge = at(bake.paint, 15, 15, 3);
    expect(edge).toBeGreaterThan(40);
    expect(edge).toBeLessThan(215);
  });

  it('水邊有濕泥；河流會反光，沼澤是積水', () => {
    expect(at(bake.detail, 16, 15, 0)).toBeGreaterThan(0);
    expect(at(bake.detail, 2, 2, 0)).toBe(0);
    expect(at(bake.detail, 30, 15, 1)).toBeGreaterThan(200);
    expect(at(bake.detail, 10, 15, 1)).toBe(0);
    expect(at(bake.detail, 10, 15, 2)).toBe(255);
  });

  it('小屋旁的地面比空地暗（環境遮蔽）', () => {
    expect(at(bake.detail, 19.5, 7, 3)).toBeLessThan(at(bake.detail, 5, 25, 3) - 10);
    expect(at(bake.detail, 5, 25, 3)).toBe(255);
  });

  it('模糊不改變總量', () => {
    const src = new Float32Array(25);
    src[12] = 1;
    const out = blur(src, 5, 5, 1);
    expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it('蘆葦只長在沼澤裡，而且每次都一樣', () => {
    const spots = reedSpots(terrain, surface);
    expect(spots.length).toBeGreaterThan(5);
    for (const p of spots) expect(Math.hypot(p.x - 10, p.y - 15)).toBeLessThanOrEqual(5);
    expect(reedSpots(terrain, surface)).toEqual(spots);
  });
});

describe('動態解析度', () => {
  it('持續太慢就降低倍率，最低到下限', () => {
    const s = new ResolutionScaler();
    let changes = 0;
    for (let i = 0; i < 1000; i++) if (s.push(40)) changes++;
    expect(s.scale).toBe(DYNAMIC_RESOLUTION.min);
    expect(changes).toBe(Math.round((1 - DYNAMIC_RESOLUTION.min) / DYNAMIC_RESOLUTION.step));
  });

  it('變快後要穩定一段時間才升回去，降過一次後要等更久', () => {
    const s = new ResolutionScaler();
    for (let i = 0; i < DYNAMIC_RESOLUTION.window; i++) s.push(40);
    expect(s.scale).toBe(0.9);
    let frames = 0;
    while (s.scale < 1 && frames < 10000) {
      s.push(10);
      frames++;
    }
    expect(s.scale).toBe(1);
    expect(frames).toBeGreaterThan(DYNAMIC_RESOLUTION.waitFrames);
  });

  it('一般速度不改變倍率', () => {
    const s = new ResolutionScaler();
    for (let i = 0; i < 500; i++) expect(s.push(16.7)).toBe(false);
    expect(s.scale).toBe(1);
  });
});
