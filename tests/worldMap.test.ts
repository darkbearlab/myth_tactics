import { describe, expect, it } from 'vitest';
import { CHAINS, WORLD_NODES, WORLD_RULES } from '../src/roster/data/worldMap';
import type { WorldState } from '../src/roster/worldMap';
import {
  arrive,
  blockedReason,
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
    w = arrive(w, planTrip(w, 'village', 0)!);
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

  it('霧心不能進入；聲望不夠的路不能走', () => {
    const w = newWorld(1);
    expect(blockedReason(w, road('market', 'oldWood'), 99)).toBe('fogHeart');
    const gate = road('capital', 'woods');
    expect(blockedReason(w, gate, 0)).toBe('renown');
    expect(blockedReason(w, gate, gate.renown!)).toBeNull();
    expect(planTrip(w, 'woods', 0)).toBeNull();
  });

  it('遭遇戰由種子決定，出發前就算好，而且在路程之內', () => {
    const w = newWorld(5);
    const a = planTrip(w, 'cross', 0)!;
    expect(planTrip(w, 'cross', 0)).toEqual(a);
    if (a.encounterDay !== null) {
      expect(a.encounterDay).toBeGreaterThanOrEqual(1);
      expect(a.encounterDay).toBeLessThanOrEqual(a.days);
    }
    // 很多種子裡，總有遇到和沒遇到的
    const met = Array.from({ length: 60 }, (_, i) => planTrip(newWorld(i), 'southFord', 0)!.encounterDay !== null);
    expect(met).toContain(true);
    expect(met).toContain(false);
  });

  it('遭遇戰打輸退回出發點，天數照樣花掉', () => {
    const w = newWorld(1);
    const trip = { ...planTrip(w, 'cross', 0)!, encounterDay: 1 };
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
    const heard = arrive({ ...w, at: 'cross' }, planTrip({ ...w, at: 'cross' }, 'capital', 0)!);
    expect(heard.rumors.ferry?.day).toBe(heard.day);
    expect(['early', 'urgent', 'late']).toContain(heard.rumors.ferry?.news);
  });

  it(`第 ${WORLD_RULES.lastDay} 天過完就結束，不能再走`, () => {
    const w: WorldState = { ...newWorld(1), day: WORLD_RULES.lastDay + 1 };
    expect(ended(w)).toBe(true);
    expect(planTrip(w, 'village', 0)).toBeNull();
  });
});
