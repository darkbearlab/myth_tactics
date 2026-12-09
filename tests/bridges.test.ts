import { describe, expect, it } from 'vitest';
import { BRIDGE_DECK } from '../src/sim/data/surface';
import type { Surface } from '../src/sim/terrain/mapData';
import { bareGround, bridgeDecks, withBridges } from '../src/sim/terrain/bridges';
import type { UnitView } from '../src/sim/unit';
import { unitPose } from '../src/view/unitPose';
import { Battle } from '../src/sim/battle';
import { ground, unit } from './helpers';

describe('橋面就是地面（SPEC §3.8）', () => {
  // 中間低、兩岸高，像橋下有河
  const terrain = ground(40, 20, (x) => (Math.abs(x - 20) < 6 ? 0.2 : 1));
  const surfaces: Surface[] = [{ kind: 'bridge', path: [[8, 10], [32, 10]], width: 6 }];
  const bridged = withBridges(terrain, surfaces);
  const flat = 1 + BRIDGE_DECK.lift;

  it('橋中間是平的，比橋下最高的地面高一點', () => {
    expect(bridged.heightAt(20, 10)).toBeCloseTo(flat);
    expect(bridged.heightAt(20, 12.5)).toBeCloseTo(flat);
    expect(bridged.normalAt(20, 10)).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('橋頭斜下來接回地面，沒有台階', () => {
    expect(bridged.heightAt(8, 10)).toBeCloseTo(terrain.heightAt(8, 10));
    expect(bridged.heightAt(32, 10)).toBeCloseTo(terrain.heightAt(32, 10));
    expect(bridged.heightAt(8 + BRIDGE_DECK.ramp / 2, 10)).toBeCloseTo(1 + BRIDGE_DECK.lift / 2);
    const n = bridged.normalAt(9, 10);
    expect(n.x).toBeLessThan(0);
    expect(n.z).toBeGreaterThan(0.9);
    // 橋面高度沿著橋連續變化
    let prev = bridged.heightAt(8, 10);
    for (let x = 8.1; x <= 32; x += 0.1) {
      const h = bridged.heightAt(x, 10);
      expect(Math.abs(h - prev)).toBeLessThan(0.05);
      prev = h;
    }
  });

  it('不在橋上時，和原本的地形一樣；沒有橋時直接用原本的地形', () => {
    expect(bridged.heightAt(20, 15)).toBe(terrain.heightAt(20, 15));
    expect(bridged.normalAt(20, 15)).toEqual(terrain.normalAt(20, 15));
    expect(withBridges(terrain, [])).toBe(terrain);
    expect(bareGround(bridged)).toBe(terrain);
    expect(bridgeDecks(bridged).length).toBeGreaterThan(0);
  });

  it('從上往下碰到的是橋面；橋旁邊是地面', () => {
    const onDeck = bridged.raycast({ x: 20, y: 10, z: 20 }, { x: 20, y: 10, z: -5 });
    expect(onDeck?.point.z).toBeCloseTo(flat);
    const beside = bridged.raycast({ x: 20, y: 16, z: 20 }, { x: 20, y: 16, z: -5 });
    expect(beside?.point.z).toBeCloseTo(terrain.heightAt(20, 16));
  });

  it('橋面下面是實心的：貼著河面飛的箭或視線會撞到橋的側面', () => {
    const hit = bridged.raycast({ x: 20, y: 2, z: 0.8 }, { x: 20, y: 18, z: 0.8 });
    expect(hit?.point.y).toBeCloseTo(7);
    // 從橋上面越過就不會碰到
    expect(bridged.raycast({ x: 20, y: 2, z: 3 }, { x: 20, y: 18, z: 3 })).toBeNull();
  });

  it('人的腳站在橋面上', () => {
    const u = { prevPos: { x: 20, y: 10 }, pos: { x: 20, y: 10 }, prevFacing: 0, facing: 0 } as UnitView;
    expect(unitPose(u, bridged, 1).foot.z).toBeCloseTo(flat);
  });

  it('戰鬥用的也是加上橋面的地形，站在橋上的人高度是橋面', () => {
    const battle = new Battle({ seed: 1, terrain, obstacles: [], spawns: [unit(1, 20, 10)], surfaces });
    expect(battle.terrain.heightAt(20, 10)).toBeCloseTo(flat);
    expect(bareGround(battle.terrain)).toBe(terrain);
  });
});
