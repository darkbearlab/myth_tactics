import { describe, expect, it } from 'vitest';
import { countKinds, createLevelBattle, soldierResults } from '../src/app/levelBattle';
import { RECRUITS, STARTING_FORCE } from '../src/roster/data/force';
import { GROWTH } from '../src/roster/data/growth';
import type { Campaign, Soldier, SoldierResult } from '../src/roster/roster';
import { acceptVictory, deploy, hasMerit, isOutdated, newCampaign, parseCampaign, soldierDef, standardCampaign } from '../src/roster/roster';
import { LEVELS } from '../src/sim/data/levels';
import { UNIT_DEFS } from '../src/sim/data/units';
import { Autopilot } from '../tools/autopilot';

const size = (kinds: object): number => Object.values(kinds).reduce((a: number, b: number) => a + b, 0);
const all = (soldiers: readonly Soldier[], merit = true, survived = true): SoldierResult[] => soldiers.map((s) => ({ id: s.id, survived, merit }));

describe('名冊', () => {
  it('開始時有固定兵力，全部是新兵而且全部出戰；安排出場不會改變進度', () => {
    const c = newCampaign();
    const copy = structuredClone(c);
    const d = deploy(c);
    expect(d.deployed.map((s) => s.kind)).toEqual(countKinds(STARTING_FORCE));
    expect(new Set(d.deployed.map((s) => s.id)).size).toBe(size(STARTING_FORCE));
    expect(d.deployed.every((s) => s.level === 0)).toBe(true);
    expect(c).toEqual(copy);
    // 失敗、重打或離開時都會重新安排，名單相同
    expect(deploy(c)).toEqual(d);
  });

  it('不管陣亡多少，補充人數都相同；陣亡者和他們的編號不會再出現', () => {
    for (const losses of [0, 1, 12]) {
      const c = newCampaign();
      const d = deploy(c);
      const dead = new Set(d.deployed.slice(0, losses).map((s) => s.id));
      const next = acceptVictory(c, d, all(d.deployed).map((r) => ({ ...r, survived: !dead.has(r.id) })));
      expect(next.levelIndex).toBe(1);
      expect(next.soldiers.length).toBe(size(STARTING_FORCE) - losses + size(RECRUITS[1]!));
      expect(next.soldiers.some((s) => dead.has(s.id))).toBe(false);
      expect(next.soldiers.filter((s) => s.level === 0).length).toBe(size(RECRUITS[1]!));
      expect(new Set(next.soldiers.map((s) => s.id)).size).toBe(next.soldiers.length);
      expect(deploy(next).deployed).toEqual(next.soldiers);
    }
  });

  it('打完最後一關不再補充；標準兵力等於一路沒有陣亡的人數', () => {
    let c: Campaign = newCampaign();
    LEVELS.forEach((_, i) => {
      const standard = standardCampaign(i);
      expect(standard.levelIndex).toBe(i);
      expect(standard.soldiers.map((s) => s.kind)).toEqual(c.soldiers.map((s) => s.kind));
      expect(standard.soldiers.every((s) => s.level === 0)).toBe(true);
      const d = deploy(c);
      c = acceptVictory(c, d, all(d.deployed));
    });
    expect(c.levelIndex).toBe(LEVELS.length);
    expect(c.soldiers.length).toBe(standardCampaign(LEVELS.length - 1).soldiers.length);
  });

  it('同一份結果只會套用一次', () => {
    const c = newCampaign();
    const d = deploy(c);
    const once = acceptVictory(c, d, all(d.deployed));
    expect(acceptVictory(once, d, all(d.deployed))).toBe(once);
  });

  it('有效參戰才會升級，最多三級；沒有有效參戰只增加參戰次數', () => {
    let c: Campaign = newCampaign();
    for (let i = 0; i < 5; i++) {
      const d = deploy(c);
      c = acceptVictory(c, d, all(d.deployed, i !== 1));
    }
    const first = c.soldiers.filter((s) => s.id <= size(STARTING_FORCE));
    expect(first.length).toBe(size(STARTING_FORCE));
    expect(first.every((s) => s.level === GROWTH.maxLevel && s.battles === 5 && s.merits === 4)).toBe(true);
    const r = { damageDealt: 0, damageTaken: 50, friendlyDamage: 30, blocks: 0, meleeHitsTaken: 0 };
    expect(hasMerit(r)).toBe(false);
    for (const key of ['damageDealt', 'blocks', 'meleeHitsTaken'] as const) expect(hasMerit({ ...r, [key]: 1 })).toBe(true);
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
    const d = deploy(c);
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

  it('可以分辨舊版規則的存檔和壞掉的存檔', () => {
    expect(isOutdated({ version: 1, levelIndex: 2, soldiers: [], nextId: 1 })).toBe(true);
    for (const raw of [null, 'x', {}, { version: 99 }, { version: -1 }, sample()]) expect(isOutdated(raw)).toBe(false);
  });
});

describe('戰鬥與名冊', () => {
  it('戰鬥不會改變名冊；結果會對應到正確的士兵', () => {
    const c = newCampaign();
    const level = LEVELS[0]!;
    const d = deploy(c);
    const before = structuredClone(d);
    const { battle, soldiers } = createLevelBattle(level, d, 1);
    const pilot = new Autopilot('rush');
    while (!battle.outcome && battle.tick < 30 * 600) {
      for (const cmd of pilot.commands(battle)) battle.enqueue(cmd);
      battle.step();
    }
    expect(battle.outcome).not.toBeNull();
    expect(d).toEqual(before);
    const results = soldierResults(battle, soldiers);
    expect(results.map((r) => r.id).sort((a, b) => a - b)).toEqual(d.deployed.map((s) => s.id).sort((a, b) => a - b));
    expect(results.filter((r) => r.survived).length).toBe(battle.units.filter((u) => u.team === 'player').length);
    expect(results.every((r) => r.survived || !r.merit)).toBe(true);
    for (const [unitId, soldier] of soldiers) expect(battle.everyone.find((u) => u.id === unitId)!.def.kind).toBe(soldier.kind);
  });
});
