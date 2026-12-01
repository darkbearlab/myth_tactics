import { describe, expect, it } from 'vitest';
import { createLevelBattle, soldierResults } from '../src/app/levelBattle';
import { GROWTH } from '../src/roster/data/growth';
import type { Campaign, Soldier, SoldierResult } from '../src/roster/roster';
import { acceptVictory, deploy, hasMerit, newCampaign, parseCampaign, soldierDef } from '../src/roster/roster';
import { LEVELS } from '../src/sim/data/levels';
import { UNIT_DEFS } from '../src/sim/data/units';

const strength = { guard: 2, polearm: 1, skirmisher: 0, archer: 1 };
const all = (soldiers: readonly Soldier[], merit = true, survived = true): SoldierResult[] => soldiers.map((s) => ({ id: s.id, survived, merit }));

describe('名冊', () => {
  it('第一關全部是新兵；安排出場不會改變進度', () => {
    const c = newCampaign();
    const copy = structuredClone(c);
    const d = deploy(c, strength);
    expect(d.deployed.map((s) => s.kind)).toEqual(['guard', 'guard', 'polearm', 'archer']);
    expect(new Set(d.deployed.map((s) => s.id)).size).toBe(4);
    expect(d.deployed.every((s) => s.level === 0)).toBe(true);
    expect(c).toEqual(copy);
    // 失敗、重打或離開時都會重新安排，名單相同
    expect(deploy(c, strength)).toEqual(d);
  });

  it('接受勝利後移除陣亡者，生還者留下，空缺由新兵補齊；陣亡者的編號不會再出現', () => {
    const c = newCampaign();
    const d = deploy(c, strength);
    const dead = d.deployed[0]!;
    const next = acceptVictory(c, d, all(d.deployed).map((r) => (r.id === dead.id ? { ...r, survived: false } : r)));
    expect(next.levelIndex).toBe(1);
    expect(next.soldiers.map((s) => s.id)).not.toContain(dead.id);
    expect(next.soldiers.length).toBe(3);
    const again = deploy(next, strength);
    expect(again.deployed.length).toBe(4);
    expect(again.deployed.map((s) => s.id)).not.toContain(dead.id);
    expect(again.deployed.filter((s) => s.level === 0).length).toBe(1);
  });

  it('同一份結果只會套用一次', () => {
    const c = newCampaign();
    const d = deploy(c, strength);
    const once = acceptVictory(c, d, all(d.deployed));
    expect(acceptVictory(once, d, all(d.deployed))).toBe(once);
  });

  it('有效參戰才會升級，最多三級；沒有有效參戰只增加參戰次數', () => {
    let c: Campaign = newCampaign();
    for (let i = 0; i < 5; i++) {
      const d = deploy(c, strength);
      c = acceptVictory(c, d, all(d.deployed, i !== 1));
    }
    expect(c.soldiers.every((s) => s.level === GROWTH.maxLevel && s.battles === 5 && s.merits === 4)).toBe(true);
    const r = { damageDealt: 0, damageTaken: 50, friendlyDamage: 30, blocks: 0, meleeHitsTaken: 0 };
    expect(hasMerit(r)).toBe(false);
    for (const key of ['damageDealt', 'blocks', 'meleeHitsTaken'] as const) expect(hasMerit({ ...r, [key]: 1 })).toBe(true);
  });

  it('編制變小時，等級高的老兵優先上場，其他人留在名冊', () => {
    const c: Campaign = {
      ...newCampaign(),
      nextId: 9,
      soldiers: [
        { id: 1, kind: 'guard', battles: 1, merits: 1, level: 1 },
        { id: 2, kind: 'guard', battles: 3, merits: 3, level: 3 },
        { id: 5, kind: 'guard', battles: 2, merits: 2, level: 2 },
      ],
    };
    const d = deploy(c, strength);
    expect(d.deployed.filter((s) => s.kind === 'guard').map((s) => s.id)).toEqual([2, 5]);
    const next = acceptVictory(c, d, all(d.deployed, true, false));
    expect(next.soldiers.map((s) => s.id)).toEqual([1]);
  });

  it('成長只影響散布或恢復時間；新兵和原本的資料相同', () => {
    const at = (kind: Soldier['kind'], level: number) => soldierDef({ id: 1, kind, battles: level, merits: level, level });
    expect(at('guard', 0)).toBe(UNIT_DEFS.guard);
    for (const kind of ['guard', 'polearm', 'skirmisher'] as const) {
      const def = at(kind, 3);
      expect(def.melee.recovery).toBeLessThan(UNIT_DEFS[kind].melee.recovery);
      expect({ ...def, melee: { ...def.melee, recovery: UNIT_DEFS[kind].melee.recovery } }).toEqual(UNIT_DEFS[kind]);
    }
    const archer = at('archer', 3);
    expect(archer.ranged!.spread).toBeLessThan(UNIT_DEFS.archer.ranged!.spread);
    expect({ ...archer, ranged: { ...archer.ranged!, spread: UNIT_DEFS.archer.ranged!.spread } }).toEqual(UNIT_DEFS.archer);
  });
});

describe('存檔', () => {
  const sample = (): Campaign => {
    const c = newCampaign();
    const d = deploy(c, strength);
    return acceptVictory(c, d, all(d.deployed));
  };

  it('存檔後再讀取，內容不變', () => {
    const c = sample();
    expect(parseCampaign(JSON.parse(JSON.stringify(c)), LEVELS.length)).toEqual(c);
  });

  it('內容有任何錯誤就整份拒絕', () => {
    const c = sample();
    const s = c.soldiers[0]!;
    const bad: unknown[] = [
      null,
      'x',
      { ...c, version: 99 },
      { ...c, levelIndex: LEVELS.length + 1 },
      { ...c, levelIndex: -1 },
      { ...c, nextId: 1.5 },
      { ...c, soldiers: {} },
      { ...c, soldiers: [s, s] },
      { ...c, soldiers: [{ ...s, kind: 'dragon' }] },
      { ...c, soldiers: [{ ...s, level: 9 }] },
      { ...c, soldiers: [{ ...s, id: 9999 }] },
      { ...c, soldiers: [{ ...s, merits: 5, battles: 1 }] },
    ];
    for (const raw of bad) expect(parseCampaign(raw, LEVELS.length)).toBeNull();
  });
});

describe('戰鬥與名冊', () => {
  it('戰鬥不會改變名冊；結果會對應到正確的士兵', () => {
    const c = newCampaign();
    const level = LEVELS[0]!;
    const d = deploy(c, level.strength);
    const before = structuredClone(d);
    const { battle, soldiers } = createLevelBattle(level, d, 1, { type: 'attack', delay: 1 });
    while (!battle.outcome && battle.tick < 30 * 300) battle.step();
    expect(d).toEqual(before);
    const results = soldierResults(battle, soldiers);
    expect(results.map((r) => r.id).sort((a, b) => a - b)).toEqual(d.deployed.map((s) => s.id).sort((a, b) => a - b));
    expect(results.filter((r) => r.survived).length).toBe(battle.units.filter((u) => u.team === 'player').length);
    expect(results.every((r) => r.survived || !r.merit)).toBe(true);
    for (const [unitId, soldier] of soldiers) expect(battle.everyone.find((u) => u.id === unitId)!.def.kind).toBe(soldier.kind);
  });
});
