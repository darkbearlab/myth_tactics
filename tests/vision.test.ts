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
import { inView, Vision } from '../src/sim/vision';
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
    const vision = new Vision(terrain, [], (u) => (u.band !== null ? `b${u.band}` : `t${u.team}`));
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
