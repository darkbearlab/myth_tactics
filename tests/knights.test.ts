/** 暫時地面效果（SPEC §20）、湖的化身和其他騎士（SPEC §19.7～19.8） */
import { describe, expect, it } from 'vitest';
import { HEROES } from '../src/roster/data/heroes';
import type { HeroId } from '../src/roster/data/heroes';
import { Battle } from '../src/sim/battle';
import { knightMult } from '../src/sim/combat/combat';
import { spreadOf } from '../src/sim/combat/shooting';
import { SKILL_DEFS } from '../src/sim/data/skills';
import { KNIGHT_RULES } from '../src/sim/data/tags';
import { ZONE_DEFS } from '../src/sim/data/zones';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { UnitDef } from '../src/sim/data/units';
import { TICK_RATE } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import { hasTag } from '../src/sim/tags';
import { tauntedBy } from '../src/sim/skills';
import type { UnitSpawn } from '../src/sim/unit';
import { Zones } from '../src/sim/zones';
import { ground } from './helpers';

function battle(spawns: UnitSpawn[], vision = false): Battle {
  return new Battle({ seed: 7, terrain: ground(60, 40), obstacles: [], spawns, combat: true, entry: { x: 5, y: 20 }, vision });
}
function run(b: Battle, ticks: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) out.push(...b.step());
  return out;
}
const hero = (id: number, h: HeroId, x: number, y = 20, facing = 0): UnitSpawn => ({
  id,
  team: 'player',
  pos: { x, y },
  facing,
  def: HEROES[h].def,
  band: { id: 1, captain: true, rout: 'join', ...(HEROES[h].role === 'companion' ? { solo: true } : {}) },
  skill: HEROES[h].skill,
});
const member = (id: number, x: number, y = 20, def: UnitDef = UNIT_DEFS.militia): UnitSpawn => ({
  id, team: 'player', pos: { x, y }, facing: 0, def, band: { id: 1, captain: false, rout: 'scatter' },
});
const foe = (id: number, x: number, y = 20, def: UnitDef = UNIT_DEFS.grunt, hp = 1e6): UnitSpawn => ({
  id, team: 'enemy', pos: { x, y }, facing: Math.PI, def: { ...def, maxHp: hp },
});
const unitOf = (b: Battle, id: number) => b.everyone.find((u) => u.id === id)!;
const used = (ev: SimEvent[], id: number) => ev.some((e) => e.type === 'skillUsed' && e.unitId === id);

describe('暫時地面效果（SPEC §20）', () => {
  it('到期就消失；只影響敵人的效果不會影響放的人那一隊', () => {
    const z = new Zones();
    z.add('flood', { x: 0, y: 0 }, 5, 1, 'player', 0);
    z.add('fire', { x: 0, y: 0 }, 5, 1, 'player', 0);
    expect(z.affecting({ x: 1, y: 1 }, 'player').map((x) => x.kind)).toEqual(['fire']);
    expect(z.affecting({ x: 1, y: 1 }, 'enemy').map((x) => x.kind)).toEqual(['flood', 'fire']);
    expect(z.affecting({ x: 9, y: 0 }, 'enemy')).toEqual([]);
    z.expire(ZONE_DEFS.fire.duration * TICK_RATE);
    expect(z.list.map((x) => x.kind)).toEqual(['flood']);
    z.expire(ZONE_DEFS.flood.duration * TICK_RATE);
    expect(z.list).toEqual([]);
  });

  it('擲彈兵的火罐在落點留下火，站在火裡的人每秒受傷', () => {
    const thrower: UnitSpawn = { id: 1, team: 'player', pos: { x: 20, y: 20 }, facing: 0, def: UNIT_DEFS.grenadier };
    const b = battle([thrower, foe(2, 30, 20, UNIT_DEFS.hulk)]);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 2 });
    for (let i = 0; i < 30 * 15 && !b.zones.some((z) => z.kind === 'fire'); i++) b.step();
    const fire = b.zones.find((z) => z.kind === 'fire')!;
    expect(fire).toBeDefined();
    expect(fire.ownerId).toBe(1);
    expect(fire.radius).toBe(UNIT_DEFS.grenadier.ranged!.blast!.leaves!.radius);
    // 接下來一秒內擲彈兵還沒丟出下一罐，所以這段時間的傷害都來自火
    const target = unitOf(b, 2);
    const inFire = (target.pos.x - fire.center.x) ** 2 + (target.pos.y - fire.center.y) ** 2 <= fire.radius ** 2;
    expect(inFire).toBe(true);
    const burns = run(b, TICK_RATE).filter((e) => e.type === 'damage' && e.targetId === 2 && e.sourceId === 1);
    expect(burns.reduce((n, e) => n + (e.type === 'damage' ? e.amount : 0), 0)).toBeGreaterThan(0);
  });

  it('湖的化身「漲潮」：指定地點變成泥沼，只拖慢敵人；太遠會被拒絕', () => {
    const b = battle([hero(1, 'maiden', 10), member(3, 32, 20, UNIT_DEFS.guard), foe(2, 30, 20)]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1], point: { x: 50, y: 20 } });
    expect(run(b, 1).some((e) => e.type === 'commandRejected' && e.reason === 'skillTarget')).toBe(true);
    expect(b.zones).toEqual([]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1], point: { x: 31, y: 20 } });
    expect(used(run(b, 2), 1)).toBe(true);
    expect(b.zones.map((z) => z.kind)).toEqual(['flood']);
    expect(unitOf(b, 2).mired).toBe(true);
    expect(unitOf(b, 3).mired).toBe(false);
    run(b, ZONE_DEFS.flood.duration * TICK_RATE);
    expect(b.zones).toEqual([]);
  });

  it('澄明：湖的化身身邊一圈不看方向、不看遮擋都看得到', () => {
    // 面向左邊，敵人在右後方 8 m：一般人看不到
    const plain = battle([{ ...hero(1, 'maiden', 20, 20, Math.PI), def: { ...HEROES.maiden.def, tags: [] } }, foe(2, 28)], true);
    run(plain, 2);
    expect(plain.visible(2)).toBe(false);
    const clear = battle([hero(1, 'maiden', 20, 20, Math.PI), foe(2, 28)], true);
    run(clear, 2);
    expect(clear.visible(2)).toBe(true);
  });
});

describe('其他騎士（SPEC §19.8）', () => {
  it('守誓：附近的隊員掛上「守誓中」', () => {
    const other: UnitSpawn = { ...hero(5, 'elder', 30), band: { id: 2, captain: true, rout: 'join' } };
    const b = battle([hero(1, 'witness', 20), member(2, 21), member(3, 19), other, foe(9, 58, 38)]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    expect(used(run(b, 1), 1)).toBe(true);
    expect(hasTag(unitOf(b, 2), 'sworn')).toBe(true);
    expect(hasTag(unitOf(b, 3), 'sworn')).toBe(true);
  });

  it('守誓的人在隊長陣亡時投靠最近的其他隊長，不潰散', () => {
    const other: UnitSpawn = { ...hero(5, 'elder', 30), band: { id: 2, captain: true, rout: 'join' } };
    const b = battle([hero(1, 'witness', 20), member(2, 18.5), member(3, 18.5, 21.5), other, foe(9, 21.2)]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    run(b, 1);
    // 測試直接改生命；戰鬥中只能經由傷害入口改變
    (unitOf(b, 1) as { hp: number }).hp = 1;
    let dead = false;
    for (let i = 0; i < 30 * 6 && !dead; i++) dead = b.step().some((e) => e.type === 'death' && e.unitId === 1);
    expect(dead).toBe(true);
    run(b, 2);
    for (const id of [2, 3]) {
      const u = unitOf(b, id);
      expect(u.routed).toBe(false);
      expect(u.band).toBe(2);
    }
  });

  it('聖光：把身邊的怪物震到失衡並推開，不影響人類敵人', () => {
    const human: UnitDef = { ...UNIT_DEFS.militia, poise: 1 };
    const b = battle([hero(1, 'pure', 20), foe(2, 22), foe(3, 20, 22, human)]);
    const before = { ...unitOf(b, 2).pos };
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    const human0 = { ...unitOf(b, 3).pos };
    const ev = run(b, 1);
    expect(used(ev, 1)).toBe(true);
    // 推開在同一拍處理；人類敵人沒有被推
    expect(unitOf(b, 2).pos.x - before.x).toBeGreaterThan(1);
    expect(Math.hypot(unitOf(b, 3).pos.x - human0.x, unitOf(b, 3).pos.y - human0.y)).toBeLessThan(0.5);
  });

  it('聖：潔身騎士打怪物傷害較高', () => {
    expect(HEROES.pure.def.melee.tags).toContain('holy');
  });

  it('重斬：只加強下一次命中，打中就用掉', () => {
    const b = battle([hero(1, 'sun', 20), foe(2, 21.2)]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    run(b, 1);
    const u = unitOf(b, 1);
    expect(u.effects.some((e) => e.source === 'cleave')).toBe(true);
    for (let i = 0; i < 30 * 6 && !b.step().some((e) => e.type === 'damage' && e.sourceId === 1); i++);
    expect(u.effects.some((e) => e.source === 'cleave')).toBe(false);
  });

  it('日盛：開戰時較強，之後慢慢退回一般；血怒：生命低於一半較強', () => {
    const sun = { def: HEROES.sun.def, hp: HEROES.sun.def.maxHp, tags: HEROES.sun.def.tags ?? [] };
    const S = KNIGHT_RULES.sunrise;
    expect(knightMult(sun, 0)).toBe(S.damage);
    expect(knightMult(sun, S.fade * TICK_RATE)).toBe(1);
    const mid = knightMult(sun, ((S.peak + S.fade) / 2) * TICK_RATE);
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(S.damage);
    const rage = { def: HEROES.hothead.def, hp: HEROES.hothead.def.maxHp, tags: HEROES.hothead.def.tags ?? [] };
    expect(knightMult(rage, 0)).toBe(1);
    expect(knightMult({ ...rage, hp: rage.hp * 0.4 }, 0)).toBe(KNIGHT_RULES.bloodRage.damage);
  });

  it('屏息：獵人騎士站穩後箭不會偏；必中讓箭立刻不偏', () => {
    const b = battle([hero(1, 'hunter', 20), foe(2, 58, 38)]);
    // 測試直接讀寫內部狀態；戰鬥中只有移動會改 plantedTicks。獵人一直轉身射擊遠處的敵人，轉身不算移動
    const u = unitOf(b, 1) as unknown as Parameters<typeof spreadOf>[0];
    run(b, TICK_RATE * 2);
    expect(spreadOf(u)).toBe(0);
    u.plantedTicks = 0;
    expect(spreadOf(u)).toBeGreaterThan(0);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    run(b, 1);
    u.plantedTicks = 0;
    expect(spreadOf(u)).toBe(0);
  });

  it('號令：老騎士的指揮範圍比一般隊長大', () => {
    // 一般隊長的指揮範圍外、號令範圍內
    const far = 13;
    const plain = battle([{ ...hero(1, 'elder', 20), def: { ...HEROES.elder.def, tags: ['brace'] } }, member(2, 20 + far), foe(9, 58, 38)]);
    run(plain, 2);
    const herald = battle([hero(1, 'elder', 20), member(2, 20 + far), foe(9, 58, 38)]);
    run(herald, 2);
    expect(unitOf(plain, 2).inCommand).toBe(false);
    expect(unitOf(herald, 2).inCommand).toBe(true);
  });

  it('集結：把附近潰散的我方收進老騎士的隊', () => {
    const doomed: UnitSpawn = { id: 4, team: 'player', pos: { x: 28, y: 20 }, facing: 0, def: UNIT_DEFS.militia, band: { id: 2, captain: true, rout: 'scatter' } };
    const stray: UnitSpawn = { ...member(2, 26.5), band: { id: 2, captain: false, rout: 'scatter' } };
    const b = battle([hero(1, 'elder', 20), doomed, stray, foe(9, 29.2)]);
    // 測試直接改生命；戰鬥中只能經由傷害入口改變
    (unitOf(b, 4) as { hp: number }).hp = 1;
    let dead = false;
    for (let i = 0; i < 30 * 6 && !dead; i++) dead = b.step().some((e) => e.type === 'death' && e.unitId === 4);
    expect(dead).toBe(true);
    run(b, 2);
    expect(unitOf(b, 2).routed).toBe(true);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    expect(used(run(b, 1), 1)).toBe(true);
    expect(unitOf(b, 2).routed).toBe(false);
    expect(unitOf(b, 2).band).toBe(1);
  });

  it('嘲諷：身邊的敵人都改打屠夫騎士', () => {
    const b = battle([hero(1, 'steward', 20), member(3, 22, 20, UNIT_DEFS.guard), foe(2, 23)]);
    b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
    expect(used(run(b, 1), 1)).toBe(true);
    expect(tauntedBy(unitOf(b, 2))).toBe(1);
  });

  describe('白帆（白帆之槍）：比奮戰弱，期間吸血，一半分給獵人騎士', () => {
    const named = (s: UnitSpawn, label: string, band: number): UnitSpawn => ({ ...s, label, band: { ...s.band!, id: band } });
    const fight = (withHunter: boolean) => {
      const spawns = [named(hero(1, 'sail', 20), 'sail', 1), foe(2, 21.4)];
      if (withHunter) spawns.push(named(hero(3, 'hunter', 40, 35), 'hunter', 2));
      const b = battle(spawns);
      (unitOf(b, 1) as { hp: number }).hp = 100;
      if (withHunter) (unitOf(b, 3) as { hp: number }).hp = 100;
      b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
      const ev = run(b, TICK_RATE * 6);
      const dealt = ev.filter((e) => e.type === 'damage' && e.sourceId === 1).reduce((k, e) => k + (e.type === 'damage' ? e.amount : 0), 0);
      const taken = ev.filter((e) => e.type === 'damage' && e.targetId === 1).reduce((k, e) => k + (e.type === 'damage' ? e.amount : 0), 0);
      return { b, dealt, taken };
    };

    it('比奮戰弱，但有吸血', () => {
      const s = SKILL_DEFS.sail.mods;
      const f = SKILL_DEFS.fury.mods;
      expect(s.damage!).toBeLessThan(f.damage!);
      expect(s.defense!).toBeLessThan(f.defense!);
      expect(s.attackSpeed!).toBeLessThan(f.attackSpeed!);
      expect(s.lifesteal).toBeGreaterThan(0);
      expect(HEROES.sail.skill).toBe('sail');
    });

    it('獵人騎士在場：吸到的血一半給他（多遠都可以）', () => {
      const { b, dealt, taken } = fight(true);
      expect(dealt).toBeGreaterThan(0);
      const heal = dealt * SKILL_DEFS.sail.mods.lifesteal!;
      expect(unitOf(b, 3).hp).toBeCloseTo(100 + heal * 0.5, 5);
      expect(unitOf(b, 1).hp).toBeCloseTo(100 + heal * 0.5 - taken, 5);
    });

    it('回血會發出事件，畫面用來冒綠色數字：數值是實際補到的生命', () => {
      const spawns = [named(hero(1, 'sail', 20), 'sail', 1), foe(2, 21.4), named(hero(3, 'hunter', 40, 35), 'hunter', 2)];
      const b = battle(spawns);
      (unitOf(b, 1) as { hp: number }).hp = 100;
      (unitOf(b, 3) as { hp: number }).hp = HEROES.hunter.def.maxHp - 1;
      b.enqueue({ type: 'useSkill', team: 'player', unitIds: [1] });
      const ev = run(b, TICK_RATE * 6);
      const healed = (id: number) => ev.reduce((k, e) => k + (e.type === 'healed' && e.unitId === id ? e.amount : 0), 0);
      expect(ev.every((e) => e.type !== 'healed' || e.by === 'lifesteal')).toBe(true);
      // 獵人騎士只差 1 點，補滿後多的不算
      expect(healed(3)).toBeCloseTo(1, 5);
      expect(healed(1)).toBeGreaterThan(0);
    });

    it('獵人騎士不在場：吸到的血全部給自己', () => {
      const { b, dealt, taken } = fight(false);
      expect(dealt).toBeGreaterThan(0);
      expect(unitOf(b, 1).hp).toBeCloseTo(100 + dealt * SKILL_DEFS.sail.mods.lifesteal! - taken, 5);
    });
  });

  it('狂怒和齊射：攻速變快；狂怒期間受到的傷害也較高', () => {
    expect(SKILL_DEFS.rage.mods.attackSpeed).toBeGreaterThan(1);
    expect(SKILL_DEFS.rage.mods.damageTaken).toBeGreaterThan(1);
    expect(SKILL_DEFS.volley.mods.attackSpeed).toBeGreaterThan(1);
    expect(HEROES.youth.def.ranged?.ammo).toBeGreaterThan(0);
  });
});
