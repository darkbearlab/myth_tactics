/** 視野、面向和戰爭迷霧（SPEC §3.6） */
import { describe, expect, it } from 'vitest';
import { createBandBattle, createLevelBattle } from '../src/app/levelBattle';
import { TRIAL_BANDS } from '../src/roster/data/bands';
import { deploy, standardCampaign } from '../src/roster/roster';
import { Battle } from '../src/sim/battle';
import { VISION } from '../src/sim/data/vision';
import { BAND_TRIAL, LEVELS } from '../src/sim/data/levels';
import type { SquadSetup } from '../src/sim/data/squads';
import type { UnitKind } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import { SpatialIndex } from '../src/sim/spatial';
import type { Obstacle } from '../src/sim/terrain/mapData';
import type { UnitSpawn, UnitState } from '../src/sim/unit';
import { createUnit } from '../src/sim/unit';
import { foliageScreen, inView, Vision } from '../src/sim/vision';
import { canSee } from '../src/sim/combat/sight';
import { MAX_BODY_RADIUS } from '../src/sim/data/units';
import { NavGrid } from '../src/sim/nav/grid';
import { Heightfield } from '../src/sim/terrain/heightfield';
import { parseMap } from '../src/sim/terrain/mapData';
import type { Foliage } from '../src/sim/terrain/mapData';
import { ground, wall } from './helpers';

const EAST = 0;
const WEST = Math.PI;

/** 不會動、打不死、也不會出手的人 */
function still(id: number, x: number, y: number, team: 'player' | 'enemy', facing: number, kind: UnitKind = 'guard', band?: UnitSpawn['band']): UnitSpawn {
  const def = UNIT_DEFS[kind];
  return { id, team, pos: { x, y }, facing, def: { ...def, maxHp: 100000, speed: 0.0001, turnRate: 0.0001, melee: { ...def.melee, reach: -10 } }, ...(band ? { band } : {}) };
}

function battle(spawns: UnitSpawn[], obstacles: Obstacle[] = [], squads: SquadSetup[] = []): Battle {
  return new Battle({ seed: 1, terrain: ground(80, 40), obstacles, spawns, squads, combat: true, vision: true });
}

describe('視野範圍', () => {
  const terrain = ground(80, 40);
  const at = (x: number, y: number, facing: number, kind: UnitKind = 'guard'): UnitState => createUnit(still(1, x, y, 'player', facing, kind));

  it('面前扇形內、視距以內才看得到；身邊不管方向都察覺得到', () => {
    const me = at(20, 20, EAST);
    const sight = UNIT_DEFS.guard.sight;
    expect(inView(me, at(20 + sight - 1, 20, WEST), terrain)).toBe(true);
    expect(inView(me, at(20 + sight + 1, 20, WEST), terrain)).toBe(false);
    // 正後方 10 m 看不到；身邊 3 m 察覺得到
    expect(inView(me, at(10, 20, EAST), terrain)).toBe(false);
    expect(inView(me, at(17, 20, EAST), terrain)).toBe(true);
    // 側面超過 60° 看不到
    expect(inView(me, at(22, 30, EAST), terrain)).toBe(false);
  });

  it('兵種視距不同；站得高看得比較遠', () => {
    const target = at(20 + 25, 20, WEST);
    expect(inView(at(20, 20, EAST, 'guard'), target, terrain)).toBe(false);
    expect(inView(at(20, 20, EAST, 'skirmisher'), target, terrain)).toBe(true);
    // 西邊是 8 m 高的台地
    const hill = ground(80, 40, (x) => (x < 22 ? 8 : x < 26 ? 8 - (x - 22) * 1.75 : 1));
    expect(inView(at(20, 20, EAST, 'guard'), target, hill)).toBe(true);
  });
});

describe('戰鬥中的視野', () => {
  it('背對的敵人看不到；有岩石擋住也看不到；看不到的敵人不能指定攻擊', () => {
    const b = battle([still(1, 20, 20, 'player', EAST), still(9, 30, 20, 'enemy', WEST), still(10, 10, 20, 'enemy', EAST)]);
    b.step();
    expect(b.visible(9)).toBe(true);
    expect(b.visible(10)).toBe(false);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 10 });
    expect(b.step().filter((e) => e.type === 'commandRejected')).toMatchObject([{ reason: 'badTarget' }]);
    const blocked = battle([still(1, 20, 20, 'player', EAST), still(9, 30, 20, 'enemy', WEST)], [wall(24, 10, 1, 20)]);
    blocked.step();
    expect(blocked.visible(9)).toBe(false);
  });

  it('戰爭迷霧：面前看得到，背後沒去過；走開後原本看得到的地方變成去過', () => {
    const b = battle([{ ...still(1, 20, 20, 'player', EAST), def: UNIT_DEFS.guard }, still(9, 75, 38, 'enemy', WEST)]);
    b.step();
    const fog = b.fog!;
    expect(fog.stateAt(32, 20)).toBe(2);
    expect(fog.stateAt(6, 20)).toBe(0);
    b.enqueue({ type: 'move', team: 'player', unitIds: [1], point: { x: 20, y: 36 }, facing: Math.PI / 2, formation: 'line', width: null });
    for (let i = 0; i < 300; i++) b.step();
    expect(fog.stateAt(36, 14)).toBe(1);
  });

  it('沒有開啟視野時，一律看得到，也沒有迷霧', () => {
    const b = new Battle({ seed: 1, terrain: ground(80, 40), obstacles: [], spawns: [still(1, 20, 20, 'player', EAST), still(10, 10, 20, 'enemy', EAST)], combat: true });
    b.step();
    expect(b.visible(10)).toBe(true);
    expect(b.fog).toBeNull();
  });

  it('關卡戰鬥都開啟視野；開場時我方附近的地方已經看得到', () => {
    for (const { battle: b, start } of [
      { ...createLevelBattle(LEVELS[0]!, deploy(standardCampaign(0)), 1), start: LEVELS[0]!.start.center },
      { ...createBandBattle(BAND_TRIAL, TRIAL_BANDS, 1), start: BAND_TRIAL.start.center },
    ]) {
      expect(b.fog).not.toBeNull();
      expect(b.fog!.stateAt(start.x + 8, start.y)).toBe(2);
      // 開場時看不到任何敵人
      expect(b.units.filter((u) => u.team === 'enemy' && b.visible(u.id))).toEqual([]);
    }
  });
});

describe('情報共享', () => {
  /** 用 Vision 直接檢查：隊長看到敵人，範圍內的隊員知道，範圍外的不知道 */
  it('分組只在指揮範圍內共享看到的敵人', () => {
    const terrain = ground(80, 40);
    const units = [
      createUnit(still(1, 20, 20, 'player', EAST, 'guard', { id: 1, captain: true, rout: 'join' })),
      createUnit(still(2, 15, 20, 'player', WEST, 'guard', { id: 1, captain: false, rout: 'home' })),
      createUnit(still(3, 5, 30, 'player', WEST, 'guard', { id: 1, captain: false, rout: 'home' })),
      createUnit(still(9, 32, 20, 'enemy', WEST)),
    ];
    units[1]!.inCommand = true;
    units[2]!.inCommand = false;
    const vision = new Vision(terrain, [], [], (u) => (u.band !== null ? `b${u.band}` : `t${u.team}`));
    const index = new SpatialIndex();
    index.rebuild(units);
    vision.update(0, units, index, true);
    const foe = units[3]!;
    expect(vision.knows(units[0]!, foe, units)).toBe(true);
    expect(vision.knows(units[1]!, foe, units)).toBe(true);
    expect(vision.knows(units[2]!, foe, units)).toBe(false);
  });
});

describe('敵人的偵察', () => {
  const camp = (facing: number): Battle => {
    const squad: SquadSetup = {
      id: 'camp',
      team: 'enemy',
      kinds: { guard: 1 },
      center: { x: 40, y: 20 },
      facing,
      formation: 'loose',
      width: null,
      mission: { type: 'camp', awareness: { sight: 22, leash: 45, call: 26 } },
      unitIds: [9],
    };
    return battle([still(1, 28, 20, 'player', EAST), still(9, 40, 20, 'enemy', facing)], [], [squad]);
  };
  const alerted = (b: Battle): boolean => {
    const events: SimEvent[] = [];
    for (let i = 0; i < 150; i++) events.push(...b.step());
    return events.some((e) => e.type === 'alerted');
  };

  it('面向我方時會發現；背對時，12 m 外的人不會被發現', () => {
    expect(alerted(camp(WEST))).toBe(true);
    expect(alerted(camp(EAST))).toBe(false);
  });

  it('資料：視野規則的數值', () => {
    expect(VISION.halfCone).toBeCloseTo(1.05);
    expect(Object.values(UNIT_DEFS).every((d) => d.sight > 0)).toBe(true);
  });
});

describe('植被（SPEC §3.7）', () => {
  const trees = (x: number, y: number, r: number): Foliage => ({ x, y, r, density: 1, kind: 'trees' });

  it('遮蔽量是穿過植被的長度乘上濃密程度', () => {
    expect(foliageScreen({ x: 0, y: 0 }, { x: 20, y: 0 }, [trees(10, 0, 3)])).toBeCloseTo(6, 6);
    expect(foliageScreen({ x: 0, y: 0 }, { x: 20, y: 0 }, [{ ...trees(10, 0, 3), density: 0.5 }])).toBeCloseTo(3, 6);
    // 終點在植被裡：只算到終點
    expect(foliageScreen({ x: 0, y: 0 }, { x: 10, y: 0 }, [trees(10, 0, 3)])).toBeCloseTo(3, 6);
    expect(foliageScreen({ x: 0, y: 0 }, { x: 20, y: 0 }, [trees(10, 10, 3)])).toBe(0);
  });

  const woods = (enemyX: number, foliage: Foliage[]): Battle =>
    new Battle({
      seed: 1,
      terrain: ground(80, 40),
      obstacles: [],
      foliage,
      spawns: [still(1, 10, 20, 'player', EAST, 'skirmisher'), still(9, enemyX, 20, 'enemy', WEST)],
      combat: true,
      vision: true,
    });

  it('躲在植被深處的人看不到；靠近一點，或植被比較稀疏時看得到', () => {
    const deep = woods(30, [trees(30, 20, 5)]);
    deep.step();
    expect(deep.visible(9)).toBe(false);
    const edge = woods(26, [trees(30, 20, 5)]);
    edge.step();
    expect(edge.visible(9)).toBe(true);
    const thin = woods(30, [{ ...trees(30, 20, 5), density: 0.3, kind: 'bushes' }]);
    thin.step();
    expect(thin.visible(9)).toBe(true);
  });

  it('植被可以穿過；走進去以後，近在身邊的敵人看得到', () => {
    const b = woods(30, [trees(30, 20, 5)]);
    // 換成能正常移動的輕裝手
    const walker = new Battle({
      seed: 1,
      terrain: ground(80, 40),
      obstacles: [],
      foliage: [trees(30, 20, 5)],
      spawns: [{ id: 1, team: 'player', pos: { x: 10, y: 20 }, facing: EAST, def: { ...UNIT_DEFS.skirmisher, maxHp: 100000 } }, still(9, 30, 20, 'enemy', WEST)],
      combat: true,
      vision: true,
    });
    expect(b.visible(9)).toBe(false);
    walker.enqueue({ type: 'move', team: 'player', unitIds: [1], point: { x: 33, y: 23 }, facing: null, formation: 'line', width: null });
    for (let i = 0; i < 400; i++) walker.step();
    expect(Math.hypot(walker.unit(1)!.pos.x - 33, walker.unit(1)!.pos.y - 23)).toBeLessThan(1);
    expect(walker.visible(9)).toBe(true);
  });

  it('零散的樹濃密程度低，背後不會留下一大塊看不到的地方', () => {
    const lone = parseMap(BAND_TRIAL.map).foliage.filter((f) => f.r === 2 && f.kind === 'trees');
    expect(lone.length).toBeGreaterThan(10);
    for (const f of lone) expect(f.density).toBeLessThanOrEqual(0.3);
    // 輕裝手視距 30 m，正前方 10 m 有一棵孤樹：濃密程度 1 時，24 m 外就看不到；0.3 時仍看得到
    const dense = woods(75, [trees(20, 20, 2)]);
    dense.step();
    expect(dense.fog!.stateAt(34, 20)).not.toBe(2);
    const thin = woods(75, [{ ...trees(20, 20, 2), density: 0.3 }]);
    thin.step();
    expect(thin.fog!.stateAt(34, 20)).toBe(2);
  });

  it('樹林後面的迷霧格子看不到', () => {
    const b = woods(75, [trees(24, 20, 6)]);
    b.step();
    expect(b.fog!.stateAt(14, 20)).toBe(2);
    expect(b.fog!.stateAt(36, 20)).toBe(0);
  });
});

describe('分組試驗地圖的村落和樹林', () => {
  it('有小屋、矮牆、樹林和灌木；矮牆看得過去，但不能穿過', () => {
    const map = parseMap(BAND_TRIAL.map);
    const kinds = new Set(map.obstacles.map((o) => o.kind));
    // 原本的方塊岩石已經拿掉，只剩小屋和矮牆（設計師在 2026-12-04 要求）
    expect(kinds).toEqual(new Set(['hut', 'wall']));
    expect(new Set(map.surfaces.map((x) => x.kind))).toEqual(new Set(['river', 'swamp', 'shallows', 'deep', 'bridge']));
    expect(new Set(map.foliage.map((f) => f.kind))).toEqual(new Set(['trees', 'bushes']));
    const terrain = new Heightfield(map);
    const grid = new NavGrid(terrain, map.obstacles, MAX_BODY_RADIUS);
    const wall = map.obstacles.find((o) => o.kind === 'wall' && o.w > o.h)!;
    const mid = wall.x + wall.w / 2;
    const south = { x: mid, y: wall.y - 2 };
    const north = { x: mid, y: wall.y + wall.h + 2 };
    expect(grid.lineWalkable(south, north)).toBe(false);
    const a = createUnit(still(1, south.x, south.y, 'player', Math.PI / 2));
    const b = createUnit(still(2, north.x, north.y, 'enemy', -Math.PI / 2));
    expect(canSee(a, b, terrain, map.obstacles)).toBe(true);
    // 小屋比人高，擋住視線
    const hut = map.obstacles.find((o) => o.kind === 'hut')!;
    const west = createUnit(still(3, hut.x - 2, hut.y + hut.h / 2, 'player', 0));
    const east = createUnit(still(4, hut.x + hut.w + 2, hut.y + hut.h / 2, 'enemy', Math.PI));
    expect(canSee(west, east, terrain, map.obstacles)).toBe(false);
  });
});
