import { COUNTER_RULES } from '../src/sim/data/tags';
import { POISE_RULES } from '../src/sim/data/combat';
import { describe, expect, it } from 'vitest';
import { createScenario } from '../src/app/p2Scenarios';
import { Battle } from '../src/sim/battle';
import { blastShare } from '../src/sim/combat/explosion';
import type { Command } from '../src/sim/commands';
import type { UnitDef, UnitKind } from '../src/sim/data/units';
import { SOLDIER_KINDS, UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import { formationOffsets, placeSlots } from '../src/sim/formation/slots';
import { NavGrid } from '../src/sim/nav/grid';
import type { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle } from '../src/sim/terrain/mapData';
import type { UnitSpawn } from '../src/sim/unit';
import { createUnit } from '../src/sim/unit';
import { checkBodies, dist, ground, move, runUntilIdle, unit, wall } from './helpers';

type Side = 'player' | 'enemy';

function fight(spawns: UnitSpawn[], obstacles: Obstacle[] = [], terrain: Heightfield = ground(60, 30)): Battle {
  return new Battle({ seed: 1, terrain, obstacles, spawns, combat: true });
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

function custom(id: number, x: number, y: number, team: Side, kind: UnitKind, def: Partial<UnitDef>, facing = 0): UnitSpawn {
  return { ...unit(id, x, y, kind, team, facing), def: { ...UNIT_DEFS[kind], ...def } };
}

/** 不會動手、打不死，也幾乎不會移動的靶子 */
const dummy = (id: number, x: number, y: number, team: Side = 'enemy', kind: UnitKind = 'skirmisher'): UnitSpawn =>
  custom(id, x, y, team, kind, { maxHp: 100000, speed: 0.0001, defense: 0, melee: { ...UNIT_DEFS[kind].melee, reach: -10 } });

const attack = (id: number, targetId: number): Command => ({ type: 'attack', team: 'player', unitIds: [id], targetId });
const grenadeDef = UNIT_DEFS.grenadier.ranged!;
const chargeDef = UNIT_DEFS.sapper.charge!;

describe('爆炸', () => {
  const terrain = ground(30, 30);
  const blast = { radius: 4, edge: 0.25, stagger: 0 };
  const center = { x: 10, y: 10, z: 1.25 };
  const at = (x: number, obstacles: Obstacle[] = []): number =>
    blastShare({ terrain, obstacles }, center, blast, createUnit(unit(1, x, 10)));

  it('中心傷害最高，越往外越低，範圍外不受傷', () => {
    expect(at(10)).toBe(1);
    expect(at(12)).toBeLessThan(1);
    expect(at(13)).toBeLessThan(at(12));
    expect(at(14.3)).toBeGreaterThanOrEqual(blast.edge);
    expect(at(14.5)).toBe(0);
  });

  it('牆和山丘可以當掩護；矮牆擋不住露出來的上半身', () => {
    expect(at(13, [wall(11, 5, 0.5, 10)])).toBe(0);
    expect(at(13, [{ x: 12, y: 5, w: 0.3, h: 10, bottom: 0, top: 1.6 }])).toBeGreaterThan(0);
    const hill = ground(30, 30, (x) => (x === 12 ? 5 : 1));
    expect(blastShare({ terrain: hill, obstacles: [] }, center, blast, createUnit(unit(1, 13.5, 10)))).toBe(0);
  });
});

describe('擲彈兵', () => {
  const straight = (extra: Partial<typeof grenadeDef> = {}): Partial<UnitDef> => ({ ranged: { ...grenadeDef, spread: 0, ...extra } });

  it('榴彈會爆炸並波及附近多名敵人；盾牌擋不住', () => {
    const b = fight([
      custom(1, 10, 15, 'player', 'grenadier', straight()),
      dummy(2, 22, 15, 'enemy', 'guard'),
      dummy(3, 22, 16, 'enemy', 'guard'),
      dummy(4, 22, 20),
    ]);
    const events: SimEvent[] = [];
    while (of(events, 'explosion').length === 0 && b.tick < 300) events.push(...run(b, 1));
    const hits = of(events, 'damage');
    expect(hits.map((h) => h.targetId).sort()).toEqual([2, 3]);
    expect(hits.every((h) => h.by === 'blast' && !h.friendly)).toBe(true);
    expect(of(events, 'blocked')).toEqual([]);
  });

  it('自動模式優先拋射；每次投擲用掉一個榴彈，用完會通知並改用近戰', () => {
    const b = fight([custom(1, 10, 15, 'player', 'grenadier', straight({ ammo: 2 })), dummy(2, 22, 15)]);
    expect(b.previewShot(1, 2)).toMatchObject({ ok: true, arc: 'lob', blast: { radius: grenadeDef.blast!.radius } });
    const events = run(b, 600);
    expect(of(events, 'shot').length).toBe(2);
    expect(of(events, 'outOfAmmo')).toEqual([{ type: 'outOfAmmo', unitId: 1 }]);
    expect(b.unit(1)!.ammo).toBe(0);
    expect(b.previewShot(1, 2)).toBeNull();
    b.enqueue(attack(1, 2));
    const later = run(b, 600);
    expect(of(later, 'shot')).toEqual([]);
    expect(of(later, 'damage').some((d) => d.sourceId === 1 && d.by === 'melee')).toBe(true);
  });

  it('隊友在爆炸範圍內時不投擲；預覽會標出那名隊友', () => {
    const b = fight([custom(1, 10, 15, 'player', 'grenadier', straight()), dummy(2, 22, 15), dummy(3, 22, 16.5, 'player')]);
    expect(b.previewShot(1, 2)).toMatchObject({ ok: false, reason: 'unsafe', risk: 1, allies: [3] });
    b.enqueue(attack(1, 2));
    const events = run(b, 120);
    expect(of(events, 'shot')).toEqual([]);
    expect(of(events, 'noShot')[0]?.reason).toBe('unsafe');
  });

  it('投擲後才進入範圍的隊友也會受傷，並記錄為誤傷', () => {
    const b = fight([
      custom(1, 10, 15, 'player', 'grenadier', straight({ ammo: 1 })),
      dummy(2, 22, 15),
      custom(3, 22, 22, 'player', 'skirmisher', { maxHp: 1000 }),
    ]);
    const events: SimEvent[] = [];
    while (of(events, 'shot').length === 0) events.push(...run(b, 1));
    b.enqueue(move([3], 22, 16.2));
    events.push(...run(b, 120));
    const friendly = of(events, 'damage').filter((d) => d.friendly);
    // 火罐炸開後地上的火也會燒到隊友（SPEC §20），所以另外算燒傷
    expect(friendly.filter((d) => d.by === 'blast')).toMatchObject([{ sourceId: 1, targetId: 3, by: 'blast' }]);
    expect(friendly.every((d) => d.by === 'blast' || d.by === 'burn')).toBe(true);
    expect(b.unit(1)!.record.friendlyDamage).toBe(friendly.reduce((n, d) => n + d.amount, 0));
  });
});

describe('爆破兵', () => {
  const sturdy = { maxHp: 1000 };

  it('放下炸藥後撤退；時間到才爆炸，放置者能離開範圍', () => {
    const b = fight([custom(1, 10, 15, 'player', 'sapper', sturdy), dummy(2, 11.6, 15)]);
    const events: SimEvent[] = [];
    while (of(events, 'chargePlaced').length === 0 && b.tick < 200) events.push(...run(b, 1));
    expect(b.charges.length).toBe(1);
    expect(b.unit(1)!.ammo).toBe(chargeDef.count - 1);
    const placedAt = b.tick;
    while (of(events, 'explosion').length === 0 && b.tick < 600) events.push(...run(b, 1));
    expect(b.tick - placedAt).toBeGreaterThanOrEqual(Math.round(chargeDef.fuse * 30) - 1);
    expect(b.tick - placedAt).toBeLessThanOrEqual(Math.round(chargeDef.fuse * 30) + 1);
    expect(b.charges).toEqual([]);
    expect(of(events, 'damage').filter((d) => d.by === 'blast').map((d) => d.targetId)).toEqual([2]);
    expect(of(events, 'explosion').length).toBe(1);
  });

  it('被打倒時不會爆炸；已經放好的炸藥在他陣亡後仍會爆炸', () => {
    const killed = fight([custom(1, 10, 15, 'player', 'sapper', { maxHp: 1 }), unit(2, 10.95, 15, 'skirmisher', 'enemy', Math.PI), dummy(3, 40, 15, 'player')]);
    const events = run(killed, 300);
    expect(of(events, 'death').map((d) => d.unitId)).toContain(1);
    expect(of(events, 'explosion')).toEqual([]);

    const b = fight([
      custom(1, 10, 15, 'player', 'sapper', { maxHp: 1, speed: 0.0001 }),
      dummy(2, 11.6, 15),
      dummy(3, 40, 15, 'player'),
      custom(4, 15, 15, 'enemy', 'skirmisher', { speed: 6 }, Math.PI),
    ]);
    b.enqueue({ type: 'hold', team: 'enemy', unitIds: [4] });
    const later: SimEvent[] = [];
    while (of(later, 'chargePlaced').length === 0 && b.tick < 200) later.push(...run(b, 1));
    b.enqueue({ type: 'attack', team: 'enemy', unitIds: [4], targetId: 1 });
    later.push(...run(b, 120));
    const deathAt = later.findIndex((e) => e.type === 'death' && e.unitId === 1);
    const blastAt = later.findIndex((e) => e.type === 'explosion');
    expect(deathAt).toBeGreaterThan(-1);
    expect(blastAt).toBeGreaterThan(deathAt);
  });

  it('旁邊有隊友、停火或堅守時不放炸藥，改用近戰', () => {
    const base = (): UnitSpawn[] => [custom(1, 10, 15, 'player', 'sapper', sturdy), dummy(2, 11.05, 15)];
    const check = (b: Battle): void => {
      const events = run(b, 200);
      expect(of(events, 'chargePlaced')).toEqual([]);
      expect([...of(events, 'damage'), ...of(events, 'miss')].some((e) => e.sourceId === 1)).toBe(true);
    };
    check(fight([...base(), dummy(3, 10, 16.5, 'player')]));
    for (const cmd of [
      { type: 'setFirePolicy', team: 'player', unitIds: [1], policy: 'cease' },
      { type: 'hold', team: 'player', unitIds: [1] },
    ] as const) {
      const b = fight(base());
      b.enqueue(cmd);
      check(b);
    }
  });

  it('炸藥把附近的人炸倒，往外推 1.5 m（SPEC §7.6）', () => {
    const b = fight([
      custom(1, 10, 15, 'player', 'sapper', sturdy),
      dummy(2, 11.6, 15),
      custom(3, 12.6, 15, 'enemy', 'skirmisher', { maxHp: 1000, melee: { ...UNIT_DEFS.skirmisher.melee, reach: -10 } }, Math.PI),
    ]);
    b.enqueue({ type: 'hold', team: 'enemy', unitIds: [3] });
    const events: SimEvent[] = [];
    while (of(events, 'chargePlaced').length === 0 && b.tick < 200) events.push(...run(b, 1));
    const start = b.unit(3)!.pos;
    while (b.charges.length > 0) events.push(...run(b, 1));
    expect(of(events, 'knockedDown').some((e) => e.unitId === 3)).toBe(true);
    expect(dist(b.unit(3)!.pos, start)).toBeCloseTo(POISE_RULES.blastPush, 1);
    expect(b.unit(3)!.pos.x).toBeGreaterThan(start.x);
  });

  it('附近待命的敵人會躲開；堅守的人不會', () => {
    for (const hold of [false, true]) {
      const b = fight([
        custom(1, 10, 15, 'player', 'sapper', sturdy),
        dummy(2, 11.6, 15),
        // 失衡門檻調高：炸藥會把輕裝手炸倒、往外推（SPEC §7.6）；這裡只測躲不躲
        custom(3, 12.6, 15, 'enemy', 'skirmisher', { maxHp: 1000, poise: 99, melee: { ...UNIT_DEFS.skirmisher.melee, reach: -10 } }, Math.PI),
      ]);
      if (hold) b.enqueue({ type: 'hold', team: 'enemy', unitIds: [3] });
      const events: SimEvent[] = [];
      while (of(events, 'chargePlaced').length === 0 && b.tick < 200) events.push(...run(b, 1));
      const start = b.unit(3)!.pos;
      while (b.charges.length > 0) events.push(...run(b, 1));
      if (hold) expect(dist(b.unit(3)!.pos, start)).toBeLessThan(0.05);
      else expect(dist(b.unit(3)!.pos, start)).toBeGreaterThan(1.5);
    }
  });

  it('同樣的戰鬥每拍雜湊都相同，預覽也不會影響結果', () => {
    const make = (): Battle =>
      fight([
        unit(1, 10, 15, 'sapper'), unit(2, 9, 18, 'grenadier'), unit(3, 10, 12, 'giant'),
        unit(4, 20, 15, 'sapper', 'enemy', Math.PI), unit(5, 22, 18, 'grenadier', 'enemy', Math.PI), unit(6, 20, 12, 'giant', 'enemy', Math.PI),
      ]);
    const a = make();
    const b = make();
    for (const x of [a, b]) x.enqueue({ ...move([1, 2, 3], 18, 15), type: 'attackMove' } as Command);
    run(a, 600, () => {
      b.previewShot(2, 5);
      b.step();
      expect(b.hash()).toBe(a.hash());
    });
  });
});

describe('巨人', () => {
  const sure = { ...UNIT_DEFS.giant.melee, accuracy: 5 };

  it('橫掃會打中前方最多三名敵人，不會打中隊友或背後的敵人', () => {
    const b = fight([
      custom(1, 20, 15, 'player', 'giant', { melee: sure }),
      dummy(2, 21.5, 15), dummy(3, 21.3, 15.9), dummy(4, 21.3, 14.1), dummy(5, 22.1, 15.65),
      dummy(6, 18.6, 15), dummy(7, 20.9, 16.6, 'player'),
    ]);
    b.enqueue(attack(1, 2));
    const events: SimEvent[] = [];
    while (of(events, 'damage').length === 0 && b.tick < 200) events.push(...run(b, 1));
    // 命中率最高 95%，所以揮空也算已經判定
    const judged = [...of(events, 'damage'), ...of(events, 'miss')].filter((e) => e.sourceId === 1);
    expect(judged.map((e) => e.targetId).sort()).toEqual([2, 3, 4]);
    expect(b.tick).toBeGreaterThanOrEqual(Math.round(UNIT_DEFS.giant.melee.windup * 30));
  });

  it('被長柄手打中時傷害較高，其他兵種維持原本的傷害', () => {
    const hit = (kind: UnitKind): number => {
      const melee = { ...UNIT_DEFS[kind].melee, accuracy: 5, damage: [20, 20] as const, reach: 1 };
      // 巨人面向攻擊者，排除背後的加成
      const target = { ...dummy(2, 11.5, 15, 'enemy', 'giant'), facing: Math.PI };
      const b = fight([custom(1, 10, 15, 'player', kind, { melee }), target]);
      return of(run(b, 60), 'damage')[0]!.amount;
    };
    // 倍率來自「反大型」打「大型」的相剋規則（SPEC §7.8）
    expect(hit('polearm')).toBe(Math.round(20 * COUNTER_RULES.find((r) => r.attack === 'antiLarge' && r.target === 'large')!.value));
    expect(hit('guard')).toBe(20);
  });

  it('大小單位混編時站位不重疊，也能通過 3 m 窄口並就位', () => {
    const kinds: UnitKind[] = ['giant', 'giant', ...new Array<UnitKind>(8).fill('guard'), 'archer', 'archer'];
    const obstacles = [wall(28, 0, 2, 13.5), wall(28, 16.5, 2, 13.5)];
    const terrain = ground(60, 30);
    const grid = new NavGrid(terrain, obstacles, UNIT_DEFS.giant.radius);
    for (const formation of ['line', 'loose', 'column'] as const) {
      const slots = placeSlots(grid, kinds, formationOffsets(formation, kinds.length, null), { x: 45, y: 15 }, 0, []);
      expect(slots.length).toBe(kinds.length);
      slots.forEach((s, i) => {
        for (const o of slots.slice(i + 1)) {
          expect(dist(s.pos, o.pos)).toBeGreaterThan(UNIT_DEFS[s.kind].radius + UNIT_DEFS[o.kind].radius);
        }
      });
    }
    const spawns = kinds.map((kind, i) => unit(i + 1, 8 + (i % 3) * 1.5, 10 + Math.floor(i / 3) * 1.5, kind));
    const b = new Battle({ seed: 1, terrain, obstacles, spawns });
    b.enqueue(move(spawns.map((s) => s.id), 45, 15));
    const events = runUntilIdle(b, 120);
    expect(of(events, 'unitHalted')).toEqual([]);
    for (const u of b.units) expect(u.pos.x).toBeGreaterThan(35);
  });

  it('其他單位靠近或推擠巨人時，也不會重疊', () => {
    const b = new Battle({
      seed: 1,
      terrain: ground(40, 30),
      obstacles: [],
      spawns: [unit(1, 20, 15, 'giant'), unit(2, 17, 15, 'skirmisher'), unit(3, 17, 16, 'skirmisher'), unit(4, 22, 16, 'giant', 'enemy')],
    });
    b.enqueue(move([2, 3], 25, 15));
    runUntilIdle(b, 30);
    for (const id of [2, 3]) expect(b.unit(id)!.pos.x).toBeGreaterThan(23);
  });
});

describe('技術測試場', () => {
  it('每個場景都能載入，開場時沒有人重疊；不同種子也一樣', () => {
    const size = { practice: [24, 12], units: [19, 19], stress: [50, 50], battle: [50, 50] } as const;
    for (const id of ['practice', 'units', 'stress', 'battle'] as const) {
      for (const seed of [1, 2, 3]) {
        const { battle } = createScenario(id, seed);
        checkBodies(battle);
        expect((['player', 'enemy'] as const).map((t) => battle.units.filter((u) => u.team === t).length)).toEqual(size[id]);
      }
    }
  });

  it('全部兵種的場景中，雙方都有七個兵種', () => {
    const { battle } = createScenario('units', 1);
    for (const team of ['player', 'enemy'] as const) {
      // 技術測試場只放玩家的七種士兵，怪物另外測試（SPEC §4.4）
      expect(new Set(battle.units.filter((u) => u.team === team).map((u) => u.def.kind))).toEqual(new Set(SOLDIER_KINDS));
    }
  });
});
