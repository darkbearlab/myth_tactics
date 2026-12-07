import { describe, expect, it } from 'vitest';
import { CHAINS, SPECIAL_CAPS, STORIES, TOWNS, WORLD_COMPANIONS, WORLD_NODES, WORLD_RULES } from '../src/roster/data/worldMap';
import { hire, newWarband, pay } from '../src/roster/warband';
import type { WorldState } from '../src/roster/worldMap';
import {
  arrive,
  baseDays,
  blockedReason,
  buyIntel,
  canImprove,
  companionsAt,
  hireSpecial,
  improveRoad,
  isRetaken,
  openRoad,
  retake,
  specialLeft,
  elderFate,
  ended,
  fogged,
  happeningAt,
  newWorld,
  phase,
  planTrip,
  refogAfter,
  resolve,
  retreat,
  roadBetween,
  roadDays,
} from '../src/roster/worldMap';

const road = (a: Parameters<typeof roadBetween>[0], b: Parameters<typeof roadBetween>[1]) => roadBetween(a, b)!;

describe('世界地圖原型（SPEC §23）', () => {
  it('同一個種子得到同樣的地點和時限；事件放在對的地點，時限只在容許範圍內移動', () => {
    expect(newWorld(42)).toEqual(newWorld(42));
    const w = newWorld(42);
    for (const c of CHAINS) {
      const p = w.placed[c.id];
      expect(WORLD_NODES.find((n) => n.id === p.node)!.tags).toContain(c.site);
      expect(Math.abs(p.appear - c.appear)).toBeLessThanOrEqual(c.jitter);
      if (c.expire !== null) expect(Math.abs(p.expire! - c.expire)).toBeLessThanOrEqual(c.jitter);
    }
  });

  it('不同的種子會把事件放到不同的地點（增加重玩度）', () => {
    const spots = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(Object.values(newWorld(i + 1).placed).map((p) => p.node))));
    expect(spots.size).toBeGreaterThan(1);
  });

  it('沒走過的路在霧裡，多花一天；走過後霧散開，太久沒人走又蓋回', () => {
    let w = newWorld(1);
    const r = road('capital', 'village');
    expect(fogged(w, r)).toBe(true);
    expect(roadDays(w, r)).toBe(r.days + WORLD_RULES.fogDays);
    w = arrive(w, planTrip(w, 'village')!);
    expect(fogged(w, r)).toBe(false);
    expect(roadDays(w, r)).toBe(r.days);
    const later: WorldState = { ...w, day: w.day + refogAfter(r, w.day) + 5 };
    expect(fogged(later, r)).toBe(true);
  });

  it('離霧心越近、越到後面，霧蓋回得越快', () => {
    const near = road('market', 'cross');
    const far = road('village', 'landing');
    expect(refogAfter(near, 1)).toBeLessThan(refogAfter(far, 1));
    expect(refogAfter(far, 16)).toBeLessThan(refogAfter(far, 1));
    expect(refogAfter(far, 400)).toBe(WORLD_RULES.refog.minDays);
  });

  it('霧心不能進入；要名聲的路花名聲打通後才能走，之後一直開著', () => {
    const w = newWorld(1);
    expect(blockedReason(w, road('market', 'oldWood'))).toBe('fogHeart');
    const gate = road('capital', 'woods');
    expect(blockedReason(w, gate)).toBe('renown');
    expect(planTrip(w, 'woods')).toBeNull();
    const open = openRoad(w, gate);
    expect(blockedReason(open, gate)).toBeNull();
    expect(planTrip(open, 'woods')).not.toBeNull();
  });

  it('遭遇戰由種子決定，出發前就算好，而且在路程之內', () => {
    const w = newWorld(5);
    const a = planTrip(w, 'cross')!;
    expect(planTrip(w, 'cross')).toEqual(a);
    if (a.encounter) {
      expect(a.encounter.day).toBeGreaterThanOrEqual(1);
      expect(a.encounter.day).toBeLessThanOrEqual(a.days);
    }
    // 很多種子裡，有沒遇到的、敵對的遭遇戰，也有平民的故事
    const met = Array.from({ length: 200 }, (_, i) => planTrip(newWorld(i), 'southFord')!.encounter?.kind ?? 'none');
    expect(met).toContain('none');
    expect(met).toContain('hostile');
    expect(met).toContain('story');
  });

  it('遭遇戰打輸退回出發點，天數照樣花掉', () => {
    const w = newWorld(1);
    const trip = { ...planTrip(w, 'cross')!, encounter: { day: 1, kind: 'hostile' as const } };
    const back = retreat(w, trip);
    expect(back.at).toBe('capital');
    expect(back.day).toBe(w.day + 1);
  });

  it('事件有時效：時限內是主要事件，過期換成另一件', () => {
    const w = newWorld(3);
    const manor = w.placed.manor;
    const during: WorldState = { ...w, day: manor.appear };
    expect(phase(during, 'manor')).toBe('active');
    expect(happeningAt(during, manor.node)?.event.battle).toBe('manor');
    const after: WorldState = { ...w, day: manor.expire! };
    expect(phase(after, 'manor')).toBe('late');
    expect(happeningAt(after, manor.node)).toMatchObject({ late: true, event: { battle: 'ruins' } });
    const before: WorldState = { ...w, day: manor.appear - 1 };
    if (manor.appear > WORLD_RULES.startDay) expect(happeningAt(before, manor.node)).toBeNull();
  });

  it('被別串的結果蓋掉：老騎士救到或死了，屠宰場的版本不同', () => {
    const w0 = newWorld(3);
    const butcher = w0.placed.butcher;
    const w: WorldState = { ...w0, day: butcher.appear };
    expect(happeningAt(w, butcher.node)?.variant).toBe(elderFate(w) === 'dead' ? 'fatherDead' : 'plain');
    const saved = resolve({ ...w, day: Math.min(butcher.appear, w.placed.manor.expire! - 1) }, 'manor', false, true);
    expect(elderFate(saved)).toBe('withUs');
    expect(happeningAt({ ...saved, day: butcher.appear }, butcher.node)?.variant).toBe('withFather');
    const lost: WorldState = { ...w, day: w.placed.manor.expire! };
    expect(elderFate(lost)).toBe('dead');
    if (phase(lost, 'butcher') === 'active') expect(happeningAt(lost, butcher.node)?.variant).toBe('fatherDead');
  });

  it('完成後不再發生', () => {
    const w = newWorld(3);
    const at: WorldState = { ...w, day: w.placed.ferry.appear };
    const done = resolve(at, 'ferry', false, true);
    expect(phase(done, 'ferry')).toBe('done');
    expect(happeningAt(done, w.placed.ferry.node)).toBeNull();
  });

  it('傳聞：在相鄰的地點才聽得到，而且記下是哪一天聽的', () => {
    // 找一個渡口在王都旁邊（南渡口）的種子
    const seed = Array.from({ length: 50 }, (_, i) => i).find((i) => newWorld(i).placed.ferry.node === 'southFord')!;
    const w: WorldState = { ...newWorld(seed), day: newWorld(seed).placed.ferry.appear };
    const heard = arrive({ ...w, at: 'cross' }, planTrip({ ...w, at: 'cross' }, 'capital')!);
    expect(heard.rumors.ferry?.day).toBe(heard.day);
    expect(['early', 'urgent', 'late']).toContain(heard.rumors.ferry?.news);
  });

  it(`第 ${WORLD_RULES.lastDay} 天過完就結束，不能再走`, () => {
    const w: WorldState = { ...newWorld(1), day: WORLD_RULES.lastDay + 1 };
    expect(ended(w)).toBe(true);
    expect(planTrip(w, 'village')).toBeNull();
  });

  it('城鎮一開始陷落，收復後一直是收復的', () => {
    const w = newWorld(1);
    expect(isRetaken(w, 'market')).toBe(false);
    const after = retake(w, 'market');
    expect(isRetaken(after, 'market')).toBe(true);
    expect(isRetaken(after, 'tollTown')).toBe(false);
  });

  it('平民的故事從資料裡挑，難易和有沒有戰鬥照資料', () => {
    const stories = Array.from({ length: 300 }, (_, i) => planTrip(newWorld(i), 'southFord')!.encounter).filter((e) => e?.kind === 'story');
    for (const e of stories) {
      if (e?.kind !== 'story') continue;
      const def = STORIES.find((d) => d.id === e.story)!;
      expect(e.difficulty).toBe(def.difficulty);
      expect(e.battle).toBe(def.battle);
    }
  });

  it('整修道路少走幾天，但不會少於最少天數', () => {
    let w = newWorld(1);
    const r = road('capital', 'southFord');
    const before = baseDays(w, r);
    w = improveRoad(w, r);
    expect(baseDays(w, r)).toBe(before - WORLD_RULES.roadWork.days);
    while (canImprove(w, r)) w = improveRoad(w, r);
    expect(baseDays(w, r)).toBe(WORLD_RULES.roadWork.minDays);
  });

  it('特殊兵種整場戰役有上限，買一個少一個', () => {
    let w = newWorld(1);
    const cap = SPECIAL_CAPS.grenadier!;
    expect(specialLeft(w, 'grenadier')).toBe(cap);
    for (let i = 0; i < cap; i++) w = hireSpecial(w, 'grenadier');
    expect(specialLeft(w, 'grenadier')).toBe(0);
    expect(specialLeft(w, 'guard')).toBe(0);
  });

  it('情報讓更遠的消息也聽得到', () => {
    // 找一個渡口在北渡口的種子：從王都走兩步到不了，從修道院兩步到得了
    const seed = Array.from({ length: 80 }, (_, i) => i).find((i) => newWorld(i).placed.ferry.node === 'northFord')!;
    const w0 = newWorld(seed);
    const w: WorldState = { ...w0, at: 'convent', day: w0.placed.ferry.appear, rumors: {} };
    expect(buyIntel(w).rumors.ferry).toBeDefined();
  });

  it('名聲和金幣是貨幣：付得起才扣，雇來的隨行人員進同行者，小兵進預備隊', () => {
    const w = newWarband();
    expect(pay(w, { gold: w.purse.gold + 1, renown: 0 })).toBeNull();
    expect(hire(w, { kind: 'maiden', hero: 'maiden' }, { gold: 0, renown: 1 })).toBeNull();
    const rich = { ...w, purse: { gold: 100, renown: 10 } };
    const a = hire(rich, { kind: 'maiden', hero: 'maiden' }, { gold: 0, renown: 6 })!;
    expect(a.purse.renown).toBe(4);
    expect(a.companions.map((c) => c.hero)).toContain('maiden');
    const b = hire(rich, { kind: 'grenadier' }, { gold: 60, renown: 0 })!;
    expect(b.purse.gold).toBe(40);
    expect(b.reserve.at(-1)?.kind).toBe('grenadier');
    expect(b.nextId).toBe(rich.nextId + 1);
  });

  it('七座城鎮都在地圖上，而且都有路可以走到', () => {
    expect(TOWNS).toHaveLength(7);
    for (const t of TOWNS) expect(WORLD_NODES.some((n) => n.id === t.id && !n.blocked)).toBe(true);
    const w = newWorld(1);
    for (const t of TOWNS) expect(blockedReason(w, roadBetween(t.id, roadsAtAny(t.id))!)).not.toBe('fogHeart');
  });

  it('隨行人員名單：每個人放在自己的候選城鎮之一，同一座城鎮查得到；湖的化身不在名單裡', () => {
    expect(WORLD_COMPANIONS.some((c) => c.hero === 'maiden')).toBe(false);
    for (let seed = 0; seed < 20; seed++) {
      const w = newWorld(seed);
      for (const c of WORLD_COMPANIONS) {
        const town = w.companionAt[c.hero]!;
        expect(c.towns).toContain(town);
        expect(companionsAt(w, town).map((o) => o.hero)).toContain(c.hero);
      }
    }
  });
});

/** 這座城鎮任一個能走的鄰居 */
function roadsAtAny(id: Parameters<typeof roadBetween>[0]): Parameters<typeof roadBetween>[0] {
  const w = newWorld(1);
  const n = WORLD_NODES.find((x) => !x.blocked && x.id !== id && roadBetween(id, x.id) && blockedReason(w, roadBetween(id, x.id)!) === null);
  return n!.id;
}
