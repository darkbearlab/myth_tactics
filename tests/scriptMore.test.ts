/** 關卡腳本的第二批鉤子：障眼法的樹林、使用次數和恢復、定時觸發、對話、腳本目標（SPEC §22.10～22.12） */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import type { ObjectDef, ScriptSetup, TalkDef, TriggerDef } from '../src/sim/data/script';
import type { ObjectiveDef } from '../src/sim/data/objectives';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { UnitSpawn } from '../src/sim/unit';
import { checkBodies, ground, move, wall } from './helpers';

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** 中間 x = 30 是一道牆，y 18～22 的缺口被障眼法的樹林擋住 */
const WALLS = [wall(29.5, 0, 1, 18), wall(29.5, 22, 1, 18)];
const VEIL: ObjectDef = { id: 'veil', kind: 'thicket', pos: { x: 30, y: 20 }, w: 2, h: 4, height: 6, seconds: 0 };
const stone = (id: string, x: number, y: number): ObjectDef => ({ id, kind: 'stone', pos: { x, y }, w: 0.8, h: 0.8, height: 1.4, seconds: 1, once: true });
const FAR: ObjectiveDef[] = [{ type: 'escape', zone: { center: { x: 2, y: 38 }, radius: 1 }, minimum: 1, clear: 1 }];

function soldier(id: number, x: number, y: number, extra: Partial<UnitSpawn> = {}): UnitSpawn {
  return { id, team: 'player', pos: { x, y }, facing: 0, def: UNIT_DEFS.guard, band: { id: 1, captain: false, rout: 'join' }, ...extra };
}

function party(): UnitSpawn[] {
  return [
    { ...soldier(1, 10, 20), def: UNIT_DEFS.skirmisher, band: { id: 1, captain: true, rout: 'join' }, label: 'champion' },
    soldier(2, 10, 17),
    { ...soldier(3, 10, 23), def: UNIT_DEFS.archer },
  ];
}

function battle(spawns: UnitSpawn[], script: ScriptSetup, objectives: ObjectiveDef[] = FAR): Battle {
  return new Battle({ seed: 5, terrain: ground(60, 40), obstacles: WALLS, spawns, combat: true, objectives, entry: { x: 10, y: 20 }, script });
}

function run(b: Battle, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    checkBodies(b);
  }
  return out;
}

const interact = (unitIds: number[], object: string) => ({ type: 'interact' as const, team: 'player' as const, unitIds, object });
const talk = (skip = false) => ({ type: 'talk' as const, team: 'player' as const, unitIds: [], skip });
const cell = (b: Battle, x: number, y: number) => b.nav.stateAt(Math.floor(y / 0.5) * b.nav.cols + Math.floor(x / 0.5));

describe('障眼法的樹林', () => {
  it('解除所有符石後樹林消失，路才打開；樹林本身不能互動', () => {
    const triggers: TriggerDef[] = [
      {
        id: 'dispel',
        when: { on: 'all', of: [{ on: 'fired', trigger: 'a' }, { on: 'fired', trigger: 'b' }] },
        do: [{ do: 'remove', object: 'veil' }],
      },
      { id: 'a', when: { on: 'interact', object: 'stoneA' }, do: [] },
      { id: 'b', when: { on: 'interact', object: 'stoneB' }, do: [] },
    ];
    const b = battle(party(), { objects: [VEIL, stone('stoneA', 12, 30), stone('stoneB', 12, 10)], triggers });
    expect(cell(b, 30, 20)).not.toBe(0);
    b.enqueue(interact([1], 'veil'));
    expect(of(run(b, 2), 'commandRejected').map((e) => e.reason)).toEqual(['badObject']);
    // 只解除一個：還擋著
    b.enqueue(interact([3], 'stoneA'));
    run(b, 300);
    expect(b.objects.find((o) => o.def.id === 'veil')!.removed).toBe(false);
    expect(cell(b, 30, 20)).not.toBe(0);
    b.enqueue(interact([2], 'stoneB'));
    const events = run(b, 300);
    expect(of(events, 'objectRemoved')).toEqual([{ type: 'objectRemoved', object: 'veil' }]);
    expect(cell(b, 30, 20)).toBe(0);
    b.enqueue(move([2], 40, 20));
    run(b, 400);
    expect(b.unit(2)!.pos.x).toBeGreaterThan(35);
  });
});

describe('恢復泉和使用次數', () => {
  const spring = (charges: ObjectDef['charges']): ObjectDef => ({ id: 'spring', kind: 'spring', pos: { x: 14, y: 20 }, w: 1.2, h: 1.2, height: 0.6, seconds: 1, charges });
  const heal: TriggerDef = { id: 'heal', repeat: true, when: { on: 'interact', object: 'spring' }, do: [{ do: 'heal', object: 'spring', radius: 8, fraction: 0.5 }] };

  it('範圍內的友軍恢復最大生命的一半，範圍外和敵人不恢復', () => {
    const hurt = (u: UnitSpawn): UnitSpawn => u;
    const far: UnitSpawn = soldier(4, 28, 35);
    const enemy: UnitSpawn = { id: 9, team: 'enemy', pos: { x: 50, y: 5 }, facing: 0, def: UNIT_DEFS.grunt };
    const b = battle([...party().map(hurt), far, enemy], { objects: [spring({ max: 1 })], triggers: [heal] });
    // 先讓大家受傷：直接改生命不在規則裡，所以用狀態檢查前後差
    const internal = b as unknown as { all: { id: number; hp: number; def: { maxHp: number } }[] };
    for (const u of internal.all) u.hp = Math.round(u.def.maxHp * 0.2);
    b.enqueue(interact([1], 'spring'));
    const events = run(b, 200);
    const healed = of(events, 'areaHealed');
    expect(healed.length).toBe(1);
    expect([...healed[0]!.unitIds].sort()).toEqual([1, 2, 3]);
    for (const id of [1, 2, 3]) expect(b.unit(id)!.hp).toBeCloseTo(b.unit(id)!.def.maxHp * 0.7, 5);
    for (const id of [1, 2, 3]) {
      const e = events.find((x) => x.type === 'healed' && x.unitId === id);
      expect(e?.type === 'healed' && e.by === 'spring' ? e.amount : 0).toBeCloseTo(b.unit(id)!.def.maxHp * 0.5, 5);
    }
    expect(b.unit(4)!.hp).toBe(Math.round(b.unit(4)!.def.maxHp * 0.2));
    // 一次性的用完就不能再用
    b.enqueue(interact([1], 'spring'));
    expect(of(run(b, 2), 'commandRejected').map((e) => e.reason)).toEqual(['badObject']);
  });

  it('會恢復次數：用完後過一段時間又能用，最多恢復到上限', () => {
    const b = battle(party(), { objects: [spring({ max: 2, regenSeconds: 10 })], triggers: [heal] });
    const charges = () => b.objects[0]!.charges!;
    b.enqueue(interact([1], 'spring'));
    run(b, 120);
    b.enqueue(interact([1], 'spring'));
    run(b, 60);
    expect(charges().left).toBe(0);
    b.enqueue(interact([1], 'spring'));
    expect(of(run(b, 2), 'commandRejected').map((e) => e.reason)).toEqual(['badObject']);
    // 第一次用掉後就開始算 10 秒
    run(b, 30 * 10);
    expect(charges().left).toBeGreaterThanOrEqual(1);
    run(b, 30 * 25);
    expect(charges().left).toBe(2);
    expect(charges().nextIn).toBeNull();
  });
});

describe('定時觸發', () => {
  it('every 配合 repeat：每 5 秒一次', () => {
    const triggers: TriggerDef[] = [{ id: 'tick', repeat: true, when: { on: 'every', seconds: 5 }, do: [{ do: 'say', line: 'tick' }] }];
    const b = battle(party(), { triggers });
    const events = run(b, 30 * 16);
    expect(of(events, 'scriptSay').length).toBe(3);
  });
});

describe('對話', () => {
  const TALK: TalkDef = {
    id: 'meet',
    lines: [
      { line: 'narrator' },
      { speaker: 'champion', line: 'hello', moves: [{ actor: 'champion', to: { x: 16, y: 20 } }] },
      { speaker: 'champion', line: 'bye' },
    ],
  };
  const start: TriggerDef = { id: 'start', when: { on: 'time', seconds: 1 }, do: [{ do: 'talk', talk: 'meet' }] };
  const after: TriggerDef = { id: 'after', when: { on: 'talked', talk: 'meet' }, do: [{ do: 'say', line: 'done' }] };
  const enemy: UnitSpawn = { id: 9, team: 'enemy', pos: { x: 22, y: 30 }, facing: Math.PI, def: UNIT_DEFS.grunt };

  it('對話中世界暫停：時間不走、敵人不動、指令無效；只有演員會走', () => {
    const b = battle([...party(), enemy], { triggers: [start, after], talks: [TALK] });
    const events = run(b, 31);
    expect(of(events, 'talkStarted').map((e) => e.talk)).toEqual(['meet']);
    expect(b.talk).toMatchObject({ id: 'meet', index: 0, speakerId: null, actorIds: [1] });
    const tick = b.tick;
    const foe = { ...b.unit(9)!.pos };
    b.enqueue(move([2], 20, 10));
    run(b, 60);
    expect(b.tick).toBe(tick);
    expect(b.unit(9)!.pos).toEqual(foe);
    expect(b.unit(2)!.pos).toEqual({ x: 10, y: 17 });
    // 下一句：首席騎士走到 (16, 20)
    b.enqueue(talk());
    const line = run(b, 1);
    expect(of(line, 'talkLine')).toEqual([{ type: 'talkLine', talk: 'meet', index: 1, line: 'hello', speakerId: 1 }]);
    run(b, 200);
    expect(b.unit(1)!.pos.x).toBeCloseTo(16, 1);
    expect(b.tick).toBe(tick);
    // 同一拍送兩次：換到最後一句，再結束
    b.enqueue(talk());
    b.enqueue(talk());
    const end = run(b, 1);
    expect(of(end, 'talkEnded')).toEqual([{ type: 'talkEnded', talk: 'meet', skipped: false }]);
    expect(b.talk).toBeNull();
    // 世界繼續走，對話結束的條件成立
    const later = run(b, 2);
    expect(b.tick).toBe(tick + 2);
    expect(of(later, 'scriptSay').map((e) => e.line)).toEqual(['done']);
  });

  it('跳過時整段結束，還在走的演員直接到終點', () => {
    const b = battle(party(), { triggers: [start], talks: [TALK] });
    run(b, 31);
    b.enqueue(talk());
    run(b, 1);
    b.enqueue(talk(true));
    const end = run(b, 1);
    expect(of(end, 'talkEnded')).toEqual([{ type: 'talkEnded', talk: 'meet', skipped: true }]);
    expect(b.unit(1)!.pos.x).toBeCloseTo(16, 0);
  });

  it('同樣的指令結果相同', () => {
    const make = () => {
      const b = battle([...party(), enemy], { triggers: [start, after], talks: [TALK] });
      run(b, 40);
      b.enqueue(talk());
      run(b, 30);
      b.enqueue(talk(true));
      run(b, 200);
      return b.hash();
    };
    expect(make()).toBe(make());
  });
});

describe('腳本目標', () => {
  it('腳本完成腳本目標後勝利', () => {
    const triggers: TriggerDef[] = [{ id: 'win', when: { on: 'enter', area: { center: { x: 20, y: 20 }, radius: 3 } }, do: [{ do: 'objective', id: 'found' }] }];
    const b = battle(party(), { triggers }, [{ type: 'script', id: 'found' }]);
    run(b, 30);
    expect(b.outcome).toBeNull();
    b.enqueue(move([1], 20, 20));
    run(b, 400);
    expect(b.outcome).toBe('victory');
  });
});

describe('林中迷路（地城樣品）', () => {
  it('開場：對話先開始，障眼法的樹林擋住湖岸，湖的化身還沒出現', async () => {
    const { createBandBattle } = await import('../src/app/levelBattle');
    const { TOWN_SAMPLE_BANDS } = await import('../src/roster/data/bands');
    const { WOOD_SAMPLE } = await import('../src/sim/data/levels');
    const { battle, recruits } = createBandBattle(WOOD_SAMPLE, TOWN_SAMPLE_BANDS, 7);
    expect([...recruits.values()].map((s) => s.hero)).toEqual(['maiden']);
    const lady = battle.everyone.find((u) => u.label === 'maiden')!;
    expect(lady.status).toBe('pending');
    expect(lady.solo).toBe(true);
    // 障眼法的樹林擋住往湖岸的小路（地圖工具另外檢查湖岸走不到）
    expect(cell(battle, 56, 101)).not.toBe(0);
    expect(cell(battle, 56, 108)).toBe(0);
    expect(battle.objectives.map((o) => o.def)).toEqual([{ type: 'script', id: 'findLady' }]);
    const events = run(battle, 30);
    expect(of(events, 'talkStarted').map((e) => e.talk)).toEqual(['lost']);
    // 對話中世界暫停
    const tick = battle.tick;
    run(battle, 90);
    expect(battle.tick).toBe(tick);
    // 一句一句看完
    let lines = 0;
    while (battle.talk && lines < 20) {
      battle.enqueue(talk());
      run(battle, 1);
      lines++;
    }
    expect(lines).toBe(6);
    run(battle, 30);
    expect(battle.tick).toBeGreaterThan(tick);
  });
});
