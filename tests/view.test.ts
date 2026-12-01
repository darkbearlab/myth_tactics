import { describe, expect, it } from 'vitest';
import { BenchmarkRun } from '../src/app/benchmark';
import { BENCHMARK } from '../src/app/config';
import { createP1Battle } from '../src/app/p1Scenario';
import { Rng } from '../src/sim/rng';
import { CameraRig } from '../src/view/cameraRig';
import { CAMERA } from '../src/view/viewConfig';

describe('鏡頭', () => {
  it('隨意平移、旋轉和縮放後，鏡頭都在地面上方，目標也在地圖內', () => {
    const { terrain } = createP1Battle(1);
    const rig = new CameraRig(terrain);
    const rng = new Rng(9);
    for (let i = 0; i < 3000; i++) {
      rig.pan(rng.range(-1, 1), rng.range(-1, 1), 0.2);
      rig.rotate(rng.range(-1, 1), 0.3);
      rig.zoom(Math.round(rng.range(-3, 3)));
      const { position, lookAt } = rig.pose();
      expect(terrain.contains(lookAt.x, lookAt.y)).toBe(true);
      expect(position.z - terrain.heightAt(position.x, position.y)).toBeGreaterThanOrEqual(CAMERA.groundClearance - 1e-9);
      expect(position.z).toBeGreaterThan(lookAt.z);
    }
  });

  it('縮放有上下限，俯角也在範圍內', () => {
    const rig = new CameraRig(createP1Battle(1).terrain);
    for (const steps of [-100, 100]) {
      rig.zoom(steps);
      const { position: p, lookAt: t } = rig.pose();
      const flat = Math.sqrt((p.x - t.x) ** 2 + (p.y - t.y) ** 2);
      const distance = Math.sqrt(flat ** 2 + (p.z - t.z) ** 2);
      const pitch = (Math.atan2(p.z - t.z, flat) * 180) / Math.PI;
      expect(distance).toBeCloseTo(steps < 0 ? CAMERA.minDistance : CAMERA.maxDistance, 6);
      expect(pitch).toBeCloseTo(steps < 0 ? CAMERA.minPitch : CAMERA.maxPitch, 6);
    }
  });
});

describe('畫面效能測試', () => {
  const run = (frameMs: (i: number) => number): BenchmarkRun => {
    const b = new BenchmarkRun();
    for (let i = 0; b.phase !== 'done'; i++) b.add(frameMs(i), 2, [0.1]);
    return b;
  };

  it('預熱的資料不列入結果', () => {
    const b = new BenchmarkRun();
    while (b.phase === 'warmup') b.add(100, 50, [9]);
    while (b.phase === 'running') b.add(10, 2, [0.1]);
    const r = b.result();
    expect(r.frame.max).toBe(10);
    expect(r.cpu.max).toBe(2);
    expect(r.frame.count).toBe((BENCHMARK.measureSeconds * 1000) / 10);
  });

  it('更新夠快才通過；偶爾掉幀和持續太慢都能分辨', () => {
    const good = run(() => 8).result();
    expect([good.fpsPass, good.p95Pass]).toEqual([true, true]);
    const spikes = run((i) => (i % 10 === 0 ? 33 : 8)).result();
    expect([spikes.fpsPass, spikes.p95Pass]).toEqual([true, false]);
    const slow = run(() => 20).result();
    expect([slow.fpsPass, slow.p95Pass]).toEqual([false, false]);
  });
});
