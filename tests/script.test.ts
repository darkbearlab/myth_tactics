/** 關卡腳本：次要任務、互動、門、生成和觸發器（SPEC §22） */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import type { ObjectDef, ScriptSetup, SpawnSetup, TriggerDef } from '../src/sim/data/script';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { UnitSpawn } from '../src/sim/unit';
import { createBandBattle, recruitResults } from '../src/app/levelBattle';
import { TOWN_SAMPLE_BANDS } from '../src/roster/data/bands';
import { everyone, settle } from '../src/roster/warband';
import { SCRIPT_SAMPLE } from '../src/sim/data/levels';
import { afterFirstStage, allWell, checkBodies, ground, move, wall } from './helpers';

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** 西邊是我方，中間 x = 30 是一道牆，牆上 y 18～22 有一扇門 */
const WALLS = [wall(29.5, 0, 1, 18), wall(29.5, 22, 1, 18)];
const DOOR: ObjectDef = { id: 'gate', kind: 'door', pos: { x: 30, y: 20 }, w: 1, h: 4, height: 3, seconds: 1, door: { hp: 60 } };
const LEVER: ObjectDef = { id: 'lever', kind: 'lever', pos: { x: 12, y: 30 }, w: 0.5, h: 0.5, height: 1, seconds: 2, once: true };
/** 撤離目標放在很遠的地方，戰鬥不會自己結束 */
const FAR = [{ type: 'escape' as const, zone: { center: { x: 2, y: 38 }, radius: 1 }, minimum: 1, clear: 1 }];

function soldier(id: number, x: number, y: number, extra: Partial<UnitSpawn> = {}): UnitSpawn {
  return { id, team: 'player', pos: { x, y }, facing: 0, def: { ...UNIT_DEFS.guard, maxHp: 100000 }, band: { id: 1, captain: false, rout: 'join' }, ...extra };
}

/** 第 1 組：首席騎士（編號 1）帶一名盾衛（2）和一名弓手（3） */
function party(): UnitSpawn[] {
  return [
    { ...soldier(1, 10, 20), def: { ...UNIT_DEFS.skirmisher, maxHp: 100000 }, band: { id: 1, captain: true, rout: 'join' }, label: 'champion' },
    soldier(2, 10, 17),
    { ...soldier(3, 10, 23), def: { ...UNIT_DEFS.archer, maxHp: 100000 } },
  ];
}

function battle(spawns: UnitSpawn[], script: ScriptSetup, enemies: UnitSpawn[] = []): Battle {
  return new Battle({ seed: 3, terrain: ground(60, 40), obstacles: WALLS, spawns: [...spawns, ...enemies], combat: true, objectives: FAR, entry: { x: 10, y: 20 }, script });
}

function run(b: Battle, ticks: number, each?: (e: readonly SimEvent[]) => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    const e = b.step();
    each?.(e);
    out.push(...e);
    checkBodies(b);
  }
  return out;
}

const interact = (unitIds: number[], object: string) => ({ type: 'interact' as const, team: 'player' as const, unitIds, object });

describe('門', () => {
  it('關著的門擋路：兩側在不同的區域，打開後連在一起', () => {
    const b = battle(party(), { objects: [DOOR] });
    const side = (x: number) => b.nav.stateAt(Math.floor(20 / 0.5) * b.nav.cols + Math.floor(x / 0.5));
    expect(side(30)).not.toBe(0);
    b.enqueue(interact([1, 2, 3], 'gate'));
    const events = run(b, 200);
    const changed = of(events, 'doorChanged');
    expect(changed).toEqual([{ type: 'doorChanged', object: 'gate', change: 'opened', state: 'open', locked: false, byId: 1 }]);
    expect(side(30)).toBe(0);
    // 開了之後走得過去
    b.enqueue(move([2], 40, 20));
    run(b, 400);
    expect(b.unit(2)!.pos.x).toBeGreaterThan(35);
  });

  it('上鎖的門打不開；腳本解鎖後才行', () => {
    const locked: ObjectDef = { ...DOOR, door: { hp: 60, locked: true } };
    const triggers: TriggerDef[] = [{ id: 'unlock', when: { on: 'interact', object: 'lever' }, do: [{ do: 'door', object: 'gate', set: 'unlock' }] }];
    const b = battle(party(), { objects: [locked, LEVER], triggers });
    b.enqueue(interact([1], 'gate'));
    const first = run(b, 2);
    expect(of(first, 'commandRejected').map((e) => e.reason)).toEqual(['locked']);
    b.enqueue(interact([2], 'lever'));
    const pulled = run(b, 400);
    expect(of(pulled, 'interacted')).toEqual([{ type: 'interacted', unitId: 2, object: 'lever' }]);
    expect(b.objects.find((o) => o.def.id === 'gate')!.door!.locked).toBe(false);
    // 拉桿只能用一次
    b.enqueue(interact([2], 'lever'));
    expect(of(run(b, 2), 'commandRejected').map((e) => e.reason)).toEqual(['badObject']);
  });

  it('門口有人時關不上', () => {
    const open: ObjectDef = { ...DOOR, door: { hp: 60, open: true } };
    const b = battle([...party(), soldier(4, 30, 20)], { objects: [open] });
    b.enqueue(interact([4], 'gate'));
    const events = run(b, 120);
    expect(of(events, 'commandRejected').map((e) => e.reason)).toContain('doorBlocked');
    expect(b.objects[0]!.door!.state).toBe('open');
  });

  it('互動途中受傷會中斷', () => {
    const slow: ObjectDef = { ...LEVER, seconds: 20 };
    const enemy: UnitSpawn = { id: 9, team: 'enemy', pos: { x: 14, y: 30 }, facing: Math.PI, def: { ...UNIT_DEFS.grunt, maxHp: 100000 } };
    const b = battle(party(), { objects: [slow] }, [enemy]);
    b.enqueue(interact([2], 'lever'));
    const events = run(b, 700);
    expect(of(events, 'interactStarted').length).toBeGreaterThan(0);
    expect(of(events, 'interactStopped').length).toBeGreaterThan(0);
    expect(of(events, 'interacted')).toEqual([]);
  });

  it('敵人追的人在門後時會把門打破', () => {
    const spawns: SpawnSetup[] = [{ id: 'raiders', team: 'enemy', kinds: { grunt: 3 }, at: { x: 45, y: 20 }, facing: Math.PI, unitIds: [10, 11, 12] }];
    const raiders: UnitSpawn[] = [10, 11, 12].map((id) => ({ id, team: 'enemy', pos: { x: 45, y: 20 }, facing: Math.PI, def: UNIT_DEFS.grunt, pending: true }));
    const triggers: TriggerDef[] = [{ id: 'raid', when: { on: 'start' }, do: [{ do: 'spawn', group: 'raiders' }] }];
    const b = battle(party(), { objects: [DOOR], spawns, triggers }, raiders);
    const events = run(b, 30 * 60);
    expect(of(events, 'spawned').map((e) => e.unitIds)).toEqual([[10, 11, 12]]);
    expect(of(events, 'doorHit').length).toBeGreaterThan(0);
    expect(of(events, 'doorChanged').map((e) => e.state)).toContain('broken');
    expect(b.objects[0]!.door!.state).toBe('broken');
  });
});

describe('觸發器和次要任務', () => {
  it('不同的人進入同一個區域，觸發不同的事', () => {
    const area = { center: { x: 20, y: 20 }, radius: 3 };
    const triggers: TriggerDef[] = [
      { id: 'knight', when: { on: 'enter', area, who: { labels: ['champion'] } }, do: [{ do: 'say', line: 'knight' }] },
      { id: 'archer', when: { on: 'enter', area, who: { kinds: ['archer'] } }, do: [{ do: 'say', line: 'archer' }] },
    ];
    const b = battle(party(), { triggers });
    b.enqueue(move([3], 20, 20));
    const first = run(b, 300);
    expect(of(first, 'scriptSay').map((e) => e.line)).toEqual(['archer']);
    b.enqueue(move([3], 10, 30));
    b.enqueue(move([1], 20, 20));
    const second = run(b, 300);
    expect(of(second, 'scriptSay').map((e) => e.line)).toEqual(['knight']);
  });

  it('可以重複的區域觸發：每有新的人進去就觸發一次', () => {
    const area = { center: { x: 20, y: 20 }, radius: 4 };
    const triggers: TriggerDef[] = [{ id: 'each', repeat: true, when: { on: 'enter', area }, do: [{ do: 'say', line: 'hello' }] }];
    const b = battle(party(), { triggers });
    b.enqueue(move([2], 20, 18.5));
    run(b, 300);
    b.enqueue(move([3], 20, 21.5));
    const events = run(b, 300);
    expect(of(events, 'scriptSay').length).toBe(1);
  });

  it('次要任務：揭露、完成時觸發腳本；完成後不會再失敗', () => {
    const triggers: TriggerDef[] = [
      { id: 'reveal', when: { on: 'time', seconds: 1 }, do: [{ do: 'quest', quest: 'cellar', set: 'reveal' }] },
      { id: 'reward', when: { on: 'quest', quest: 'cellar', state: 'done' }, do: [{ do: 'say', line: 'thanks' }, { do: 'quest', quest: 'cellar', set: 'fail' }] },
    ];
    const b = battle(party(), { objects: [LEVER], quests: [{ id: 'cellar', hidden: true, gold: 40, when: { on: 'interact', object: 'lever' } }], triggers });
    expect(b.quests[0]!.state).toBe('hidden');
    const before = run(b, 31);
    expect(of(before, 'questChanged')).toEqual([{ type: 'questChanged', quest: 'cellar', state: 'active' }]);
    b.enqueue(interact([2], 'lever'));
    const after = run(b, 400);
    expect(of(after, 'questChanged').map((e) => e.state)).toEqual(['done']);
    expect(of(after, 'scriptSay').map((e) => e.line)).toEqual(['thanks']);
    expect(b.quests[0]!.state).toBe('done');
  });

  it('義勇軍：拉桿後在指定地點出現，加入首席騎士那一組', () => {
    const volunteers: UnitSpawn[] = [20, 21, 22].map((id) => ({ id, team: 'player', pos: { x: 20, y: 30 }, facing: 0, def: UNIT_DEFS.militia, pending: true }));
    const spawns: SpawnSetup[] = [{ id: 'militia', team: 'player', kinds: { militia: 3 }, at: { x: 20, y: 30 }, facing: 0, unitIds: [20, 21, 22] }];
    const triggers: TriggerDef[] = [
      { id: 'rescue', when: { on: 'interact', object: 'lever' }, do: [{ do: 'spawn', group: 'militia' }, { do: 'joinBand', group: 'militia', band: { captain: 'champion' } }] },
    ];
    const b = battle(party(), { objects: [LEVER], spawns, triggers }, volunteers);
    expect(b.unit(20)).toBeUndefined();
    b.enqueue(interact([2], 'lever'));
    const events = run(b, 400);
    expect(of(events, 'spawned').map((e) => e.group)).toEqual(['militia']);
    expect(of(events, 'joinedBand').map((e) => e.unitId)).toEqual([20, 21, 22]);
    for (const id of [20, 21, 22]) expect(b.unit(id)!.band).toBe(1);
    // 加入後可以下令
    b.enqueue(move([20, 21, 22], 15, 10));
    run(b, 400);
    expect(b.unit(20)!.pos.y).toBeLessThan(15);
  });

  it('英雄加入：叫出來的騎士自己帶一組，分組清單多一組', () => {
    const knight: UnitSpawn = { id: 30, team: 'player', pos: { x: 20, y: 10 }, facing: 0, def: UNIT_DEFS.guard, pending: true, band: { id: 2, captain: true, rout: 'join' }, label: 'sun' };
    const spawns: SpawnSetup[] = [{ id: 'sun', team: 'player', hero: 'sun', at: { x: 20, y: 10 }, facing: 0, unitIds: [30] }];
    const triggers: TriggerDef[] = [{ id: 'arrive', when: { on: 'time', seconds: 2 }, do: [{ do: 'spawn', group: 'sun' }] }];
    const b = battle(party(), { spawns, triggers }, [knight]);
    expect(b.bands.map((x) => x.id)).toEqual([1]);
    run(b, 61);
    expect(b.bands.map((x) => x.id)).toEqual([1, 2]);
    expect(b.unit(30)!.captain).toBe(true);
    // 新的一組可以收人
    b.enqueue({ type: 'assignBand', team: 'player', unitIds: [2], bandId: 2 });
    run(b, 2);
    expect(b.unit(2)!.band).toBe(2);
  });

  it('同樣的種子和指令，結果完全相同', () => {
    const make = () => {
      const spawns: SpawnSetup[] = [{ id: 'raiders', team: 'enemy', kinds: { grunt: 2 }, at: { x: 45, y: 20 }, facing: Math.PI, unitIds: [10, 11] }];
      const raiders: UnitSpawn[] = [10, 11].map((id) => ({ id, team: 'enemy', pos: { x: 45, y: 20 }, facing: Math.PI, def: UNIT_DEFS.grunt, pending: true }));
      const triggers: TriggerDef[] = [{ id: 'raid', when: { on: 'time', seconds: 3 }, do: [{ do: 'spawn', group: 'raiders' }] }];
      const b = battle(party(), { objects: [DOOR, LEVER], spawns, triggers }, raiders);
      b.enqueue(interact([2], 'lever'));
      run(b, 900);
      return b.hash();
    };
    expect(make()).toBe(make());
  });
});

describe('腳本樣品和戰役', () => {
  it('建立樣品關卡：腳本生成的人先不進場，英雄的組號接在後面', () => {
    const { battle, recruits } = createBandBattle(SCRIPT_SAMPLE, TOWN_SAMPLE_BANDS, 7);
    const pending = battle.everyone.filter((u) => u.status === 'pending');
    // 3 名村民、日盛的騎士、5 名來襲的怪物
    expect(pending.length).toBe(9);
    expect(pending.every((u) => u.label !== null)).toBe(true);
    expect([...recruits.values()].map((s) => s.hero ?? s.kind).sort()).toEqual(['militia', 'militia', 'militia', 'sun']);
    const sun = pending.find((u) => u.label === 'sun')!;
    expect(sun.band).toBe(2);
    expect(sun.captain).toBe(true);
    expect(battle.bands.map((b) => b.id)).toEqual([1]);
    // 開場時大門上鎖，院子走不進去
    const gate = battle.objects.find((o) => o.def.id === 'farmGate')!;
    expect(gate.door).toMatchObject({ state: 'closed', locked: true });
    expect(battle.quests.map((q) => q.state)).toEqual(['hidden', 'active']);
  });

  it('樣品關卡：轉絞盤打開大門，走進院子揭露次要任務', () => {
    const { battle } = createBandBattle(SCRIPT_SAMPLE, TOWN_SAMPLE_BANDS, 7);
    const mine = battle.units.filter((u) => u.team === 'player').map((u) => u.id);
    const events: SimEvent[] = [];
    battle.enqueue({ type: 'interact', team: 'player', unitIds: mine, object: 'winch' });
    events.push(...run(battle, 30 * 30));
    expect(battle.objects.find((o) => o.def.id === 'farmGate')!.door).toMatchObject({ state: 'open', locked: false });
    expect(of(events, 'scriptSay').map((e) => e.line)).toEqual(['sample.intro', 'sample.winch']);
    battle.enqueue(move(mine, 40, 40));
    events.push(...run(battle, 30 * 30));
    expect(battle.quests[0]!.state).toBe('active');
  });

  it('結算：腳本加入的人出場後也算傷亡，還沒出場的不算', () => {
    const { recruits } = createBandBattle(SCRIPT_SAMPLE, TOWN_SAMPLE_BANDS, 7);
    const ids = [...recruits.keys()];
    // 三名民兵出場、一名陣亡；英雄還沒出場
    const militia = ids.filter((id) => recruits.get(id)!.kind === 'militia');
    const hero = ids.find((id) => recruits.get(id)!.hero)!;
    const view = {
      everyone: [
        { id: militia[0]!, status: 'dead' as const },
        { id: militia[1]!, status: 'active' as const },
        { id: militia[2]!, status: 'active' as const },
        { id: hero, status: 'pending' as const },
      ],
    };
    const results = recruitResults(view, recruits);
    expect(results.map((r) => [r.soldier.id, r.survived])).toEqual([
      [militia[0], false],
      [militia[1], true],
      [militia[2], true],
    ]);
  });

  it('戰役結算：次要任務的金錢加進錢包，加入的人進預備隊，同一位英雄不重複', () => {
    const w = afterFirstStage();
    const before = everyone(w).length;
    const next = settle(w, allWell(w), { gold: 60, joined: [{ kind: 'militia' }, { kind: 'militia' }, { kind: 'guard', hero: 'sun' }, { kind: 'guard', hero: 'sun' }] });
    const plain = settle(w, allWell(w));
    expect(next.purse.gold - plain.purse.gold).toBe(60);
    expect(everyone(next).length - everyone(plain).length).toBe(2 + (everyone(w).some((s) => s.hero === 'sun') ? 0 : 1));
    expect(everyone(next).filter((s) => s.hero === 'sun').length).toBe(1);
    expect(before).toBeGreaterThan(0);
  });
});
