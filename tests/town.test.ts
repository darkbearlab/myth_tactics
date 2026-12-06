/** 城鎮建築和佈景（SPEC §3.9）：地圖格式、樣品地圖、建築造型和火 */
import { describe, expect, it } from 'vitest';
import { Box3 } from 'three';
import { CAPITAL, TOWN_SAMPLE } from '../src/sim/data/levels';
import { newWarband } from '../src/roster/warband';
import { setups } from '../src/app/warbandFlow';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle, ObstacleKind } from '../src/sim/terrain/mapData';
import { MAP_VERSION, MapDataError, parseMap } from '../src/sim/terrain/mapData';
import { createBandBattle, createSetupBattle } from '../src/app/levelBattle';
import { TOWN_SAMPLE_BANDS } from '../src/roster/data/bands';
import { BUILDING_KINDS, buildingMesh } from '../src/view/buildings';
import { FireLayer, FireLights } from '../src/view/fireLayer';
import { Vector3 } from 'three';
import { ground } from './helpers';

const base = () => ({ version: MAP_VERSION, id: 't', name: 't', width: 20, height: 20, heights: Array(21 * 21).fill(0), obstacles: [], foliage: [], surfaces: [] });
const codeOf = (raw: unknown): string => {
  try {
    parseMap(raw);
    return 'ok';
  } catch (e) {
    return e instanceof MapDataError ? e.code : 'other';
  }
};

describe('地圖格式：建築種類和佈景', () => {
  it('新的建築種類都能讀取；佈景沒填時是空的', () => {
    for (const kind of BUILDING_KINDS) {
      expect(codeOf({ ...base(), obstacles: [{ x: 2, y: 2, w: 4, h: 3, bottom: 0, top: 5, kind }] })).toBe('ok');
    }
    expect(parseMap(base()).scenery).toEqual([]);
  });

  it('火和拱門可以讀取；種類或範圍不對時報錯', () => {
    const map = parseMap({ ...base(), scenery: [{ kind: 'fire', x: 5, y: 5, r: 1 }, { kind: 'arch', x: 4, y: 4, w: 4, h: 3, bottom: 4, top: 7 }] });
    expect(map.scenery.map((s) => s.kind)).toEqual(['fire', 'arch']);
    expect(codeOf({ ...base(), scenery: [{ kind: 'fire', x: 5, y: 5, r: 0 }] })).toBe('badScenery');
    expect(codeOf({ ...base(), scenery: [{ kind: 'smoke', x: 5, y: 5, r: 1 }] })).toBe('badScenery');
    expect(codeOf({ ...base(), scenery: [{ kind: 'arch', x: 4, y: 4, w: 4, h: 3, bottom: 7, top: 4 }] })).toBe('badScenery');
    expect(codeOf({ ...base(), scenery: [{ kind: 'fire', x: 30, y: 5, r: 1 }] })).toBe('badScenery');
    expect(codeOf({ ...base(), scenery: 'fire' })).toBe('badScenery');
  });

  it('佈景不擋路：拱門和火底下的格子照樣走得過去', () => {
    const map = parseMap({ ...base(), scenery: [{ kind: 'arch', x: 6, y: 6, w: 8, h: 8, bottom: 3, top: 6 }, { kind: 'fire', x: 10, y: 10, r: 2 }] });
    const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, () => false);
    expect(grid.componentAt(10, 10)).toBe(grid.componentAt(3, 3));
  });
});

describe('城鎮建築樣品', () => {
  const map = parseMap(TOWN_SAMPLE.map);

  it('每一種建築都有，也有火和城門拱門', () => {
    const kinds = new Set(map.obstacles.map((o) => o.kind));
    for (const k of BUILDING_KINDS) expect(kinds.has(k)).toBe(true);
    expect(map.scenery.some((s) => s.kind === 'fire')).toBe(true);
    expect(map.scenery.some((s) => s.kind === 'arch')).toBe(true);
  });

  it('首席騎士帶盾衛、長柄手和兩名弓手，可以開戰', () => {
    const { battle } = createBandBattle(TOWN_SAMPLE, TOWN_SAMPLE_BANDS, 1);
    expect(battle.units.filter((u) => u.team === 'player').map((u) => u.def.kind).sort()).toEqual(['archer', 'archer', 'guard', 'polearm', 'skirmisher']);
    expect(battle.units.some((u) => u.team === 'enemy')).toBe(false);
    expect(battle.scenery).toEqual(map.scenery);
  });
});

describe('建築造型（只是外觀）', () => {
  const one = (kind: ObstacleKind, w = 8, h = 5): Obstacle => ({ x: 10, y: 10, w, h, bottom: 0, top: 7, kind });

  it('沒有城鎮建築時不產生網格；岩石、小屋和矮牆不歸這裡畫', () => {
    expect(buildingMesh([], [])).toBeNull();
    expect(buildingMesh([one('hut'), one('wall'), one('rock')], [])).toBeNull();
  });

  it('每一種建築都畫在自己的範圍附近；南北向較長的建築會轉向', () => {
    for (const kind of BUILDING_KINDS) {
      for (const [w, h] of [[8, 5], [5, 8]] as const) {
        const mesh = buildingMesh([one(kind, w, h)], [])!;
        const box = new Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as never);
        // Three.js 的 x 往東、z 往南：範圍是 x 10～10+w，z -(10+h)～-10；屋簷、牆垛和焦梁可以超出一點
        const margin = 1.8;
        expect(box.min.x).toBeGreaterThan(10 - margin);
        expect(box.max.x).toBeLessThan(10 + w + margin);
        expect(box.min.z).toBeGreaterThan(-(10 + h) - margin);
        expect(box.max.z).toBeLessThan(-10 + margin);
        expect(box.min.y).toBeGreaterThanOrEqual(-0.01);
        mesh.geometry.dispose();
      }
    }
  });

  it('拱門畫在通道上方，底下留空', () => {
    const mesh = buildingMesh([], [{ kind: 'arch', x: 4, y: 4, w: 6, h: 6, bottom: 4.5, top: 7 }])!;
    const box = new Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as never);
    // 吊閘的尖齒垂到底部下面 0.5 m
    expect(box.min.y).toBeGreaterThan(3.9);
    expect(box.max.y).toBeLessThanOrEqual(7.01);
  });
});

describe('場景的火', () => {
  it('每處火有光暈、煙、火焰和火星四種粒子；沒有火時不畫', () => {
    const terrain = ground(20, 20);
    expect(new FireLayer([], terrain).objects).toHaveLength(0);
    const layer = new FireLayer([{ kind: 'fire', x: 5, y: 5, r: 1 }, { kind: 'arch', x: 1, y: 1, w: 2, h: 2, bottom: 3, top: 4 }], terrain);
    expect(layer.objects).toHaveLength(4);
    expect(layer.spots).toHaveLength(1);
  });

  it('點光源數量固定，分給離焦點最近的火，用不到的亮度是 0', () => {
    const lights = new FireLights();
    const spots = [
      { pos: new Vector3(0, 0, 0), r: 1 },
      { pos: new Vector3(100, 0, 0), r: 1 },
    ];
    lights.update(spots, new Vector3(1, 0, 0), 0);
    expect(lights.lights[0]!.position.x).toBe(0);
    expect(lights.lights[1]!.position.x).toBe(100);
    for (const l of lights.lights.slice(2)) expect(l.intensity).toBe(0);
    expect(lights.lights[0]!.intensity).toBeGreaterThan(0);
  });
});

describe('第一關：舊王都（SPEC §21）', () => {
  const map = parseMap(CAPITAL.map);
  const grid = new NavGrid(new Heightfield(map), map.obstacles, MAX_BODY_RADIUS, () => false);
  const same = (a: { x: number; y: number }, b: { x: number; y: number }) => grid.componentAt(a.x, a.y) === grid.componentAt(b.x, b.y);
  const start = CAPITAL.start.center;

  it('從南門走得到北門外的撤離區；西線窄巷和東線院子都通', () => {
    for (const p of [{ x: 48, y: 117 }, { x: 28.5, y: 40 }, { x: 66, y: 34 }, { x: 48, y: 75 }]) expect(same(start, p)).toBe(true);
    // 城堡區圍起來，進不去
    expect(same(start, { x: 12, y: 30 })).toBe(false);
  });

  it('主街被燃燒的路障堵住，上面有火', () => {
    const barricade = map.obstacles.find((o) => o.kind === 'barricade' && o.x === 44 && o.w === 8)!;
    expect(barricade).toBeDefined();
    expect(map.scenery.some((s) => s.kind === 'fire' && s.x >= barricade.x && s.x <= barricade.x + barricade.w && Math.abs(s.y - barricade.y) < 2)).toBe(true);
  });

  it('敵人站在指定的位置、面向指定的方向，人少而零散', () => {
    const w = newWarband();
    const { battle } = createSetupBattle(CAPITAL, setups(w), 7);
    const enemies = battle.everyone.filter((u) => u.team === 'enemy');
    const spots = CAPITAL.enemies.flatMap((e) => e.spots!.map((p) => ({ p, facing: e.facing })));
    expect(enemies).toHaveLength(spots.length);
    expect(enemies.length).toBeLessThanOrEqual(14);
    for (const { p, facing } of spots) {
      const u = enemies.find((e) => Math.hypot(e.pos.x - p.x, e.pos.y - p.y) < 1e-6)!;
      expect(u).toBeDefined();
      expect(u.facing).toBeCloseTo(facing);
    }
    // 只有一隻人類（弓手），其他都是怪物
    expect(enemies.filter((u) => ['guard', 'polearm', 'archer', 'skirmisher'].includes(u.def.kind))).toHaveLength(1);
  });
});
