/** 隊長的主動技能（SPEC §17.5）：用指令發動、持續一段時間、有冷卻，效果經由共用的接口改變戰鬥數值 */
import { describe, expect, it } from 'vitest';
import { createBandBattle } from '../src/app/levelBattle';
import { CAPTAIN_BOOST, TRIAL_BANDS } from '../src/roster/data/bands';
import { Battle } from '../src/sim/battle';
import { TICK_RATE } from '../src/sim/constants';
import { BAND_TRIAL } from '../src/sim/data/levels';
import { SKILL_DEFS } from '../src/sim/data/skills';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import { attackSpeed, damageMult, defenseBonus } from '../src/sim/skills';
import type { UnitSpawn } from '../src/sim/unit';
import { ground } from './helpers';

const FURY = SKILL_DEFS.fury;

function captain(id: number, x: number): UnitSpawn {
  return {
    id, team: 'player', pos: { x, y: 20 }, facing: 0, def: { ...UNIT_DEFS.skirmisher, maxHp: 100000 },
    band: { id: 1, captain: true, rout: 'join' }, skill: 'fury',
  };
}
/** 打不死、不會動也不還手的靶子 */
function dummy(id: number, x: number): UnitSpawn {
  const melee = { ...UNIT_DEFS.grunt.melee, accuracy: 0 };
  return { id, team: 'enemy', pos: { x, y: 20 }, facing: Math.PI, def: { ...UNIT_DEFS.grunt, maxHp: 1e9, speed: 0.0001, defense: 0, melee } };
}
function battle(spawns: UnitSpawn[]): Battle {
  return new Battle({ seed: 1, terrain: ground(60, 40), obstacles: [], spawns, combat: true, entry: { x: 5, y: 20 } });
}
const use = (b: Battle, ids: number[]): void => b.enqueue({ type: 'useSkill', team: 'player', unitIds: ids });
function run(b: Battle, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) out.push(...b.step());
  return out;
}

describe('隊長技能', () => {
  it('發動後效果持續設定的時間，冷卻中再按會被拒絕，冷卻結束後可以再用', () => {
    // 遠處放一個靶子，戰鬥才不會因為沒有敵人而立刻結束
    const b = battle([captain(1, 10), { ...captain(2, 14), band: { id: 1, captain: false, rout: 'join' }, skill: undefined } as UnitSpawn, dummy(3, 55)]);
    use(b, [1]);
    const first = run(b, 1);
    expect(first.some((e) => e.type === 'skillUsed' && e.unitId === 1)).toBe(true);
    expect(b.everyone.find((u) => u.id === 1)!.effects).toHaveLength(1);
    use(b, [1]);
    expect(run(b, 1).some((e) => e.type === 'commandRejected' && e.reason === 'skillCooling')).toBe(true);
    use(b, [2]);
    expect(run(b, 1).some((e) => e.type === 'commandRejected' && e.reason === 'noSkill')).toBe(true);
    const ended = run(b, Math.round(FURY.duration * TICK_RATE));
    expect(ended.some((e) => e.type === 'skillEnded' && e.unitId === 1)).toBe(true);
    expect(b.everyone.find((u) => u.id === 1)!.effects).toHaveLength(0);
    run(b, Math.round((FURY.cooldown - FURY.duration) * TICK_RATE));
    use(b, [1]);
    expect(run(b, 1).some((e) => e.type === 'skillUsed')).toBe(true);
  });

  it('效果經由共用接口改變傷害、防禦和攻擊速度；沒有效果時都不變', () => {
    expect([damageMult({ effects: [] }), defenseBonus({ effects: [] }), attackSpeed({ effects: [] })]).toEqual([1, 0, 1]);
    const on = { effects: [{ source: 'fury' as const, mods: FURY.mods, until: 99 }] };
    expect(damageMult(on)).toBe(FURY.mods.damage);
    expect(defenseBonus(on)).toBe(FURY.mods.defense);
    expect(attackSpeed(on)).toBe(FURY.mods.attackSpeed);
  });

  it('奮戰時，同樣時間內對靶子造成更多傷害；狀態雜湊也不同', () => {
    const dealt = (fury: boolean): { damage: number; hash: string } => {
      const b = battle([captain(1, 20), dummy(2, 20.9)]);
      if (fury) use(b, [1]);
      run(b, Math.round(FURY.duration * TICK_RATE));
      return { damage: b.everyone.find((u) => u.id === 1)!.record.damageDealt, hash: b.hash() };
    };
    const plain = dealt(false);
    const boosted = dealt(true);
    expect(plain.damage).toBeGreaterThan(0);
    expect(boosted.damage).toBeGreaterThan(plain.damage * 1.4);
    expect(boosted.hash).not.toBe(plain.hash);
  });

  it('分組試驗的隊長都裝了奮戰，生命是一般人的 3 倍', () => {
    expect(CAPTAIN_BOOST.hp).toBe(3);
    const { battle: b } = createBandBattle(BAND_TRIAL, TRIAL_BANDS, 1);
    const captains = b.everyone.filter((u) => u.captain);
    expect(captains.length).toBe(TRIAL_BANDS.length);
    for (const c of captains) {
      expect(c.skill).toBe('fury');
      expect(c.def.maxHp).toBe(Math.round(UNIT_DEFS[c.def.kind].maxHp * 3));
    }
    expect(b.everyone.filter((u) => !u.captain).every((u) => u.skill === null)).toBe(true);
  });
});
