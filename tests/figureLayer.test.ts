/** 方塊人圖層：畫面每幀收到的是「這一幀經過的秒數」，動作要隨時間繼續播下去 */
import { describe, expect, it } from 'vitest';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { TerrainQuery } from '../src/sim/terrain/heightfield';
import type { UnitView } from '../src/sim/unit';
import { FigureLayer } from '../src/view/figures/figureLayer';
import { Matrix4 } from 'three';

const terrain = { heightAt: () => 0 } as unknown as TerrainQuery;
function unit(extra: Partial<UnitView> = {}): UnitView {
  return {
    id: 1, team: 'player', def: UNIT_DEFS.guard, status: 'active', hp: 100, pos: { x: 0, y: 0 }, prevPos: { x: 0, y: 0 },
    facing: 0, prevFacing: 0, foe: null, action: null, captain: false, routed: false, pinnedBy: null, ...extra,
  } as unknown as UnitView;
}
const matrices = (layer: FigureLayer): number[] => {
  const m = new Matrix4();
  const out: number[] = [];
  for (let i = 0; i < layer.mesh.count; i++) {
    layer.mesh.getMatrixAt(i, m);
    out.push(...m.elements);
  }
  return out;
};
const FRAME = 1 / 60;

describe('方塊人圖層', () => {
  it('換動作（站著 → 架式）之後，姿勢還會繼續動，不會停在淡入的起點', () => {
    let u = unit();
    const everyone = (): UnitView[] => [u];
    const layer = new FigureLayer(everyone(), [0]);
    for (let i = 0; i < 30; i++) layer.update(everyone(), terrain, 0, () => true, FRAME);
    // 交戰：換成架式，淡入約 0.18 秒
    u = unit({ foe: 2 });
    for (let i = 0; i < 60; i++) layer.update(everyone(), terrain, 0, () => true, FRAME);
    const a = matrices(layer);
    for (let i = 0; i < 60; i++) layer.update(everyone(), terrain, 0, () => true, FRAME);
    const b = matrices(layer);
    // 架式會微微晃動：一秒後姿勢一定不同
    expect(a).not.toEqual(b);
  });

  it('陣亡後倒地的動作會播完，最後躺在地上', () => {
    const everyone = [unit({ status: 'dead' as UnitView['status'] })];
    const layer = new FigureLayer([unit()], [0]);
    for (let i = 0; i < 300; i++) layer.update(everyone, terrain, 0, () => true, FRAME);
    const m = new Matrix4();
    let high = -Infinity;
    for (let i = 0; i < layer.mesh.count; i++) {
      layer.mesh.getMatrixAt(i, m);
      high = Math.max(high, m.elements[13]!);
    }
    // 盾立在身前時中心約 1 m 高；躺下後所有方塊的中心都在 0.8 m 以下
    expect(high).toBeLessThan(0.8);
  });
});
