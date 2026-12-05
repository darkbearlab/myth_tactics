/** 分組、隊長和潰散（SPEC §17） */
import { describe, expect, it } from 'vitest';
import { createBandBattle, createLevelBattle } from '../src/app/levelBattle';
import { CAPTAIN_BOOST, TRIAL_BANDS } from '../src/roster/data/bands';
import { deploy, standardCampaign } from '../src/roster/roster';
import { Battle } from '../src/sim/battle';
import type { RoutTendency } from '../src/sim/data/bands';
import { COMMAND_RULES, ROUT_RULES, ROUT_TENDENCIES } from '../src/sim/data/bands';
import { BAND_TRIAL, LEVELS } from '../src/sim/data/levels';
import type { UnitDef, UnitKind } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { UnitSpawn } from '../src/sim/unit';
import { Autopilot } from '../tools/autopilot';
import { checkBodies, dist, ground, move } from './helpers';

const ENTRY = { x: 5, y: 20 };

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

function member(id: number, x: number, y: number, band: number, rout: RoutTendency, kind: UnitKind = 'guard', extra: Partial<UnitDef> = {}): UnitSpawn {
  return { id, team: 'player', pos: { x, y }, facing: 0, def: { ...UNIT_DEFS[kind], maxHp: 100000, ...extra }, band: { id: band, captain: false, rout } };
}

/** 輕裝手隊長：沒有盾，也不會把敵人推開，測試時比較容易陣亡 */
function captain(id: number, x: number, y: number, band: number, extra: Partial<UnitDef> = {}): UnitSpawn {
  return { id, team: 'player', pos: { x, y }, facing: 0, def: { ...UNIT_DEFS.skirmisher, maxHp: 100000, ...extra }, band: { id: band, captain: true, rout: 'join' } };
}

/** 必中、傷害很高、不會移動的敵人 */
function killer(id: number, x: number, y: number): UnitSpawn {
  const melee = { ...UNIT_DEFS.skirmisher.melee, accuracy: 9, damage: [500, 500] as const };
  return { id, team: 'enemy', pos: { x, y }, facing: Math.PI, def: { ...UNIT_DEFS.skirmisher, maxHp: 100000, speed: 0.0001, melee } };
}

function battle(spawns: UnitSpawn[]): Battle {
  return new Battle({ seed: 1, terrain: ground(80, 40), obstacles: [], spawns, combat: true, entry: ENTRY });
}

function run(b: Battle, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    checkBodies(b);
  }
  return out;
}

/**
 * 第 1 組的隊長站在敵人旁邊，很快會陣亡；三名隊員各有不同的潰散傾向。
 * 第 2 組的隊長在西北方，投靠的人看得到他。
 */
function ambush(): Battle {
  return battle([
    captain(1, 20, 20, 1, { maxHp: 1 }),
    member(2, 17, 23, 1, 'scatter'),
    member(3, 17, 17, 1, 'home'),
    member(4, 16, 20, 1, 'join'),
    captain(5, 8, 27, 2),
    killer(9, 20.8, 20),
  ]);
}

describe('分組試驗的資料', () => {
  it('三組：第 1 組多一名大劍士，第 3 組是長柄手隊長帶民兵；三種潰散傾向都有人', () => {
    // 第 3 組在 2026-12-06 加入（設計師要求分組可以更多、加入民兵）
    expect(TRIAL_BANDS.length).toBe(3);
    expect(TRIAL_BANDS[2]!.members.every((m) => m.kind === 'militia')).toBe(true);
    // 大劍士在 2026-12-05 加進第 1 組（SPEC §17.1）
    expect(TRIAL_BANDS.map((b) => b.members.length)).toEqual([5, 4, 3]);
    expect(TRIAL_BANDS[0]!.members.at(-1)!.kind).toBe('greatsword');
    expect(new Set(TRIAL_BANDS.flatMap((b) => b.members.map((m) => m.rout)))).toEqual(new Set(ROUT_TENDENCIES));
  });

  it('試驗關可以載入：隊長比同兵種強，敵人約 25 名而且比較脆，全部站在能站的位置', () => {
    const { battle: b, soldiers } = createBandBattle(BAND_TRIAL, TRIAL_BANDS, 1);
    checkBodies(b);
    const mine = b.units.filter((u) => u.team === 'player');
    expect(mine.length).toBe(15);
    expect(soldiers.size).toBe(15);
    expect(b.bands.map((x) => x.id)).toEqual([1, 2, 3]);
    for (const band of b.bands) {
      const c = b.unit(band.captainId)!;
      expect(c.captain).toBe(true);
      expect(c.def.maxHp).toBe(Math.round(UNIT_DEFS[c.def.kind].maxHp * CAPTAIN_BOOST.hp));
      expect(c.def.poise).toBe(UNIT_DEFS[c.def.kind].poise! + CAPTAIN_BOOST.poise);
      expect(c.def.melee.damage[1]).toBe(Math.round(UNIT_DEFS[c.def.kind].melee.damage[1] * CAPTAIN_BOOST.damage));
      expect(c.def.defense).toBeCloseTo(UNIT_DEFS[c.def.kind].defense + CAPTAIN_BOOST.defense, 9);
    }
    expect(b.bands.map((band) => mine.filter((u) => u.band === band.id).length)).toEqual([6, 5, 4]);
    const foes = b.units.filter((u) => u.team === 'enemy');
    expect(foes.length).toBeGreaterThanOrEqual(22);
    expect(foes.length).toBeLessThanOrEqual(28);
    for (const f of foes) expect(f.def.maxHp).toBe(Math.round(UNIT_DEFS[f.def.kind].maxHp * BAND_TRIAL.enemyHp!));
  });

  it('一般關卡沒有分組，敵人生命不變', () => {
    const { battle: b } = createLevelBattle(LEVELS[0]!, deploy(standardCampaign(0)), 1);
    expect(b.bands).toEqual([]);
    expect(b.units.every((u) => u.band === null && !u.captain)).toBe(true);
    for (const f of b.units.filter((u) => u.team === 'enemy')) expect(f.def.maxHp).toBe(UNIT_DEFS[f.def.kind].maxHp);
  });

  it('試驗關的自動對戰能分出勝負，全程符合碰撞規則，而且結果固定', () => {
    const trace = (): string[] => {
      const { battle: b } = createBandBattle(BAND_TRIAL, TRIAL_BANDS, 3);
      const pilot = new Autopilot('careful');
      const out: string[] = [];
      while (!b.outcome && b.tick < 30 * 900) {
        for (const c of pilot.commands(b)) b.enqueue(c);
        b.step();
        if (b.tick % 10 === 0) checkBodies(b);
        if (b.tick % 300 === 0) out.push(b.hash());
      }
      expect(b.outcome).not.toBeNull();
      return out;
    };
    expect(trace()).toEqual(trace());
  }, 60000);
});

describe('隊長陣亡和潰散', () => {
  it('隊長陣亡時，同組的人潰散：脫離分組、不聽指令', () => {
    const b = ambush();
    const events = run(b, 120);
    const routed = of(events, 'routed');
    expect(routed).toEqual([{ type: 'routed', bandId: 1, captainId: 1, unitIds: [2, 3, 4] }]);
    for (const id of [2, 3]) expect(b.unit(id)).toMatchObject({ routed: true, band: null });
    b.enqueue(move([2, 3], 40, 30));
    expect(of(b.step(), 'commandRejected')).toMatchObject([{ reason: 'noUnits' }]);
    // 第 2 組的隊長還在，所以還沒輸
    expect(b.outcome).toBeNull();
  });

  it('潰散的人不主動攻擊，也不還手', () => {
    const b = ambush();
    const events = run(b, 600);
    const after = events.slice(events.findIndex((e) => e.type === 'routed'));
    const hits = [...of(after, 'damage'), ...of(after, 'miss'), ...of(after, 'blocked')].filter((e) => [2, 3].includes(e.sourceId));
    expect(hits).toEqual([]);
  });

  it('亂逃的人背離敵人，回入口的人跑回進入點', () => {
    const b = ambush();
    run(b, 600);
    const scatter = b.unit(2)!;
    expect(dist(scatter.pos, { x: 20.8, y: 20 })).toBeGreaterThan(12);
    const home = b.unit(3)!;
    expect(dist(home.pos, ENTRY)).toBeLessThanOrEqual(ROUT_RULES.homeArrive + 1.5);
  });

  it('投靠的人跑到看得到的隊長身邊，加入那一組後可以重新下令', () => {
    const b = ambush();
    const events = run(b, 600);
    expect(of(events, 'joinedBand')).toEqual([{ type: 'joinedBand', unitId: 4, bandId: 2 }]);
    expect(b.unit(4)).toMatchObject({ routed: false, band: 2 });
    b.enqueue(move([4], 30, 30));
    expect(of(b.step(), 'commandRejected')).toEqual([]);
  });

  it('民兵沒有任何標籤；名冊寫投靠也一定亂逃（設計師在 2026-12-06 要求）', () => {
    expect(UNIT_DEFS.militia.tags ?? []).toEqual([]);
    expect(UNIT_DEFS.militia.melee.tags ?? []).toEqual([]);
    const b = battle([
      captain(1, 20, 20, 1, { maxHp: 1 }),
      member(4, 16, 20, 1, 'join', 'militia', { maxHp: 100000 }),
      captain(5, 8, 27, 2),
      killer(9, 20.8, 20),
    ]);
    expect(b.unit(4)!.rout).toBe('scatter');
    const events = run(b, 600);
    expect(of(events, 'joinedBand')).toEqual([]);
    expect(b.unit(4)!.routed).toBe(true);
  });

  it('看不到其他隊長時，投靠的人先亂逃', () => {
    const b = battle([captain(1, 20, 20, 1, { maxHp: 1 }), member(2, 17, 20, 1, 'join'), captain(5, 70, 35, 2), killer(9, 20.8, 20)]);
    const events = run(b, 300);
    expect(of(events, 'joinedBand')).toEqual([]);
    expect(b.unit(2)!.routed).toBe(true);
    expect(dist(b.unit(2)!.pos, { x: 20.8, y: 20 })).toBeGreaterThan(8);
  });

  it('所有隊長都陣亡時立即失敗，不管還剩多少隊員', () => {
    const b = battle([captain(1, 20, 20, 1, { maxHp: 1 }), member(2, 16, 22, 1, 'home'), member(3, 16, 18, 1, 'home'), killer(9, 20.8, 20)]);
    const events = run(b, 300);
    expect(b.outcome).toBe('defeat');
    expect(of(events, 'battleEnded')).toEqual([{ type: 'battleEnded', outcome: 'defeat' }]);
    expect(b.units.filter((u) => u.team === 'player').length).toBe(2);
  });
});

describe('換組', () => {
  const two = (): Battle =>
    battle([captain(1, 20, 20, 1), member(2, 20, 22, 1, 'home'), captain(3, 30, 20, 2), member(4, 30, 22, 2, 'home'), killer(9, 70, 35)]);

  it('可以把隊員換到另一組；隊長不能換', () => {
    const b = two();
    b.enqueue({ type: 'assignBand', team: 'player', unitIds: [2], bandId: 2 });
    expect(of(b.step(), 'commandRejected')).toEqual([]);
    expect(b.unit(2)!.band).toBe(2);
    b.enqueue({ type: 'assignBand', team: 'player', unitIds: [1], bandId: 2 });
    expect(of(b.step(), 'commandRejected')).toMatchObject([{ reason: 'badBand' }]);
    expect(b.unit(1)!.band).toBe(1);
  });

  it('不存在的分組、隊長已陣亡的分組都不能加人', () => {
    const b = battle([captain(1, 20, 20, 1, { maxHp: 1 }), member(2, 16, 23, 1, 'home'), captain(3, 8, 27, 2), member(4, 9, 30, 2, 'home'), killer(9, 20.8, 20)]);
    run(b, 120);
    expect(b.unit(1)).toBeUndefined();
    b.enqueue({ type: 'assignBand', team: 'player', unitIds: [4], bandId: 1 });
    b.enqueue({ type: 'assignBand', team: 'player', unitIds: [4], bandId: 7 });
    expect(of(b.step(), 'commandRejected')).toMatchObject([{ reason: 'badBand' }, { reason: 'badBand' }]);
    expect(b.unit(4)!.band).toBe(2);
  });
});

describe('指揮範圍', () => {
  /** 必中、傷害很低、每次打中都累積 1 點失衡的敵人 */
  const jabber = (id: number, x: number, y: number): UnitSpawn => {
    const melee = { ...UNIT_DEFS.skirmisher.melee, accuracy: 9, damage: [1, 1] as const, stagger: 1 };
    return { id, team: 'enemy', pos: { x, y }, facing: Math.PI, def: { ...UNIT_DEFS.skirmisher, maxHp: 100000, speed: 0.0001, melee } };
  };
  /** 準備時間很長的隊員；失衡門檻是 1 */
  const slow = (id: number, x: number, y: number): UnitSpawn =>
    member(id, x, y, 1, 'home', 'skirmisher', { speed: 0.0001, poise: 1, melee: { ...UNIT_DEFS.skirmisher.melee, accuracy: 9, damage: [1, 1], windup: 3 } });

  it('隊員離隊長在範圍內才算在指揮範圍；隊長本人不算', () => {
    const r = COMMAND_RULES.radius;
    const b = battle([captain(1, 10, 20, 1), member(2, 10 + r - 0.5, 20, 1, 'home'), member(3, 10 + r + 0.5, 25, 1, 'home'), killer(9, 75, 35)]);
    b.step();
    expect([b.unit(1)!.inCommand, b.unit(2)!.inCommand, b.unit(3)!.inCommand]).toEqual([false, true, false]);
  });

  it('在指揮範圍內，失衡門檻提高，同樣的攻擊打不斷；範圍外會被打斷', () => {
    const landed = (near: boolean): number => {
      const b = battle([captain(1, near ? 18 : 40, 20, 1), slow(2, 20, 20), jabber(9, 20.8, 20)]);
      const events = run(b, 450);
      return of(events, 'damage').filter((d) => d.sourceId === 2).length;
    };
    // 每次打中累積 1 點：範圍外門檻是 1，每下都打斷；範圍內門檻是 2，而且恢復較快，偶爾能出手
    expect(landed(false)).toBe(0);
    expect(landed(true)).toBeGreaterThan(0);
  });
});
