import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import { SKIRMISH_RULES } from '../src/sim/data/combat';
import type { UnitDef } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { UnitSpawn } from '../src/sim/unit';
import { checkBodies, dist, ground, unit } from './helpers';

function fight(spawns: UnitSpawn[]): Battle {
  return new Battle({ seed: 1, terrain: ground(80, 40), obstacles: [], spawns, squads: [], combat: true });
}

function run(b: Battle, ticks: number, each?: () => void): void {
  for (let i = 0; i < ticks && !b.outcome; i++) {
    b.step();
    checkBodies(b);
    each?.();
  }
}

function custom(id: number, x: number, y: number, team: 'player' | 'enemy', def: Partial<UnitDef>, kind: UnitDef['kind'] = 'guard'): UnitSpawn {
  return { ...unit(id, x, y, kind, team, 0), def: { ...UNIT_DEFS[kind], ...def } };
}

/** 打不死、不會出手的敵人 */
const dummyDef = { maxHp: 100000, defense: 0, melee: { ...UNIT_DEFS.guard.melee, reach: -10 }, shield: undefined } as Partial<UnitDef>;

describe('姿態（SPEC §5.4）', () => {
  /** 敵人先靠近再往遠處跑，回傳我方離原位最遠多遠、最後離原位多遠 */
  const chase = (stance: 'aggressive' | 'default' | 'hold'): { far: number; end: number } => {
    const b = fight([unit(1, 10, 10), custom(2, 13, 10, 'enemy', { ...dummyDef, speed: 2 })]);
    b.enqueue({ type: 'setStance', team: 'player', unitIds: [1], stance });
    run(b, 60);
    b.enqueue({ type: 'move', team: 'enemy', unitIds: [2], point: { x: 26, y: 10 }, facing: null, formation: 'line', width: null });
    let far = 0;
    run(b, 600, () => {
      far = Math.max(far, dist(b.unit(1)!.pos, { x: 10, y: 10 }));
    });
    return { far, end: dist(b.unit(1)!.pos, { x: 10, y: 10 }) };
  };

  it('主動會一直追，追完停在原地；預設只離開一小段再回來；堅守不離開站位', () => {
    const aggressive = chase('aggressive');
    const normal = chase('default');
    const hold = chase('hold');
    expect(aggressive.far).toBeGreaterThan(10);
    expect(aggressive.end).toBeGreaterThan(10);
    expect(normal.far).toBeGreaterThan(0.5);
    expect(normal.far).toBeLessThan(4);
    expect(normal.end).toBeLessThan(0.5);
    expect(hold.far).toBe(0);
  });

  it('移動和停止都不會改變姿態；改成堅守會停在原地', () => {
    const b = fight([unit(1, 10, 10), unit(2, 10, 12), custom(9, 75, 35, 'enemy', dummyDef)]);
    b.enqueue({ type: 'setStance', team: 'player', unitIds: [1, 2], stance: 'aggressive' });
    b.enqueue({ type: 'move', team: 'player', unitIds: [1, 2], point: { x: 30, y: 10 }, facing: null, formation: 'line', width: null });
    run(b, 30);
    expect(b.unit(1)!.stance).toBe('aggressive');
    b.enqueue({ type: 'stop', team: 'player', unitIds: [1] });
    b.enqueue({ type: 'setStance', team: 'player', unitIds: [2], stance: 'hold' });
    run(b, 1);
    expect(b.unit(1)!.stance).toBe('aggressive');
    expect(b.unit(2)!.stance).toBe('hold');
    expect(b.unit(2)!.target).toBeNull();
    expect(b.groups.length).toBe(0);
  });
});

describe('游擊（SPEC §5.4）', () => {
  /** 敵方近戰兵衝向弓手；回傳弓手最後離原位多遠，以及有沒有射過箭 */
  const charge = (on: boolean, stance: 'default' | 'hold' = 'default'): { moved: number; kited: boolean } => {
    const b = fight([unit(1, 20, 20, 'archer'), custom(2, 34, 20, 'enemy', { ...dummyDef, speed: 1.2 })]);
    b.enqueue({ type: 'setSkirmish', team: 'player', unitIds: [1], on });
    b.enqueue({ type: 'setStance', team: 'player', unitIds: [1], stance });
    b.enqueue({ type: 'attack', team: 'enemy', unitIds: [2], targetId: 1 });
    let kited = false;
    run(b, 600, () => {
      kited ||= b.unit(1)!.kiting;
    });
    return { moved: dist(b.unit(1)!.pos, { x: 20, y: 20 }), kited };
  };

  it('打開時，近戰敵人靠近就往後退，關掉或堅守時不退', () => {
    const on = charge(true);
    expect(on.kited).toBe(true);
    expect(on.moved).toBeGreaterThan(SKIRMISH_RULES.retreat * 0.8);
    expect(charge(false).kited).toBe(false);
    expect(charge(true, 'hold').kited).toBe(false);
  });

  it('只有會射擊的人能打開游擊', () => {
    const b = fight([unit(1, 10, 10), unit(2, 10, 12, 'archer'), custom(9, 75, 35, 'enemy', dummyDef)]);
    b.enqueue({ type: 'setSkirmish', team: 'player', unitIds: [1, 2], on: true });
    run(b, 1);
    expect(b.unit(1)!.skirmish).toBe(false);
    expect(b.unit(2)!.skirmish).toBe(true);
  });
});
