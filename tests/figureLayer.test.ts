/** 方塊人圖層：畫面每幀收到的是「這一幀經過的秒數」，動作要隨時間繼續播下去 */
import { beforeAll, describe, expect, it } from 'vitest';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { TerrainQuery } from '../src/sim/terrain/heightfield';
import type { UnitView } from '../src/sim/unit';
import { FigureLayer } from '../src/view/figures/figureLayer';
import { Matrix4 } from 'three';
import { MESH_FIGURES } from '../src/view/figures/meshFigure';

// 這裡測的是方塊人的畫法；模型人物預設開啟，但 node 載不了模型檔，所以關掉（設定關閉時就畫方塊人）
beforeAll(() => {
  MESH_FIGURES.on = false;
});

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

  it('每個兵種都畫成方塊人；巨人依 sim 的身高放大，撲倒者飛撲時也畫得出來', () => {
    const kinds = Object.keys(UNIT_DEFS) as (keyof typeof UNIT_DEFS)[];
    const everyone = kinds.map((k, i) => unit({ id: i + 1, def: UNIT_DEFS[k], pos: { x: i * 3, y: 0 }, prevPos: { x: i * 3, y: 0 } }));
    const layer = new FigureLayer(everyone, everyone.map((_, i) => i));
    const pouncer = kinds.indexOf('pouncer');
    everyone[pouncer] = unit({ ...everyone[pouncer], pounce: { phase: 'leap', targetId: 1, dir: { x: 1, y: 0 }, ticks: 0, travelled: 2 } } as Partial<UnitView>);
    for (let i = 0; i < 20; i++) layer.update(everyone, terrain, 0, () => true, FRAME);
    const all = matrices(layer);
    expect(all.every(Number.isFinite)).toBe(true);
    // 每塊方塊的中心高度，依它屬於誰分組：巨人（3.2 m）最高的方塊遠高於盾衛
    const m = new Matrix4();
    const top = new Map<number, number>();
    for (let i = 0; i < layer.mesh.count; i++) {
      layer.mesh.getMatrixAt(i, m);
      const who = Math.round(m.elements[12]! / 3);
      top.set(who, Math.max(top.get(who) ?? -Infinity, m.elements[13]!));
    }
    expect(top.get(kinds.indexOf('giant'))!).toBeGreaterThan(2.6);
    expect(top.get(kinds.indexOf('guard'))!).toBeLessThan(2.1);
  });
});
