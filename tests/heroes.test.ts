/** 英雄和同行者（SPEC §19）：單挑、挑戰、包紮、同行者不收隊員也不會潰散、搶救 */
import { describe, expect, it } from 'vitest';
import { createSetupBattle } from '../src/app/levelBattle';
import { setups } from '../src/app/warbandFlow';
import { HEROES } from '../src/roster/data/heroes';
import type { WarResult } from '../src/roster/warband';
import { assign, everyone, makeCaptain, rescued, settle } from '../src/roster/warband';
import { Battle } from '../src/sim/battle';
import { BAND_TRIAL } from '../src/sim/data/levels';
import { MELEE_RULES } from '../src/sim/data/combat';
import { SKILL_DEFS } from '../src/sim/data/skills';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import { damageMult } from '../src/sim/skills';
import type { UnitSpawn } from '../src/sim/unit';
import { afterFirstStage, ground } from './helpers';

function battle(spawns: UnitSpawn[]): Battle {
  return new Battle({ seed: 7, terrain: ground(60, 40), obstacles: [], spawns, combat: true, entry: { x: 5, y: 20 } });
}
function run(b: Battle, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) out.push(...b.step());
  return out;
}
const champion = (id: number, x: number, y = 20): UnitSpawn => ({
  id, team: 'player', pos: { x, y }, facing: 0, def: HEROES.champion.def, band: { id: 1, captain: true, rout: 'join' }, skill: 'challenge',
});
// 失衡門檻調高：首席騎士每下的失衡值等於雜兵門檻，會一直踉蹌（SPEC §7.6）；這裡只測單挑本身
const foe = (id: number, x: number, y = 20, hp = 1e6): UnitSpawn => ({
  id, team: 'enemy', pos: { x, y }, facing: Math.PI, def: { ...UNIT_DEFS.grunt, maxHp: hp, poise: 99 },
});
const unitOf = (b: Battle, id: number) => b.everyone.find((u) => u.id === id)!;

describe('英雄（SPEC §19）', () => {
  it('單挑：一對一時一定命中、受到的傷害減半；被兩人圍住就失效', () => {
    const one = battle([champion(1, 20), foe(2, 21.2)]);
    run(one, 30 * 8);
    const events1 = run(one, 30 * 8);
    expect(events1.filter((e) => e.type === 'miss' && e.sourceId === 1)).toHaveLength(0);
    const hits = events1.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === 1);
    const max = UNIT_DEFS.grunt.melee.damage[1];
    expect(hits.length).toBeGreaterThan(0);
    // 正面一對一：最多只吃到一半的傷害（爆擊再乘上爆擊倍數）
    for (const h of hits) expect(h.amount).toBeLessThanOrEqual(Math.round(max * 0.5 * (h.crit ? MELEE_RULES.crit.damage : 1)));
    // 再加一名敵人貼上來，單挑就失效
    const two = battle([champion(1, 20), foe(2, 21.2), foe(3, 20, 21.2)]);
    const events2 = run(two, 30 * 16);
    expect(events2.some((e) => e.type === 'damage' && e.targetId === 1 && e.amount > Math.round(max * 0.5))).toBe(true);
  });

  it('挑戰：效果只對指定的敵人加倍傷害；太遠或指定自己人會被拒絕', () => {
    const b = battle([champion(1, 20), foe(2, 25), foe(3, 50)]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1], targetId: 3 });
    expect(run(b, 1).some((e) => e.type === 'commandRejected' && e.reason === 'skillTarget')).toBe(true);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    expect(run(b, 1).some((e) => e.type === 'commandRejected' && e.reason === 'skillTarget')).toBe(true);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1], targetId: 2 });
    expect(run(b, 1).some((e) => e.type === 'skillUsed' && e.unitId === 1)).toBe(true);
    const u = unitOf(b, 1);
    expect(damageMult(u, 2)).toBe(SKILL_DEFS.challenge.mods.damage);
    expect(damageMult(u, 3)).toBe(1);
  });

  it('包紮：走到受傷的我方身邊慢慢治療，藥草會減少；另外下令就停', () => {
    const hurt: UnitSpawn = { id: 2, team: 'player', pos: { x: 30, y: 20 }, facing: 0, def: UNIT_DEFS.guard };
    const healer: UnitSpawn = { id: 1, team: 'player', pos: { x: 20, y: 20 }, facing: 0, def: UNIT_DEFS.herbalist, band: { id: 1, captain: true, rout: 'join', solo: true }, skill: 'bandage' };
    const b = battle([healer, hurt, foe(3, 58, 38)]);
    const patient = unitOf(b, 2);
    // 測試直接改生命；戰鬥中只能經由傷害入口改變
    (patient as { hp: number }).hp = 40;
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1], targetId: 2 });
    const ev = run(b, 30 * 10);
    expect(patient.hp).toBeGreaterThan(40);
    // 每一點都發出回血事件（畫面累積起來冒數字）
    const healed = ev.reduce((k, e) => k + (e.type === 'healed' && e.unitId === 2 && e.by === 'bandage' ? e.amount : 0), 0);
    expect(healed).toBe(patient.hp - 40);
    const pool = unitOf(b, 1).healPool!;
    expect(pool).toBe(SKILL_DEFS.bandage.heal!.pool - (patient.hp - 40));
    b.enqueue({ type: 'stop', team: 'player', unitIds: [1] });
    run(b, 1);
    const hp = patient.hp;
    run(b, 30 * 3);
    expect(patient.hp).toBe(hp);
  });

  it('同行者自己一組：不能把人分進去，死了也不算「隊長全滅」', () => {
    const w = afterFirstStage();
    const { battle: b, soldiers } = createSetupBattle(BAND_TRIAL, setups(w), 3);
    const healerUnit = b.everyone.find((u) => soldiers.get(u.id)?.hero === 'herbalist')!;
    expect(healerUnit.solo).toBe(true);
    const member = b.everyone.find((u) => u.team === 'player' && !u.captain)!;
    b.enqueue({ type: 'assignBand', team: 'player', unitIds: [member.id], bandId: healerUnit.band! });
    expect(b.step().some((e) => e.type === 'commandRejected' && e.reason === 'badBand')).toBe(true);
    expect(b.bands.find((x) => x.id === healerUnit.band)!.solo).toBe(true);
  });

  it('英雄不能當隊員；草藥婦活著時，勝利後救回一名陣亡的一般士兵', () => {
    // 草藥婦打完第一場才加入；再讓林中騎士帶第二組，才有別組可以分
    const first = afterFirstStage();
    const w = makeCaptain(first, first.reserve.find((s) => s.hero === 'youth')!.id);
    const hero = w.bands[0]!.captain;
    expect(hero.hero).toBe('champion');
    expect(assign(w, hero.id, 1)).toBe(w);
    const dead = w.bands[0]!.members[0]!.id;
    const results: WarResult[] = everyone(w).map((s) => ({ id: s.id, survived: s.id !== dead, merit: false, missing: false, band: 0 }));
    expect(rescued(w, results)).toEqual([dead]);
    const next = settle(w, results);
    expect(next.reserve.map((s) => s.id)).toContain(dead);
    // 草藥婦也陣亡時救不回來
    const noHealer = results.map((r) => (r.id === w.companions[0]!.id ? { ...r, survived: false } : r));
    expect(rescued(w, noHealer)).toEqual([]);
  });
});
