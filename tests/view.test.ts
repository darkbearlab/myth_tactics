import type { LineBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { BenchmarkRun } from '../src/app/benchmark';
import { BENCHMARK } from '../src/app/config';
import { loadP2Map } from '../src/app/p2Scenarios';
import { Rng } from '../src/sim/rng';
import { AirLines } from '../src/view/battleFx';
import { CameraRig } from '../src/view/cameraRig';
import { CAMERA } from '../src/view/viewConfig';
import { ground } from './helpers';

describe('鏡頭', () => {
  it('開場鏡頭不會太靠近地圖邊緣；移動後按重設會回到開場位置', () => {
    const { terrain } = loadP2Map();
    const rig = new CameraRig(terrain);
    rig.focus({ x: 2, y: terrain.height / 2 });
    const home = rig.pose();
    expect(home.lookAt.x).toBeCloseTo(Math.min(CAMERA.focusInset, terrain.width / 2));
    expect(home.lookAt.y).toBeCloseTo(terrain.height / 2);
    rig.pan(1, 1, 0.5);
    rig.zoom(3);
    rig.reset();
    expect(rig.pose()).toEqual(home);
  });

  it('隨意平移、旋轉和縮放後，鏡頭都在地面上方，目標也在地圖內', () => {
    const { terrain } = loadP2Map();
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
    const rig = new CameraRig(loadP2Map().terrain);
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
    // 設計師在 P1 實測的 60 Hz 結果：平均 59.999 fps、95% ≤ 16.8 ms，沒有掉幀
    const vsync = run((i) => (i % 4 === 0 ? 16.8 : 16.63)).result();
    expect([vsync.fpsPass, vsync.p95Pass]).toEqual([true, true]);
    // 每 100 次更新漏掉一次，平均就不會通過
    const dropped = run((i) => (i % 100 === 0 ? 33.34 : 16.67)).result();
    expect(dropped.fpsPass).toBe(false);
    const spikes = run((i) => (i % 10 === 0 ? 33 : 8)).result();
    expect([spikes.fpsPass, spikes.p95Pass]).toEqual([true, false]);
    const slow = run(() => 20).result();
    expect([slow.fpsPass, slow.p95Pass]).toEqual([false, false]);
  });
});

describe('空中線段', () => {
  it('不被地形遮住的線要最後才畫，否則會被之後畫的地形蓋掉', () => {
    const top = new AirLines(0xffffff, 1, true).mesh;
    const normal = new AirLines(0xffffff, 1).mesh;
    expect((top.material as LineBasicMaterial).depthTest).toBe(false);
    expect(top.renderOrder).toBeGreaterThan(normal.renderOrder);
  });
});

describe('鏡頭限制（SPEC §3.6）', () => {
  it('不能拉得比上限還遠；拉到最遠時俯角最陡', () => {
    const rig = new CameraRig(ground(100, 100), { maxDistance: 45 });
    rig.focus({ x: 50, y: 50 });
    rig.zoom(100);
    const far = rig.pose();
    const height = far.position.z - far.lookAt.z;
    const flat = Math.hypot(far.position.x - far.lookAt.x, far.position.y - far.lookAt.y);
    expect(Math.hypot(height, flat)).toBeCloseTo(45, 6);
    expect((Math.atan2(height, flat) * 180) / Math.PI).toBeCloseTo(CAMERA.maxPitch, 6);
  });

  it('只能移到允許的地方；不允許時沿著另一個方向滑動', () => {
    // 只允許 x ≤ 60
    const rig = new CameraRig(ground(100, 100), { maxDistance: 45, allowed: (p) => p.x <= 60 });
    rig.focus({ x: 50, y: 50 });
    rig.moveTo({ x: 80, y: 50 });
    expect(rig.center).toEqual({ x: 50, y: 50 });
    rig.moveTo({ x: 80, y: 70 });
    expect(rig.center).toEqual({ x: 50, y: 70 });
    rig.moveTo({ x: 55, y: 60 });
    expect(rig.center).toEqual({ x: 55, y: 60 });
  });
});
