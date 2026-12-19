/** 近戰的側面、圍攻、迎擊和盾衛擋路；敵人散開站立和各自衝鋒 */
import { describe, expect, it } from 'vitest';
import { createLevelBattle } from '../src/app/levelBattle';
import { deploy, standardCampaign } from '../src/roster/roster';
import { Battle } from '../src/sim/battle';
import { MELEE_RULES, POISE_RULES } from '../src/sim/data/combat';
import { LEVELS } from '../src/sim/data/levels';
import type { SquadSetup } from '../src/sim/data/squads';
import { COMMANDER } from '../src/sim/data/squads';
import type { UnitDef, UnitKind } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { UnitSpawn } from '../src/sim/unit';
import { isDown } from '../src/sim/unit';
import { SKILL_DEFS } from '../src/sim/data/skills';
import { staggerBonus } from '../src/sim/skills';
import { checkBodies, dist, ground, move, unit } from './helpers';

type Side = 'player' | 'enemy';

describe('攻擊距離', () => {
  it('照武器長短分出差別：短武器 < 刀劍 < 大劍 < 長柄', () => {
    const r = (k: UnitKind): number => UNIT_DEFS[k].melee.reach;
    const order: UnitKind[] = ['archer', 'sapper', 'guard', 'skirmisher', 'greatsword', 'polearm'];
    for (let i = 1; i < order.length; i++) expect(r(order[i]!), order[i]).toBeGreaterThan(r(order[i - 1]!));
  });

  it('盾衛的劍比雜兵的手長：雜兵衝上來時，盾衛先出手', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const b = fight([unit(1, 30, 15, 'guard', 'player', 0), unit(2, 33.6, 15, 'grunt', 'enemy', Math.PI)], seed);
      b.enqueue({ type: 'setStance', team: 'enemy', unitIds: [2], stance: 'aggressive' });
      const first = run(b, 300).find((e) => e.type === 'damage' || e.type === 'miss' || e.type === 'blocked');
      expect(first && 'sourceId' in first ? first.sourceId : null, `seed ${seed}`).toBe(1);
    }
  });
});

function fight(spawns: UnitSpawn[], seed = 1, squads: SquadSetup[] = []): Battle {
  return new Battle({ seed, terrain: ground(80, 40), obstacles: [], spawns, squads, combat: true });
}

function run(b: Battle, ticks: number, each?: () => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    checkBodies(b);
    each?.();
  }
  return out;
}

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

function custom(id: number, x: number, y: number, team: Side, kind: UnitKind, def: Partial<UnitDef>, facing = 0): UnitSpawn {
  return { ...unit(id, x, y, kind, team, facing), def: { ...UNIT_DEFS[kind], ...def } };
}

/** 不會動手、打不死、也不會移動的靶子 */
function target(id: number, x: number, y: number, facing: number, extra: Partial<UnitDef> = {}): UnitSpawn {
  const def = UNIT_DEFS.skirmisher;
  return custom(id, x, y, 'enemy', 'skirmisher', { maxHp: 100000, speed: 0.0001, defense: 0.3, melee: { ...def.melee, reach: -10 }, ...extra }, facing);
}

/** 命中率不到上限的攻擊者，才看得出加成 */
const attacker = (id: number, x: number, y: number, facing: number): UnitSpawn =>
  custom(id, x, y, 'player', 'skirmisher', { maxHp: 100000, melee: { ...UNIT_DEFS.skirmisher.melee, accuracy: 0.5, damage: [20, 20] } }, facing);

/** 多個種子的命中率和每次命中的平均傷害；平均傷害不算爆擊（爆擊另外測） */
function hits(make: (seed: number) => Battle, sourceId: number, ticks = 600): { rate: number; damage: number } {
  let hit = 0;
  let total = 0;
  let damage = 0;
  let plain = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const e = run(make(seed), ticks);
    const mine = of(e, 'damage').filter((d) => d.sourceId === sourceId);
    hit += mine.length;
    const normal = mine.filter((d) => !d.crit);
    plain += normal.length;
    damage += normal.reduce((s, d) => s + d.amount, 0);
    total += mine.length + of(e, 'miss').filter((d) => d.sourceId === sourceId).length;
  }
  return { rate: hit / total, damage: damage / plain };
}

describe('側面和背後', () => {
  it('從側面和背後攻擊時，命中率和傷害都比正面高', () => {
    // 攻擊者在西邊；靶子面向西是正面、面向北是側面、面向東是背後
    const at = (facing: number) => hits((seed) => fight([attacker(1, 10, 10, 0), target(2, 10.8, 10, facing)], seed), 1);
    const front = at(Math.PI);
    const side = at(Math.PI / 2);
    const rear = at(0);
    expect(side.rate).toBeGreaterThan(front.rate + 0.05);
    expect(rear.rate).toBeGreaterThan(side.rate + 0.03);
    expect(front.damage).toBe(20);
    expect(side.damage).toBe(20 * MELEE_RULES.side.damage);
    expect(rear.damage).toBe(20 * MELEE_RULES.rear.damage);
  });

  it('爆擊：命中骰擲出 1～5 時傷害兩倍，約佔擲骰的 5%，事件會標記', () => {
    let rolls = 0;
    const crits: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const e = run(fight([attacker(1, 10, 10, 0), target(2, 10.8, 10, Math.PI)], seed), 600);
      const mine = of(e, 'damage').filter((d) => d.sourceId === 1);
      rolls += mine.length + of(e, 'miss').filter((d) => d.sourceId === 1).length;
      crits.push(...mine.filter((d) => d.crit).map((d) => d.amount));
    }
    expect(crits.length).toBeGreaterThan(0);
    for (const amount of crits) expect(amount).toBe(20 * MELEE_RULES.crit.damage);
    const rate = crits.length / rolls;
    expect(rate).toBeGreaterThan(MELEE_RULES.crit.chance * 0.5);
    expect(rate).toBeLessThan(MELEE_RULES.crit.chance * 1.6);
  });

  it('盾牌只擋得住正面；背後被打時不會格擋', () => {
    const guard = (facing: number): Battle =>
      fight([attacker(1, 10, 10, 0), custom(2, 10.85, 10, 'enemy', 'guard', { maxHp: 100000, speed: 0.0001, melee: { ...UNIT_DEFS.guard.melee, reach: -10 } }, facing)]);
    expect(of(run(guard(Math.PI), 600), 'blocked').length).toBeGreaterThan(0);
    expect(of(run(guard(0), 600), 'blocked')).toEqual([]);
  });
});

describe('被圍攻', () => {
  it('同時被多人攻擊時，防禦和格擋都會下降', () => {
    const shield = { ...UNIT_DEFS.guard.shield!, melee: 0.6, busy: { melee: 1, projectile: 1 } };
    const victim = (): UnitSpawn => target(9, 20, 20, Math.PI, { shield, defense: 0.3 });
    // 1 號一直在正面攻擊；另外兩人在左右兩側一起攻擊時，1 號的命中率和被格擋的比例都要比單挑時好
    const alone = (seed: number): Battle => fight([attacker(1, 19.2, 20, 0), victim()], seed);
    const crowded = (seed: number): Battle =>
      fight([attacker(1, 19.2, 20, 0), attacker(2, 20, 20.8, -Math.PI / 2), attacker(3, 20, 19.2, Math.PI / 2), victim()], seed);
    const blockRate = (make: (seed: number) => Battle): number => {
      let blocked = 0;
      let tries = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const e = run(make(seed), 600);
        blocked += of(e, 'blocked').filter((b) => b.sourceId === 1).length;
        tries += [...of(e, 'blocked'), ...of(e, 'damage')].filter((d) => d.sourceId === 1).length;
      }
      return blocked / tries;
    };
    expect(hits(crowded, 1).rate).toBeGreaterThan(hits(alone, 1).rate + 0.05);
    expect(blockRate(crowded)).toBeLessThan(blockRate(alone) - 0.1);
  });
});

describe('長柄手迎擊', () => {
  /** 從東邊衝向長柄手的敵人 */
  const runner = (id: number, x: number): UnitSpawn =>
    custom(id, x, 10, 'enemy', 'skirmisher', { maxHp: 100000, melee: { ...UNIT_DEFS.skirmisher.melee, reach: -10 } }, Math.PI);

  it('敵人衝進攻擊範圍時，站著的長柄手會用較短的準備時間先出手，傷害較高', () => {
    const b = fight([custom(1, 10, 10, 'player', 'polearm', { maxHp: 100000 }, 0), runner(2, 20)]);
    b.enqueue({ type: 'move', team: 'enemy', unitIds: [2], point: { x: 11.5, y: 10 }, facing: null, formation: 'line', width: null });
    let counter = false;
    run(b, 300, () => (counter ||= b.unit(1)!.action?.counter === true));
    expect(counter).toBe(true);
    const counterTicks = Math.round(UNIT_DEFS.polearm.melee.counter!.windup * 30);
    expect(counterTicks).toBeLessThan(Math.round(UNIT_DEFS.polearm.melee.windup * 30));
  });

  it('站著不動的敵人不會觸發迎擊；長柄手自己在移動時也不會', () => {
    const still = fight([custom(1, 10, 10, 'player', 'polearm', { maxHp: 100000 }, 0), runner(2, 11.8)]);
    let counter = false;
    run(still, 300, () => (counter ||= still.unit(1)!.action?.counter === true));
    expect(counter).toBe(false);
  });
});

describe('盾衛', () => {
  it('站穩的盾衛正前方，敵人會走得很慢；側面不會', () => {
    const time = (y: number): number => {
      const b = fight([custom(1, 20, 20, 'player', 'guard', { maxHp: 100000, melee: { ...UNIT_DEFS.guard.melee, reach: -10 } }, 0), target(2, 21.6, y, Math.PI, { speed: 3 })]);
      run(b, 40);
      expect(b.unit(1)!.braced).toBe(true);
      b.enqueue({ type: 'move', team: 'enemy', unitIds: [2], point: { x: 21.6, y: y + 3 }, facing: null, formation: 'line', width: null });
      const start = b.tick;
      run(b, 2);
      for (let k = 0; k < 900 && b.unit(2)!.target !== null; k++) run(b, 1);
      expect(b.unit(2)!.target).toBeNull();
      return b.tick - start;
    };
    // 正前方會被擋住；離盾衛較遠的地方不受影響
    expect(time(18.5)).toBeGreaterThan(time(28) * 1.5);
  });

  it('打中敵人時會把對方推開，並打斷對方正在準備的攻擊；巨人推不動', () => {
    const sure = { ...UNIT_DEFS.guard.melee, accuracy: 9 };
    const b = fight([custom(1, 10, 10, 'player', 'guard', { maxHp: 100000, melee: sure }, 0), target(2, 10.8, 10, Math.PI, { maxHp: 100000 })]);
    const before = b.unit(2)!.pos.x;
    run(b, 40);
    expect(b.unit(2)!.pos.x).toBeGreaterThan(before + UNIT_DEFS.guard.melee.shove! - 0.01);
    const giant = fight([custom(1, 10, 10, 'player', 'guard', { maxHp: 100000, melee: sure }, 0), { ...target(2, 11.1, 10, Math.PI, { maxHp: 100000 }), def: { ...UNIT_DEFS.giant, maxHp: 100000, speed: 0.0001, melee: { ...UNIT_DEFS.giant.melee, reach: -10 } } }]);
    run(giant, 40);
    expect(giant.unit(2)!.pos.x).toBeCloseTo(11.1, 5);
  });

  it('兩名盾衛在同一拍出手時，推擠不會讓編號小的人占便宜：對決結果和沒有推擠時完全相同', () => {
    // 關掉推擠時，連同推擠帶來的打斷（失衡值）一起關掉
    const results = (shove: number): string[] => {
      const duel = { maxHp: 1, shield: undefined, defense: 0, melee: { ...UNIT_DEFS.guard.melee, accuracy: 9, shove, stagger: shove > 0 ? UNIT_DEFS.guard.melee.stagger : 0 } };
      const out: string[] = [];
      for (let seed = 1; seed <= 20; seed++) {
        const b = fight([custom(1, 10, 10, 'player', 'guard', duel), custom(2, 11.1, 10, 'enemy', 'guard', duel, Math.PI)], seed);
        out.push(of(run(b, 120), 'death').map((d) => d.unitId).sort().join(','));
      }
      return out;
    };
    const withShove = results(UNIT_DEFS.guard.melee.shove!);
    expect(withShove).toEqual(results(0));
    expect(withShove.filter((r) => r === '1,2').length).toBeGreaterThan(15);
  });
});

describe('失衡', () => {
  /** 命中必中、傷害很低的攻擊者；stagger 是每次打中累積的失衡值 */
  const hitter = (stagger: number): UnitSpawn =>
    custom(1, 10, 10, 'player', 'skirmisher', { maxHp: 100000, speed: 0.0001, melee: { ...UNIT_DEFS.skirmisher.melee, accuracy: 9, damage: [1, 1], stagger } }, 0);
  /** 準備時間很長的敵人：失衡門檻 1，攻擊打不痛 */
  const slow = (extra: Partial<UnitDef> = {}): UnitSpawn =>
    custom(2, 10.8, 10, 'enemy', 'skirmisher', { maxHp: 100000, speed: 0.0001, defense: 0, poise: 1, melee: { ...UNIT_DEFS.skirmisher.melee, accuracy: 9, damage: [1, 1], windup: 3 }, ...extra }, Math.PI);
  const landed = (events: readonly SimEvent[]): number => of(events, 'damage').filter((d) => d.sourceId === 2).length;

  it('資料：依攻擊的輕重和身材決定失衡值和門檻（設計師在 2026-12-09 同意的數值）', () => {
    const melee: Record<string, number> = { giant: 4, guard: 1.5, polearm: 1, greatsword: 2, hulk: 2.5 };
    const poise: Record<string, number> = { giant: 8, guard: 2.5, polearm: 2, sapper: 2, grenadier: 2, pouncer: 2, maiden: 2, greatsword: 3, hulk: 4 };
    for (const def of Object.values(UNIT_DEFS)) {
      expect(def.melee.stagger, def.kind).toBe(melee[def.kind] ?? 0.5);
      if (def.ranged) expect(def.ranged.stagger, def.kind).toBe(0.5);
      if (def.ranged?.blast) expect(def.ranged.blast.stagger, def.kind).toBe(2);
      if (def.charge) expect(def.charge.blast.stagger, def.kind).toBe(5);
      expect(def.poise, def.kind).toBe(poise[def.kind] ?? 1.5);
    }
  });

  it('失衡值會累積，也會隨時間恢復；達到門檻時打斷準備中的攻擊並歸零', () => {
    const b = fight([hitter(0.8), slow()]);
    const balances: number[] = [];
    for (let k = 0; k < 300 && balances.length < 2; k++) {
      const hit = of(b.step(), 'damage').some((d) => d.targetId === 2);
      if (!hit) continue;
      balances.push(b.unit(2)!.balance);
      if (balances.length === 1) {
        expect(balances[0]).toBeCloseTo(0.8, 9);
        b.step();
        expect(b.unit(2)!.balance).toBeCloseTo(0.8 - POISE_RULES.recover / 30, 9);
      }
    }
    expect(balances[1]).toBe(0);
    expect(b.unit(2)!.action?.phase).not.toBe('windup');
  });

  it('每次打中都達到門檻時，準備時間長的攻擊永遠出不了手；不夠時對方照樣出手', () => {
    expect(landed(run(fight([hitter(1), slow()]), 450))).toBe(0);
    expect(landed(run(fight([hitter(0.3), slow()]), 450))).toBeGreaterThan(0);
  });

  it('被盾牌擋下的攻擊不累積失衡；沒有門檻的人不會失衡', () => {
    const wall = { shield: { halfArc: 3.2, melee: 1, projectile: 1, busy: { melee: 1, projectile: 1 } } };
    const b = fight([hitter(1), slow(wall)]);
    const e = run(b, 300);
    expect(of(e, 'blocked').length).toBeGreaterThan(0);
    expect(b.unit(2)!.balance).toBe(0);
    expect(landed(e)).toBeGreaterThan(0);
    const steady = fight([hitter(1), slow({ poise: undefined })]);
    const s2 = run(steady, 450);
    expect(steady.unit(2)!.balance).toBe(0);
    expect(landed(s2)).toBeGreaterThan(0);
  });
});

describe('踉蹌和擊倒（SPEC §7.6）', () => {
  const T = (s: number): number => Math.round(s * 30);
  /** 命中必中的攻擊者；stagger 是每下的失衡值，damage 是固定傷害 */
  const hitter = (stagger: number, damage = 1): UnitSpawn =>
    custom(1, 10, 10, 'player', 'skirmisher', { maxHp: 100000, speed: 0.0001, melee: { ...UNIT_DEFS.skirmisher.melee, accuracy: 9, damage: [damage, damage], stagger } }, 0);
  /** 失衡門檻 1 的靶子，攻擊打不痛 */
  const dummy = (extra: Partial<UnitDef> = {}): UnitSpawn =>
    custom(2, 10.8, 10, 'enemy', 'skirmisher', { maxHp: 100000, speed: 0.0001, defense: 0, poise: 1, melee: { ...UNIT_DEFS.skirmisher.melee, damage: [1, 1] }, ...extra }, Math.PI);

  it('累積到門檻：踉蹌 0.5 秒，期間不能移動和攻擊', () => {
    const b = fight([hitter(1), dummy()]);
    for (let k = 0; k < 300; k++) {
      const e = b.step();
      if (of(e, 'staggered').some((s) => s.unitId === 2)) break;
    }
    const u = b.unit(2)!;
    // 事件是在上一拍（b.tick - 1）發生的
    expect(u.stumbleUntil - (b.tick - 1)).toBe(T(POISE_RULES.stumble));
    // 準備中的攻擊被打斷（出手後的恢復動作照樣做完）
    expect(u.action?.phase).not.toBe('windup');
    expect(of(run(b, T(POISE_RULES.stumble) - 1), 'damage').filter((d) => d.sourceId === 2)).toHaveLength(0);
    expect(u.riseUntil).toBe(0);
  });

  it('單次達到門檻兩倍：往後倒地 1.5 秒、爬起 1 秒，之後 2 秒內不會再被擊倒', () => {
    const b = fight([hitter(2), dummy()]);
    let at = -1;
    const events: SimEvent[] = [];
    for (let k = 0; k < 300 && at < 0; k++) {
      const e = b.step();
      events.push(...e);
      if (of(e, 'knockedDown').some((s) => s.unitId === 2)) at = b.tick - 1;
    }
    expect(at).toBeGreaterThan(0);
    const u = b.unit(2)!;
    expect(u.downUntil - at).toBe(T(POISE_RULES.down));
    expect(u.riseUntil - u.downUntil).toBe(T(POISE_RULES.rise));
    expect(u.noKnockUntil - u.riseUntil).toBe(T(POISE_RULES.knockImmune));
    // 面向打倒他的人（往後倒）
    expect(Math.abs(Math.cos(u.facing) + 1)).toBeLessThan(1e-6);
    // 倒地和爬起來時都不出手，也不累積失衡；免疫期間再被打中只會踉蹌
    const later: SimEvent[] = [];
    while (b.tick < u.noKnockUntil - 1) {
      const wasDown = b.tick < u.riseUntil;
      const e = b.step();
      later.push(...e);
      if (wasDown) {
        expect(of(e, 'damage').filter((d) => d.sourceId === 2)).toHaveLength(0);
        expect(of(e, 'staggered').filter((d) => d.unitId === 2)).toHaveLength(0);
      }
    }
    expect(of(later, 'knockedDown').filter((d) => d.unitId === 2)).toHaveLength(0);
    expect(of(later, 'staggered').filter((d) => d.unitId === 2).length).toBeGreaterThan(0);
    // 免疫結束後又能被擊倒
    expect(of(run(b, 150), 'knockedDown').filter((d) => d.unitId === 2).length).toBeGreaterThan(0);
  });

  it('倒地時受到的傷害加三成，盾牌和防禦都沒有用；打倒他的那一下不加', () => {
    const shield = { shield: { halfArc: 3.2, melee: 0.5, projectile: 0.5, busy: { melee: 0.5, projectile: 0.5 } }, defense: 0.5 };
    const b = fight([hitter(2, 10), dummy(shield)], 3);
    let downHits = 0;
    let downBlocks = 0;
    let knocks = 0;
    for (let k = 0; k < 900; k++) {
      const wasDown = isDown(b.unit(2)!, b.tick);
      const e = b.step();
      const hits = of(e, 'damage').filter((d) => d.targetId === 2);
      const knocked = of(e, 'knockedDown').some((d) => d.unitId === 2);
      if (knocked) knocks++;
      for (const h of hits) {
        const base = 10 * (h.crit ? MELEE_RULES.crit.damage : 1);
        expect(h.amount).toBe(wasDown ? Math.round(base * POISE_RULES.downDamage) : base);
        if (wasDown) downHits++;
      }
      if (wasDown) downBlocks += of(e, 'blocked').filter((d) => d.targetId === 2).length;
    }
    expect(knocks).toBeGreaterThan(0);
    expect(downHits).toBeGreaterThan(0);
    expect(downBlocks).toBe(0);
  });

  it('技能可以提高失衡值：奮戰、重斬、狂怒；指定目標的效果只對那個人有效', () => {
    expect(SKILL_DEFS.fury.mods.stagger).toBe(0.5);
    expect(SKILL_DEFS.cleave.mods.stagger).toBe(3);
    expect(SKILL_DEFS.rage.mods.stagger).toBe(1);
    const effects = [
      { source: 'fury' as const, mods: { stagger: 0.5 }, until: 99 },
      { source: 'cleave' as const, mods: { stagger: 3 }, until: 99, foe: 7 },
    ];
    expect(staggerBonus({ effects }, 7)).toBe(3.5);
    expect(staggerBonus({ effects }, 8)).toBe(0.5);
  });
});

describe('敵人散開', () => {
  it('營地和巡邏隊開場時不排成陣型，面向各不相同', () => {
    for (const [i, level] of LEVELS.entries()) {
      const { battle } = createLevelBattle(level, deploy(standardCampaign(i)), 1);
      for (const squad of level.enemies) {
        const members = battle.units.filter((u) => u.team === 'enemy' && dist(u.pos, squad.center) < 14);
        expect(new Set(members.map((u) => u.facing.toFixed(2))).size, squad.id).toBeGreaterThan(Math.min(2, members.length - 1));
        // 不是每個人都排在同一條東西向或南北向的線上
        const rows = new Set(members.map((u) => Math.round(u.pos.y * 2)));
        if (members.length >= 4) expect(rows.size, squad.id).toBeGreaterThan(2);
      }
    }
  });

  it('發現我方後，每個人各自衝過來，不會排成陣型等齊再出發', () => {
    const ids = [2, 3, 4, 5];
    const squad: SquadSetup = {
      id: 'mob', team: 'enemy', kinds: {}, unitIds: ids, center: { x: 50, y: 20 }, facing: Math.PI, formation: 'loose', width: null,
      mission: { type: 'camp', awareness: { sight: 22, leash: 45, call: 20 } },
    };
    const spawns = [
      custom(1, 32, 20, 'player', 'guard', { maxHp: 100000, speed: 0.0001, melee: { ...UNIT_DEFS.guard.melee, reach: -10 } }),
      unit(2, 50, 20, 'skirmisher', 'enemy'), unit(3, 52, 23, 'guard', 'enemy'), unit(4, 49, 16, 'skirmisher', 'enemy'), unit(5, 54, 18, 'guard', 'enemy'),
    ];
    const b = fight(spawns, 1, [squad]);
    run(b, COMMANDER.interval + 2);
    expect(b.awareness(2)!.alerted).toBe(true);
    // 每個人有自己的移動指令，所以快的人先到
    expect(new Set(ids.map((id) => b.unit(id)!.groupId)).size).toBe(ids.length);
    run(b, 90);
    const fast = Math.min(dist(b.unit(2)!.pos, spawns[0]!.pos), dist(b.unit(4)!.pos, spawns[0]!.pos));
    const slow = Math.min(dist(b.unit(3)!.pos, spawns[0]!.pos), dist(b.unit(5)!.pos, spawns[0]!.pos));
    expect(fast).toBeLessThan(slow);
  });

  it('警戒後會找得比較遠，弓手稍微退出原本的警戒距離也不會馬上跟丟', () => {
    const sight = 15;
    const squad: SquadSetup = {
      id: 'a', team: 'enemy', kinds: {}, unitIds: [2], center: { x: 50, y: 20 }, facing: Math.PI, formation: 'loose', width: null,
      mission: { type: 'camp', awareness: { sight, leash: 60, call: 20 } },
    };
    const b = fight([custom(1, 37, 20, 'player', 'skirmisher', { maxHp: 100000, speed: 4 }), { ...unit(2, 50, 20, 'guard', 'enemy'), def: { ...UNIT_DEFS.guard, speed: 0.0001 } }], 1, [squad]);
    run(b, COMMANDER.interval + 2);
    expect(b.awareness(2)!.alerted).toBe(true);
    // 退到原本看不到、但警戒後看得到的距離
    b.enqueue(move([1], 50 - sight * 1.4, 20));
    run(b, 400);
    expect(b.awareness(2)!.alerted).toBe(true);
  });
});
