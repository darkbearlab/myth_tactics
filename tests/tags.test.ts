/** 標籤與相剋（SPEC §7.8）：標籤的展開和壓制、取大、各兵種的標籤，以及大劍士的破陣 */
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import { TICK_RATE } from '../src/sim/constants';
import type { CounterRule, TagDef, TagId } from '../src/sim/data/tags';
import { ON_HIT_RULES, TAG_DEFS } from '../src/sim/data/tags';
import type { UnitDef, UnitKind } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import { applyOnHit, attackTags, counterValue, expandTags, hasTag } from '../src/sim/tags';
import type { UnitSpawn, UnitState } from '../src/sim/unit';
import { tagChips } from '../src/ui/unitInfo';
import { evadeChance } from '../src/sim/combat/combat';
import { ground, unit } from './helpers';

const BREACH = ON_HIT_RULES.find((r) => r.id === 'breach')!;

function fight(spawns: UnitSpawn[], seed = 1): Battle {
  return new Battle({ seed, terrain: ground(80, 40), obstacles: [], spawns, combat: true });
}
function run(b: Battle, ticks: number, each?: () => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    each?.();
  }
  return out;
}
function custom(id: number, x: number, team: 'player' | 'enemy', kind: UnitKind, def: Partial<UnitDef>, facing = 0): UnitSpawn {
  return { ...unit(id, x, 10, kind, team, facing), def: { ...UNIT_DEFS[kind], ...def } };
}
/** 打不死、不會動手的靶子 */
const dummy = (id: number, x: number, kind: UnitKind, extra: Partial<UnitDef> = {}): UnitSpawn =>
  custom(id, x, 'enemy', kind, { maxHp: 1e9, speed: 0.0001, melee: { ...UNIT_DEFS[kind].melee, accuracy: 0, reach: -10 }, ...extra }, Math.PI);
/** 一定打中的大劍士 */
const swordsman = (id: number, x: number, accuracy = 5): UnitSpawn =>
  custom(id, x, 'player', 'greatsword', { maxHp: 1e9, melee: { ...UNIT_DEFS.greatsword.melee, accuracy } });

describe('標籤的計算', () => {
  // 測試用的假標籤：火焰帶出反野獸和反易燃
  const defs = {
    ...TAG_DEFS,
    fire: { scope: 'attack', implies: ['antiBeast', 'antiFlammable'] },
    antiBeast: { scope: 'attack' },
    antiFlammable: { scope: 'attack' },
  } as unknown as Readonly<Record<TagId, TagDef>>;
  const t = (...ids: string[]): TagId[] => ids as TagId[];

  it('帶出的標籤會展開；被壓制的標籤不出現，也不會再帶出其他標籤；結果依代號排序', () => {
    expect(expandTags(t('fire'), new Set(), defs)).toEqual(t('antiBeast', 'antiFlammable', 'fire'));
    expect(expandTags(t('fire'), new Set(t('fire')), defs)).toEqual([]);
    expect(expandTags(t('fire'), new Set(t('antiBeast')), defs)).toEqual(t('antiFlammable', 'fire'));
  });

  it('同類的相剋規則只取最大；沒有規則成立時不影響', () => {
    const rules: CounterRule[] = [
      { attack: 'antiLarge', target: 'large', category: 'damage', value: 1.5 },
      { attack: 'breach', target: 'large', category: 'damage', value: 1.2 },
      { attack: 'breach', target: 'shield', category: 'defense', value: 0.1 },
    ];
    expect(counterValue(t('antiLarge', 'breach'), t('large'), 'damage', rules)).toBe(1.5);
    expect(counterValue(t('breach'), t('large'), 'damage', rules)).toBe(1.2);
    expect(counterValue(t('breach'), t('monster'), 'damage', rules)).toBe(1);
    expect(counterValue(t('breach'), t('monster'), 'defense', rules)).toBe(0);
    expect(counterValue(t('breach'), t('shield'), 'defense', rules)).toBe(0.1);
  });

  it('各兵種的標籤：原本的特殊規則都改成標籤，能力的參數仍在兵種資料裡', () => {
    const b = fight(
      (['giant', 'guard', 'polearm', 'pouncer', 'hulk', 'greatsword'] as const).map((k, i) => unit(i + 1, 5 + i * 3, 10, k, i % 2 ? 'player' : 'enemy')),
    );
    const tags = (id: number): readonly TagId[] => b.unit(id)!.tags;
    expect(tags(1)).toEqual(['large']);
    expect(tags(2)).toEqual(['shield', 'shove', 'wall']);
    expect(tags(3)).toEqual(['brace']);
    expect(tags(4)).toEqual(['monster', 'pounce']);
    expect(tags(5)).toEqual(['monster']);
    expect(attackTags(b.unit(3)!, UNIT_DEFS.polearm.melee)).toEqual(['antiLarge']);
    expect(attackTags(b.unit(6)!, UNIT_DEFS.greatsword.melee)).toEqual(['breach']);
    expect(UNIT_DEFS.polearm.melee.counter).toBeDefined();
  });
});

describe('破陣', () => {
  it('被大劍士打中的長柄手，迎擊和反大型失效 6 秒；到期後恢復', () => {
    const b = fight([swordsman(1, 10), dummy(2, 11.3, 'polearm')]);
    // 最後一次被破陣打中的那一拍
    let applied = -1;
    const events: SimEvent[] = [];
    for (let i = 0; i < 120; i++) {
      const step = b.step();
      events.push(...step);
      if (step.some((e) => e.type === 'effectApplied' && e.unitId === 2)) applied = b.tick;
    }
    expect(events.some((e) => e.type === 'effectApplied' && e.unitId === 2 && e.sourceId === 1 && e.source === 'breach')).toBe(true);
    const target = b.unit(2)!;
    expect(hasTag(target, 'brace')).toBe(false);
    expect(attackTags(target, target.def.melee)).toEqual([]);
    // 卡片和說明上仍列出，標成失效
    const chips = tagChips(target, b.tick);
    expect(chips.find((c) => c.id === 'brace')).toMatchObject({ suppressed: true });
    expect(chips.find((c) => c.id === 'antiLarge')).toMatchObject({ suppressed: true });
    const until = Math.max(...target.effects.map((e) => e.until));
    expect(until - applied).toBe(Math.round(BREACH.seconds * TICK_RATE) - 1);
  });

  it('壓制到期時發出事件，標籤恢復', () => {
    const b = fight([custom(1, 10, 'player', 'polearm', { maxHp: 1e9 }), dummy(9, 60, 'grunt')]);
    const u = b.unit(1) as UnitState;
    applyOnHit(u, BREACH, b.tick);
    expect(hasTag(u, 'brace')).toBe(false);
    const events = run(b, Math.round(BREACH.seconds * TICK_RATE) + 2);
    expect(events.some((e) => e.type === 'effectEnded' && e.unitId === 1 && e.source === 'breach')).toBe(true);
    expect(hasTag(u, 'brace')).toBe(true);
    expect(attackTags(u, u.def.melee)).toEqual(['antiLarge']);
  });

  it('再被打中時重新計時，不疊加', () => {
    const b = fight([custom(1, 10, 'player', 'polearm', { maxHp: 1e9 }), dummy(9, 60, 'grunt')]);
    const u = b.unit(1) as UnitState;
    applyOnHit(u, BREACH, 0);
    applyOnHit(u, BREACH, 30);
    expect(u.effects.filter((e) => e.source === 'breach')).toHaveLength(1);
    expect(u.effects[0]!.until).toBe(30 + Math.round(BREACH.seconds * TICK_RATE));
  });

  it('被盾牌擋下也算打中；揮空不算', () => {
    const shield = { ...UNIT_DEFS.guard.shield!, melee: 1, busy: { melee: 1, projectile: 1 } };
    const blocked = fight([swordsman(1, 10), dummy(2, 11.3, 'guard', { shield })]);
    const events = run(blocked, 120);
    expect(events.some((e) => e.type === 'blocked' && e.sourceId === 1)).toBe(true);
    expect(events.some((e) => e.type === 'damage' && e.sourceId === 1)).toBe(false);
    expect(blocked.unit(2)!.effects.some((e) => e.source === 'breach')).toBe(true);

    // 命中率有下限，所以只看第一刀：揮空時不掛上效果
    const missed = fight([swordsman(1, 10, -5), dummy(2, 11.3, 'polearm')]);
    let first: SimEvent | undefined;
    for (let i = 0; i < 120 && !first; i++) first = missed.step().find((e) => (e.type === 'miss' || e.type === 'damage' || e.type === 'blocked') && e.sourceId === 1);
    expect(first?.type).toBe('miss');
    missed.step();
    expect(missed.unit(2)!.effects).toHaveLength(0);
  });

  it('被破陣壓制的長柄手，敵人衝過來也不會迎擊；沒被壓制時會', () => {
    const counters = (breached: boolean): boolean => {
      const runner = custom(2, 20, 'enemy', 'skirmisher', { maxHp: 1e9, melee: { ...UNIT_DEFS.skirmisher.melee, reach: -10 } }, Math.PI);
      const b = fight([custom(1, 10, 'player', 'polearm', { maxHp: 1e9 }), runner]);
      if (breached) applyOnHit(b.unit(1) as UnitState, { ...BREACH, seconds: 60 }, 0);
      b.enqueue({ type: 'move', team: 'enemy', unitIds: [2], point: { x: 11.5, y: 10 }, facing: null, formation: 'line', width: null });
      let counter = false;
      run(b, 300, () => (counter ||= b.unit(1)!.action?.counter === true));
      return counter;
    };
    expect(counters(false)).toBe(true);
    expect(counters(true)).toBe(false);
  });

  it('被破陣壓制的長柄手打巨人時，沒有反大型的加成', () => {
    const hit = (breached: boolean): number => {
      const melee = { ...UNIT_DEFS.polearm.melee, accuracy: 5, damage: [20, 20] as const, reach: 1 };
      const b = fight([custom(1, 10, 'player', 'polearm', { melee }), { ...dummy(2, 11.5, 'giant'), facing: Math.PI }]);
      if (breached) applyOnHit(b.unit(1) as UnitState, { ...BREACH, seconds: 60 }, 0);
      const damage = run(b, 60).find((e) => e.type === 'damage' && e.sourceId === 1);
      return damage?.type === 'damage' ? damage.amount : -1;
    };
    expect(hit(false)).toBe(35);
    expect(hit(true)).toBe(20);
  });

  it('大劍士的橫掃打到的人都會被破陣', () => {
    const b = fight([swordsman(1, 10), dummy(2, 11.3, 'polearm'), { ...dummy(3, 11.2, 'polearm'), pos: { x: 11.2, y: 10.7 } }]);
    run(b, 120);
    expect(b.unit(2)!.effects.some((e) => e.source === 'breach')).toBe(true);
    expect(b.unit(3)!.effects.some((e) => e.source === 'breach')).toBe(true);
  });
});

describe('閃躲', () => {
  it('輕裝手有閃躲標籤；被箭碰到時有機率閃過，閃過的箭繼續飛，可能打到後面的人', () => {
    const archer = custom(1, 10, 'player', 'archer', { maxHp: 1e9, ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0.004 } });
    const b = fight([archer, dummy(2, 22, 'skirmisher'), dummy(3, 23.2, 'grunt')]);
    expect(b.unit(2)!.tags).toContain('evade');
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 2 });
    const events = run(b, 3000);
    const dodged = events.filter((e) => e.type === 'dodged' && e.targetId === 2).length;
    const hit = events.filter((e) => e.type === 'damage' && e.targetId === 2).length;
    const behind = events.filter((e) => e.type === 'damage' && e.targetId === 3).length;
    expect(dodged + hit).toBeGreaterThan(20);
    const rate = dodged / (dodged + hit);
    expect(rate).toBeGreaterThan(0.15);
    expect(rate).toBeLessThan(0.5);
    expect(behind).toBeGreaterThan(0);
  });

  it('閃躲對齊盾牌：忙碌時機率乘上折扣；背後射來的箭閃不了', () => {
    const e = UNIT_DEFS.skirmisher.evade!;
    expect(evadeChance(e, false)).toBe(e.projectile);
    expect(evadeChance(e, true)).toBeCloseTo(e.projectile * e.busy);
    const archer = custom(1, 10, 'player', 'archer', { maxHp: 1e9, ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0.004 } });
    const b = fight([archer, { ...dummy(2, 22, 'skirmisher'), facing: 0 }]);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 2 });
    const events = run(b, 1500);
    expect(events.filter((x) => x.type === 'damage' && x.targetId === 2).length).toBeGreaterThan(5);
    expect(events.some((x) => x.type === 'dodged')).toBe(false);
  });

  it('沒有閃躲標籤的人不會閃', () => {
    const archer = custom(1, 10, 'player', 'archer', { maxHp: 1e9, ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0.004 } });
    const b = fight([archer, dummy(2, 22, 'grunt')]);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 2 });
    expect(run(b, 1500).some((e) => e.type === 'dodged')).toBe(false);
  });
});
