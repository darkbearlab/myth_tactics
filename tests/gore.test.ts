import { HERO_KITS } from '../src/view/figures/heroKits';
/** 血跡、殘肢、粒子和方塊模型（SPEC §10）：只是畫面，但要穩定、不會飛出地圖或卡在空中 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Matrix4 } from 'three';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { TerrainQuery } from '../src/sim/terrain/heightfield';
import type { UnitView } from '../src/sim/unit';
import { FigureLayer } from '../src/view/figures/figureLayer';
import { KITS } from '../src/view/figures/kits';
import { BONE } from '../src/view/figures/pose';
import { cutGroups, decideCut } from '../src/view/figures/severing';
import { arrowModel, chargeModel, grenadeModel } from '../src/view/fx/blockModels';
import { GoreFx } from '../src/view/fx/gore';
import { MESH_FIGURES } from '../src/view/figures/meshFigure';

// 這裡測的是方塊人的畫法；模型人物預設開啟，但 node 載不了模型檔，所以關掉（設定關閉時就畫方塊人）
beforeAll(() => {
  MESH_FIGURES.on = false;
});

const terrain = { heightAt: () => 0, normalAt: () => ({ x: 0, y: 0, z: 1 }) } as unknown as TerrainQuery;
function unit(extra: Partial<UnitView> = {}): UnitView {
  return {
    id: 1, team: 'player', def: UNIT_DEFS.guard, status: 'active', hp: 100, pos: { x: 0, y: 0 }, prevPos: { x: 0, y: 0 },
    facing: 0, prevFacing: 0, foe: null, action: null, captain: false, routed: false, pinnedBy: null, ...extra,
  } as unknown as UnitView;
}
const FRAME = 1 / 60;
const run = (gore: GoreFx, everyone: UnitView[], seconds: number): void => {
  for (let t = 0; t < seconds; t += FRAME) gore.update(everyone, FRAME);
};

describe('斷肢和炸碎', () => {
  it('爆炸傷害夠大才炸碎；箭不會斷肢；同一個人每次結果都一樣', () => {
    expect(decideCut(3, 60, { by: 'blast', amount: 40 })).toBe('gib');
    expect(decideCut(3, 380, { by: 'blast', amount: 40 })).toBeNull();
    expect(decideCut(3, 60, { by: 'projectile', amount: 59 })).toBeNull();
    expect(decideCut(3, 60, null)).toBeNull();
    const cuts = Array.from({ length: 200 }, (_, id) => decideCut(id, 60, { by: 'melee', amount: 30 }));
    expect(cuts).toEqual(Array.from({ length: 200 }, (_, id) => decideCut(id, 60, { by: 'melee', amount: 30 })));
    // 有些斷頭、有些斷手、有些完整倒下
    for (const c of ['head', 'armL', 'armR', null]) expect(cuts).toContain(c);
  });

  it('斷右手時武器跟著掉；斷左手時盾跟著掉；身體留著', () => {
    const r = cutGroups('armR', 30);
    expect(r[BONE.handR]).toBe(0);
    expect(r[BONE.weapon]).toBeGreaterThan(0);
    expect(r[BONE.chest]).toBe(-1);
    expect(cutGroups('armL', 30)[BONE.shield]).toBeGreaterThan(0);
    expect(cutGroups('gib', 30).every((g) => g >= 0)).toBe(true);
  });

  it('被炸碎的人：碎塊往外飛、落地噴血，幾秒後全部停在地上', () => {
    const blasts: SimEvent[] = [
      { type: 'explosion', sourceId: 9, point: { x: -1, y: 0, z: 0.2 }, radius: 3 },
      { type: 'damage', sourceId: 9, targetId: 1, amount: 70, by: 'blast', friendly: false, point: { x: 0, y: 0, z: 1 } },
      { type: 'death', unitId: 1 },
    ];
    const gore = new GoreFx(terrain);
    const alive = [unit()];
    const layer = new FigureLayer(alive, [0], gore);
    layer.update(alive, terrain, 0, () => true, FRAME);
    layer.onEvents(blasts);
    const dead = [unit({ status: 'dead' as UnitView['status'] })];
    const m = new Matrix4();
    let far = 0;
    for (let i = 0; i < 360; i++) {
      layer.update(dead, terrain, 0, () => true, FRAME);
      gore.update(dead, FRAME);
      for (let k = 0; k < layer.mesh.count; k++) {
        layer.mesh.getMatrixAt(k, m);
        far = Math.max(far, m.elements[12]!);
      }
    }
    // 爆炸在西邊（-x），碎塊往東飛出至少 1 m
    expect(far).toBeGreaterThan(1);
    let high = -Infinity;
    for (let k = 0; k < layer.mesh.count; k++) {
      layer.mesh.getMatrixAt(k, m);
      expect(m.elements.every(Number.isFinite)).toBe(true);
      high = Math.max(high, m.elements[13]!);
    }
    expect(high).toBeLessThan(0.6);
    // 碎塊在空中留下的血滴落地變成血跡
    expect(gore.stains.count).toBeGreaterThan(5);
  });
});

describe('血和粒子', () => {
  it('被打中會噴血，血滴落地變成地上的血跡；暫停時粒子不動', () => {
    const gore = new GoreFx(terrain);
    const everyone = [unit({ id: 1 }), unit({ id: 2, team: 'enemy', pos: { x: -1, y: 0 } })];
    gore.onEvents([{ type: 'damage', sourceId: 2, targetId: 1, amount: 18, by: 'melee', friendly: false, point: { x: 0, y: 0, z: 1.2 } }]);
    gore.update(everyone, FRAME);
    const n = gore.particles.count;
    expect(n).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < 30; i++) gore.update(everyone, 0);
    expect(gore.particles.count).toBe(n);
    run(gore, everyone, 3);
    expect(gore.particles.count).toBe(0);
    expect(gore.stains.count).toBe(n);
  });

  it('陣亡後屍體下有血泊；爆炸有火花、煙和泥土', () => {
    const gore = new GoreFx(terrain);
    const everyone = [unit({ status: 'dead' as UnitView['status'] })];
    gore.onEvents([{ type: 'death', unitId: 1 }, { type: 'explosion', sourceId: 2, point: { x: 5, y: 5, z: 0.2 }, radius: 3 }]);
    gore.update(everyone, FRAME);
    expect(gore.stains.count).toBeGreaterThan(4);
    expect(gore.particles.count).toBeGreaterThan(50);
  });

  it('引信冒火星；沒有引信時不冒', () => {
    const gore = new GoreFx(terrain);
    gore.fuses([], 1);
    expect(gore.particles.count).toBe(0);
    gore.fuses([{ x: 0, y: 0, z: 0.5 }], 0.5);
    expect(gore.particles.count).toBeGreaterThan(3);
  });
});

describe('方塊模型和配色', () => {
  it('箭的箭尖在原點、往 -x 延伸；箭、榴彈和炸藥都有顏色', () => {
    const arrow = arrowModel();
    arrow.computeBoundingBox();
    expect(arrow.boundingBox!.max.x).toBeLessThan(0.02);
    expect(arrow.boundingBox!.min.x).toBeLessThan(-0.7);
    for (const g of [arrow, grenadeModel(), chargeModel()]) expect(g.getAttribute('color')).toBeDefined();
  });

  it('每個兵種都有跳色、英雄不用派系色；壯漢的手臂比身體加粗的比例更粗', () => {
    // 小兵有派系色和跳色；英雄用個人配色，不用派系色（設計師在 2026-12-06 要求）
    const heroKinds = new Set(['herbalist', 'maiden']);
    for (const [kind, kit] of Object.entries(KITS)) {
      if (heroKinds.has(kind)) continue;
      expect(kit.some((p) => p.paint === 'trim'), kind).toBe(true);
    }
    for (const kit of [...Object.values(HERO_KITS), KITS.herbalist, KITS.maiden]) {
      expect(kit.some((p) => p.paint === 'team' || p.paint === 'trim')).toBe(false);
    }
    const upperArm = (kind: keyof typeof KITS): number => KITS[kind].find((p) => p.bone === BONE.armL)!.size[0];
    // 壯漢加粗 1.5 倍，手臂再多 1.4 倍
    expect(upperArm('hulk') / upperArm('grunt')).toBeGreaterThan(1.5 * 1.3);
  });
});
