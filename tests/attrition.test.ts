/** 警戒行為和關卡目標（SPEC §7.6、§8.1） */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import type { ObjectiveDef } from '../src/sim/data/objectives';
import type { Awareness, Mission, SquadSetup } from '../src/sim/data/squads';
import { COMMANDER } from '../src/sim/data/squads';
import type { UnitKind } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { Vec2 } from '../src/sim/math';
import type { Obstacle } from '../src/sim/terrain/mapData';
import type { UnitSpawn } from '../src/sim/unit';
import { checkBodies, dist, ground, move, unit, wall } from './helpers';

type Side = 'player' | 'enemy';

const AWARE: Awareness = { sight: 15, leash: 30, call: 20 };
/** 足夠讓每一隊至少決策一次 */
const ONE_DECISION = COMMANDER.interval + 2;

/** 不會動手也打不死；speed 可以調整 */
function dummy(id: number, x: number, y: number, team: Side, speed = 0.0001, kind: UnitKind = 'skirmisher'): UnitSpawn {
  const def = UNIT_DEFS[kind];
  return { ...unit(id, x, y, kind, team), def: { ...def, maxHp: 100000, speed, melee: { ...def.melee, reach: -10 } } };
}

function squad(id: string, unitIds: number[], center: Vec2, mission: Mission = { type: 'camp', awareness: AWARE }): SquadSetup {
  return { id, team: 'enemy', kinds: {}, unitIds, center, facing: Math.PI, formation: 'loose', width: null, mission };
}

function battle(spawns: UnitSpawn[], squads: SquadSetup[] = [], objectives: ObjectiveDef[] = [], obstacles: Obstacle[] = []): Battle {
  return new Battle({ seed: 1, terrain: ground(120, 60), obstacles, spawns, squads, objectives, combat: true });
}

function run(b: Battle, ticks: number, each?: () => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    checkBodies(b);
    each?.();
  }
  return out;
}

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('敵人的警戒', () => {
  it('超過警戒距離，或隔著岩壁時，不會發現我方；看得到才會警戒', () => {
    const at = (x: number, obstacles: Obstacle[] = []): Battle =>
      battle([dummy(1, x, 30, 'player'), unit(2, 50, 30, 'guard', 'enemy', Math.PI)], [squad('a', [2], { x: 50, y: 30 })], [], obstacles);
    for (const b of [at(50 - AWARE.sight - 1), at(40, [wall(45, 10, 1, 40)])]) {
      expect(of(run(b, ONE_DECISION * 3), 'alerted')).toEqual([]);
      expect(b.awareness(2)).toEqual({ sight: AWARE.sight, alerted: false });
      expect(b.unit(2)!.pos).toEqual({ x: 50, y: 30 });
    }
    const seen = at(40);
    expect(of(run(seen, ONE_DECISION), 'alerted')).toEqual([{ type: 'alerted', team: 'enemy', squadId: 'a', called: false }]);
    expect(seen.awareness(2)!.alerted).toBe(true);
    expect(seen.awareness(1)).toBeNull();
  });

  it('還沒警戒時，遠程敵人不會開火；發現我方後才會射擊', () => {
    const make = (x: number): Battle =>
      battle([dummy(1, x, 30, 'player'), unit(2, 50, 30, 'archer', 'enemy', Math.PI)], [squad('a', [2], { x: 50, y: 30 })]);
    // 在射程內，但在警戒距離外
    const unaware = make(30);
    expect(unaware.previewShot(2, 1)?.ok).toBe(true);
    expect(of(run(unaware, 300), 'damage')).toEqual([]);
    expect(unaware.unit(2)!.firePolicy).toBe('cease');
    const aware = make(38);
    expect(of(run(aware, 200), 'shot').length).toBeGreaterThan(0);
    expect(aware.unit(2)!.firePolicy).toBe('free');
  });

  it('只通知附近的隊伍，而且不會一隊接一隊傳下去', () => {
    // 2 發現我方；3 在通知距離內；4 只在 3 的通知距離內
    const spawns = [
      dummy(1, 40, 30, 'player'),
      dummy(2, 52, 30, 'enemy'),
      dummy(3, 68, 30, 'enemy'),
      dummy(4, 84, 30, 'enemy'),
    ];
    const b = battle(spawns, [squad('a', [2], { x: 52, y: 30 }), squad('b', [3], { x: 68, y: 30 }), squad('c', [4], { x: 84, y: 30 })]);
    const events = of(run(b, ONE_DECISION * 6), 'alerted');
    expect(events.map((e) => [e.squadId, e.called])).toEqual([['a', false], ['b', true]]);
    expect(b.awareness(4)!.alerted).toBe(false);
  });

  it('在警戒距離外被攻擊時，也會警戒並追過來', () => {
    const b = battle(
      [unit(1, 28, 30, 'archer', 'player'), { ...unit(2, 50, 30, 'guard', 'enemy', Math.PI), def: { ...UNIT_DEFS.guard, maxHp: 5000, shield: undefined } as never }],
      [squad('a', [2], { x: 50, y: 30 })],
    );
    const events = run(b, 600);
    expect(of(events, 'alerted').length).toBeGreaterThan(0);
    expect(b.unit(2)!.pos.x).toBeLessThan(46);
  });

  it('不會追出範圍；跟丟後回到營地，並重新停火', () => {
    const home = { x: 60, y: 30 };
    const b = battle(
      [dummy(1, 48, 30, 'player', 5), dummy(2, home.x, home.y, 'enemy', 3), dummy(3, home.x, home.y + 3, 'enemy', 3, 'archer')],
      [squad('a', [2, 3], home)],
    );
    run(b, ONE_DECISION);
    expect(b.awareness(2)!.alerted).toBe(true);
    b.enqueue(move([1], 4, 30));
    let furthest = 0;
    run(b, 600, () => (furthest = Math.max(furthest, dist(b.unit(2)!.pos, home))));
    expect(furthest).toBeGreaterThan(4);
    expect(furthest).toBeLessThanOrEqual(AWARE.leash + 1);
    run(b, 900);
    expect(b.awareness(2)!.alerted).toBe(false);
    expect(dist(b.unit(2)!.pos, home)).toBeLessThan(COMMANDER.returnDistance + 2);
    expect(b.unit(3)!.firePolicy).toBe('cease');
  });

  it('巡邏隊會來回巡邏；沒有發現我方時，不會靠近我方', () => {
    const route = [{ x: 60, y: 15 }, { x: 60, y: 45 }];
    const b = battle([dummy(1, 10, 30, 'player'), dummy(2, 60, 15, 'enemy', 4)], [
      squad('p', [2], route[0]!, { type: 'patrol', route, awareness: AWARE }),
    ]);
    let north = 0;
    let visits = 0;
    let wasNorth = false;
    run(b, 1800, () => {
      const { x, y } = b.unit(2)!.pos;
      expect(x).toBeGreaterThan(55);
      north = Math.max(north, y);
      const isNorth = y > 38;
      if (isNorth && !wasNorth) visits++;
      if (isNorth || y < 22) wasNorth = isNorth;
    });
    expect(north).toBeGreaterThan(38);
    expect(visits).toBeGreaterThanOrEqual(2);
  });

  it('查詢警戒狀態不會改變戰況', () => {
    const b = battle([dummy(1, 40, 30, 'player'), dummy(2, 50, 30, 'enemy')], [squad('a', [2], { x: 50, y: 30 })]);
    run(b, ONE_DECISION);
    const before = b.hash();
    b.awareness(1);
    b.awareness(2);
    expect(b.hash()).toBe(before);
  });
});

describe('關卡目標', () => {
  const zone = (x: number, y: number, radius = 5) => ({ center: { x, y }, radius });

  it('占領：離開會歸零，有敵人時暫停；占領後就不會失去，也不必打倒所有敵人', () => {
    const b = battle(
      [dummy(1, 20, 30, 'player', 5), dummy(2, 100, 30, 'enemy', 5)],
      [],
      [{ type: 'capture', zones: [zone(20, 30), zone(60, 30)], need: 2, holdSeconds: 4 }],
    );
    run(b, 30);
    expect(b.objectives[0]!.zones[0]).toBeCloseTo(0.25, 2);
    b.enqueue(move([1], 40, 30));
    run(b, 150);
    expect(b.objectives[0]!.zones[0]).toBe(0);
    b.enqueue(move([1], 20, 30));
    const taken = run(b, 330);
    expect(of(taken, 'zoneTaken')).toEqual([{ type: 'zoneTaken', index: 0, zone: 0 }]);
    // 敵人進入第二個區域後，進度暫停
    b.enqueue({ ...move([2], 62, 30), team: 'enemy' });
    run(b, 300);
    b.enqueue(move([1], 58, 30));
    run(b, 400);
    expect(b.objectives[0]!.zones).toEqual([1, 0]);
    expect(b.outcome).toBeNull();
    b.enqueue({ ...move([2], 100, 30), team: 'enemy' });
    const last = run(b, 300);
    expect(of(last, 'objectiveDone')).toEqual([{ type: 'objectiveDone', index: 0 }]);
    expect(b.outcome).toBe('victory');
    expect(b.unit(2)).toBeDefined();
  });

  it('只需要占領其中幾處時，達到數量就算完成', () => {
    const b = battle([dummy(1, 20, 30, 'player'), dummy(2, 100, 30, 'enemy')], [], [
      { type: 'capture', zones: [zone(20, 30), zone(60, 30)], need: 1, holdSeconds: 1 },
    ]);
    run(b, 40);
    expect(b.outcome).toBe('victory');
  });

  it('打倒：指定部隊全滅就完成，其他敵人還在也沒關係；只打倒其他敵人不算', () => {
    const killer: UnitSpawn = {
      ...unit(1, 20, 30, 'guard'),
      def: { ...UNIT_DEFS.guard, maxHp: 100000, melee: { ...UNIT_DEFS.guard.melee, accuracy: 9, damage: [500, 500] } },
    };
    const weak = (id: number, x: number): UnitSpawn => ({ ...dummy(id, x, 30, 'enemy'), def: { ...dummy(id, x, 30, 'enemy').def, maxHp: 1 } });
    const make = (target: string): Battle =>
      battle([killer, weak(2, 21.2), weak(3, 100)], [squad('near', [2], { x: 21.2, y: 30 }), squad('far', [3], { x: 100, y: 30 })], [
        { type: 'defeat', squads: [target] },
      ]);
    const near = make('near');
    run(near, 200);
    expect(near.outcome).toBe('victory');
    expect(near.unit(3)).toBeDefined();
    const far = make('far');
    run(far, 200);
    expect(far.unit(2)).toBeUndefined();
    expect(far.objectives[0]!.targets).toEqual([3]);
    expect(far.outcome).toBeNull();
  });

  it('撤離：先完成其他目標，所有人都到達，而且出口附近沒有敵人才算', () => {
    const b = battle([dummy(1, 100, 30, 'player', 5), dummy(2, 60, 30, 'player', 5), dummy(3, 100, 50, 'enemy', 5)], [], [
      { type: 'capture', zones: [zone(60, 30)], need: 1, holdSeconds: 3 },
      { type: 'escape', zone: zone(100, 30), minimum: 2, clear: 25 },
    ]);
    run(b, 60);
    expect(b.objectives[1]).toMatchObject({ inside: 1, blockers: 1, done: false });
    run(b, 60);
    expect(b.objectives[0]!.done).toBe(true);
    b.enqueue(move([2], 102, 32));
    run(b, 600);
    expect(b.objectives[1]).toMatchObject({ inside: 2, blockers: 1, done: false });
    expect(b.outcome).toBeNull();
    // 把敵人引開也可以，不一定要打倒
    b.enqueue({ ...move([3], 60, 50), team: 'enemy' });
    run(b, 400);
    expect(b.outcome).toBe('victory');
  });

  it('生還人數不夠撤離，或我方全滅時失敗', () => {
    const short = battle([dummy(1, 20, 30, 'player'), dummy(2, 100, 30, 'enemy')], [], [
      { type: 'escape', zone: zone(20, 30), minimum: 2, clear: 10 },
    ]);
    run(short, 1);
    expect(short.outcome).toBe('defeat');
  });

  it('開場暫停、還沒推進時，就能看到指定部隊、出口附近的敵人和到達人數', () => {
    const b = battle([dummy(1, 20, 30, 'player'), dummy(2, 24, 30, 'enemy')], [squad('a', [2], { x: 24, y: 30 })], [
      { type: 'defeat', squads: ['a'] },
      { type: 'escape', zone: zone(20, 30), minimum: 1, clear: 10 },
    ]);
    expect(b.tick).toBe(0);
    expect(b.objectives[0]).toMatchObject({ targets: [2], done: false });
    expect(b.objectives[1]).toMatchObject({ inside: 1, blockers: 1, done: false });
  });

  it('有目標時，打倒所有敵人也不會直接獲勝', () => {
    const b = battle([dummy(1, 20, 30, 'player')], [], [{ type: 'capture', zones: [zone(100, 30)], need: 1, holdSeconds: 1 }]);
    run(b, 60);
    expect(b.outcome).toBeNull();
  });
});
