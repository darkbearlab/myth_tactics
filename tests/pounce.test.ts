/** 撲倒者（SPEC §4.4） */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import type { UnitDef } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { Surface } from '../src/sim/terrain/mapData';
import type { UnitSpawn } from '../src/sim/unit';
import { checkBodies, ground, move, unit } from './helpers';

const POUNCE = UNIT_DEFS.pouncer.pounce!;

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** 不會出手的人；speed 可以指定，預設幾乎不動 */
function dummy(id: number, x: number, y: number, team: 'player' | 'enemy', extra: Partial<UnitDef> = {}): UnitSpawn {
  const def = UNIT_DEFS.guard;
  return { ...unit(id, x, y, 'guard', team, Math.PI), def: { ...def, maxHp: 100000, speed: 0.0001, shield: undefined, melee: { ...def.melee, reach: -10 }, ...extra } };
}

function pouncer(id: number, x: number, y: number, extra: Partial<UnitDef> = {}): UnitSpawn {
  return { ...unit(id, x, y, 'pouncer', 'enemy', 0), def: { ...UNIT_DEFS.pouncer, maxHp: 100000, ...extra } };
}

function battle(spawns: UnitSpawn[], surfaces: Surface[] = []): Battle {
  return new Battle({ seed: 1, terrain: ground(60, 40), obstacles: [], surfaces, spawns, combat: true });
}

function run(b: Battle, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    checkBodies(b);
  }
  return out;
}

describe('撲倒者', () => {
  it('範圍內蓄力後衝過去，把目標撲倒，兩人一起往前滑', () => {
    const b = battle([pouncer(1, 10, 20), dummy(2, 18, 20, 'player')]);
    const events = run(b, 60);
    expect(of(events, 'pounceStarted')).toMatchObject([{ unitId: 1, targetId: 2 }]);
    expect(of(events, 'pinned')).toMatchObject([{ unitId: 1, targetId: 2 }]);
    const target = b.unit(2)!;
    expect(target.pinnedBy).toBe(1);
    // 被拖離原本的位置
    expect(target.pos.x).toBeGreaterThan(18 + POUNCE.drag - 0.3);
    expect(b.unit(1)!.pounce?.phase).toBe('pin');
  });

  it('被壓住的人不能移動，撲倒者會持續攻擊他；盾牌擋不住', () => {
    const shielded = { ...UNIT_DEFS.guard.shield!, melee: 1, projectile: 1, busy: { melee: 1, projectile: 1 } };
    const b = battle([pouncer(1, 10, 20), dummy(2, 18, 20, 'player', { shield: shielded })]);
    run(b, 60);
    const at = { ...b.unit(2)!.pos };
    b.enqueue(move([2], 40, 30));
    const events = run(b, 150);
    expect(of(events, 'commandRejected')).toMatchObject([{ reason: 'noUnits' }]);
    expect(b.unit(2)!.pos).toEqual(at);
    expect(of(events, 'damage').filter((d) => d.sourceId === 1 && d.targetId === 2).length).toBeGreaterThan(1);
    expect(of(events, 'blocked').filter((d) => d.targetId === 2)).toEqual([]);
  });

  it('撲倒者受到任何傷害就放開目標、往後退，冷卻後才能再撲', () => {
    // 隊友在旁邊，等撲倒後才走過來打撲倒者
    const helper = { ...unit(3, 18, 26, 'skirmisher', 'player', -Math.PI / 2), def: { ...UNIT_DEFS.skirmisher, maxHp: 100000 } };
    const b = battle([pouncer(1, 10, 20), dummy(2, 18, 20, 'player'), helper]);
    const before = run(b, 60);
    expect(of(before, 'pinned').length).toBe(1);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [3], targetId: 1 });
    const events: SimEvent[] = [];
    for (let i = 0; i < 200 && of(events, 'released').length === 0; i++) {
      events.push(...b.step());
      checkBodies(b);
    }
    const released = of(events, 'released');
    expect(released).toMatchObject([{ unitId: 1, targetId: 2 }]);
    // 放開前，撲倒者剛受到傷害
    const firstRelease = events.indexOf(released[0]!);
    expect(events.slice(0, firstRelease).some((e) => e.type === 'damage' && e.targetId === 1)).toBe(true);
    expect(b.unit(2)!.pinnedBy).toBeNull();
    expect(b.unit(1)!.pounce?.phase).toBe('cooldown');
    expect(b.unit(1)!.pounce!.ticks).toBeGreaterThan(30 * (POUNCE.cooldown - 1));
  });

  it('衝鋒方向在蓄力結束時就固定；目標及時閃開就撲空', () => {
    // 目標在蓄力時往側面跑開
    const runner = { ...dummy(2, 18, 20, 'player'), def: { ...UNIT_DEFS.runner, maxHp: 100000, melee: { ...UNIT_DEFS.runner.melee, reach: -10 } } };
    const b = battle([pouncer(1, 10, 20), runner]);
    b.enqueue(move([2], 18, 32));
    const events = run(b, 90);
    expect(of(events, 'pounceStarted').length).toBeGreaterThan(0);
    expect(of(events, 'pinned')).toEqual([]);
    expect(b.unit(1)!.pounce?.phase).toBe('cooldown');
  });

  it('站在沼澤或河流裡不能撲；太近或太遠也不會撲', () => {
    const river: Surface = { kind: 'river', path: [[10, 0], [10, 40]], width: 6 };
    const wet = battle([pouncer(1, 10, 20), dummy(2, 18, 20, 'player')], [river]);
    expect(of(run(wet, 60), 'pounceStarted')).toEqual([]);
    const far = battle([pouncer(1, 10, 20, { speed: 0.0001 }), dummy(2, 10 + POUNCE.range + 2, 20, 'player')]);
    expect(of(run(far, 30), 'pounceStarted')).toEqual([]);
  });

  it('種子和指令相同時，結果完全相同', () => {
    const trace = (): string[] => {
      const b = battle([pouncer(1, 10, 20), dummy(2, 18, 20, 'player'), { ...unit(3, 18, 26, 'skirmisher', 'player', -Math.PI / 2), def: { ...UNIT_DEFS.skirmisher, maxHp: 100000 } }]);
      const out: string[] = [];
      for (let i = 0; i < 300; i++) {
        b.step();
        out.push(b.hash());
      }
      return out;
    };
    expect(trace()).toEqual(trace());
  });
});
