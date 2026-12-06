/** 建築擋住鏡頭時的處理（SPEC §10）：挖洞的位置和剪影的設定，只影響畫面 */
import { describe, expect, it } from 'vitest';
import { Color, EqualStencilFunc, GreaterDepth, MeshLambertMaterial, PerspectiveCamera } from 'three';
import { Cutaway, silhouetteMaterial } from '../src/view/occlusion';
import { FigureLayer } from '../src/view/figures/figureLayer';
import { createBandBattle } from '../src/app/levelBattle';
import { TOWN_SAMPLE } from '../src/sim/data/levels';
import { TOWN_SAMPLE_BANDS } from '../src/roster/data/bands';
import { toThree } from '../src/view/coords';
import { OCCLUSION } from '../src/view/viewConfig';

/** 鏡頭在 (0, -20) 上空 20 m，看著原點 */
function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(45, 1, 0.5, 400);
  toThree({ x: 0, y: -20, z: 20 }, c.position);
  c.lookAt(toThree({ x: 0, y: 0, z: 0 }));
  c.updateMatrixWorld();
  return c;
}

describe('挖洞', () => {
  it('畫面中間的點在畫面中央；越遠的點洞越小；鏡頭後面的點不挖', () => {
    const cut = new Cutaway();
    const cam = camera();
    cut.update(
      [
        { pos: { x: 0, y: 0, z: 0 }, radius: 2 },
        { pos: { x: 0, y: 20, z: 0 }, radius: 2 },
        { pos: { x: 0, y: -60, z: 40 }, radius: 2 },
      ],
      cam,
      800,
      600,
    );
    expect(cut.holeCount).toBe(2);
    const near = cut.hole(0);
    const far = cut.hole(1);
    expect(near.x).toBeCloseTo(400, 0);
    expect(near.y).toBeCloseTo(300, 0);
    expect(near.z).toBeCloseTo(Math.hypot(20, 20), 3);
    expect(far.w).toBeLessThan(near.w);
  });

  it('最多挖 maxHoles 個', () => {
    const cut = new Cutaway();
    const points = Array.from({ length: OCCLUSION.maxHoles + 5 }, (_, i) => ({ pos: { x: i * 0.1, y: 0, z: 0 }, radius: 1 }));
    cut.update(points, camera(), 800, 600);
    expect(cut.holeCount).toBe(OCCLUSION.maxHoles);
  });

  it('被挖洞的材質會寫入模板；同一個材質只處理一次', () => {
    const cut = new Cutaway();
    const m = new MeshLambertMaterial();
    cut.patch(m);
    const once = m.onBeforeCompile;
    cut.patch(m);
    expect(m.onBeforeCompile).toBe(once);
    expect(m.stencilWrite).toBe(true);
    expect(m.stencilRef).toBe(1);
    expect(m.customProgramCacheKey()).toContain('+cut');
  });
});

describe('剪影', () => {
  it('只畫在建築後面：深度比較遠、模板是 1', () => {
    const m = silhouetteMaterial();
    expect(m.depthFunc).toBe(GreaterDepth);
    expect(m.depthWrite).toBe(false);
    expect(m.stencilFunc).toBe(EqualStencilFunc);
    expect(m.stencilRef).toBe(1);
  });

  it('和方塊人共用位置；我方和敵方用不同顏色', () => {
    const { battle } = createBandBattle(TOWN_SAMPLE, TOWN_SAMPLE_BANDS, 1);
    const layer = new FigureLayer(battle.everyone, battle.everyone.map((_, i) => i));
    expect(layer.silhouette.instanceMatrix).toBe(layer.mesh.instanceMatrix);
    expect(layer.silhouette.castShadow).toBe(false);
    const color = new Color();
    layer.silhouette.getColorAt(0, color);
    expect(color.getHex()).toBe(new Color(OCCLUSION.silhouette.player).getHex());
  });
});
