import { describe, expect, it } from 'vitest';
import type { Surface } from '../src/sim/terrain/mapData';
import { DECK, DeckedTerrain, deckSegments } from '../src/view/bridgeDeck';
import type { UnitView } from '../src/sim/unit';
import { unitPose } from '../src/view/unitPose';
import { ground } from './helpers';

describe('橋面上的地面標記', () => {
  // 中間低、兩岸高，像橋下有河
  const terrain = ground(40, 20, (x) => (Math.abs(x - 20) < 6 ? 0.2 : 1));
  const surfaces: Surface[] = [{ kind: 'bridge', path: [[8, 10], [32, 10]], width: 6 }];
  const decked = new DeckedTerrain(terrain, deckSegments(surfaces, terrain));
  const top = 1 + DECK.lift + DECK.thickness / 2;

  it('在橋上時，標記的高度是橋面，不會被木板蓋住', () => {
    expect(decked.heightAt(20, 10)).toBeCloseTo(top);
    expect(decked.heightAt(20, 12.5)).toBeCloseTo(top);
    expect(decked.normalAt(20, 10)).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('不在橋上時，和原本的地形一樣', () => {
    expect(decked.heightAt(20, 15)).toBe(terrain.heightAt(20, 15));
    expect(decked.heightAt(4, 10)).toBe(terrain.heightAt(4, 10));
    expect(decked.normalAt(20, 15)).toEqual(terrain.normalAt(20, 15));
  });

  it('從上往下點橋，點到的是橋面；點橋旁邊仍是地面', () => {
    const onDeck = decked.raycast({ x: 20, y: 10, z: 20 }, { x: 20, y: 10, z: -5 });
    expect(onDeck?.point.z).toBeCloseTo(top);
    expect(onDeck?.point.x).toBeCloseTo(20);
    const beside = decked.raycast({ x: 20, y: 16, z: 20 }, { x: 20, y: 16, z: -5 });
    expect(beside?.point.z).toBeCloseTo(terrain.heightAt(20, 16));
  });

  it('人的腳站在橋面上', () => {
    const u = { prevPos: { x: 20, y: 10 }, pos: { x: 20, y: 10 }, prevFacing: 0, facing: 0 } as UnitView;
    expect(unitPose(u, decked, 1).foot.z).toBeCloseTo(top);
  });
});
