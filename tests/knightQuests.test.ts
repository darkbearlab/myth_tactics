import { describe, expect, it } from 'vitest';
import { KNIGHT_QUESTS, TOWNS, WORLD_NODES, WORLD_ROADS, WORLD_RULES, CHAINS } from '../src/roster/data/worldMap';
import { HEROES } from '../src/roster/data/heroes';
import { completeStep, hearQuests, newQuests, questAt, questDef, tickQuests } from '../src/roster/knightQuests';
import { finishQuestStep, newWorld, questHere, wait } from '../src/roster/worldMap';
import type { WorldState } from '../src/roster/worldMap';

const def = questDef('youthHunt');
const neighbors = (id: string): string[] => WORLD_ROADS.filter((r) => r.a === id || r.b === id).map((r) => (r.a === id ? r.b : r.a));

/** 把玩家直接放到這一步的地點和開放的那一天 */
const meet = (w: WorldState): WorldState => {
  const q = w.quests.youthHunt;
  return { ...w, at: q.node, day: Math.max(w.day, q.opens) };
};

describe('騎士的系列任務（SPEC §23.8）', () => {
  it('資料：每一步的地點都是沒有其他事件的中途地點，加入的是騎士', () => {
    const busy = new Set(WORLD_NODES.filter((n) => n.blocked || n.tags?.some((t) => CHAINS.some((c) => c.site === t))).map((n) => n.id));
    const towns = new Set<string>(TOWNS.map((t) => t.id));
    for (const q of KNIGHT_QUESTS) {
      expect(HEROES[q.hero].role).toBe('captain');
      expect(q.steps.length).toBeGreaterThan(1);
      for (const s of q.steps) for (const site of s.sites) expect(busy.has(site) || towns.has(site)).toBe(false);
    }
  });

  it('同一個種子，第一步放在同樣的地點和天數；開放天數照資料', () => {
    expect(newQuests(7, 1)).toEqual(newQuests(7, 1));
    const q = newQuests(7, 1).youthHunt;
    const first = def.steps[0]!;
    expect(first.sites).toContain(q.node);
    expect(q.opens).toBeGreaterThanOrEqual(1 + first.after[0]);
    expect(q.opens).toBeLessThanOrEqual(1 + first.after[1]);
    expect(q.closes - q.opens).toBe(first.open);
    expect(q.known).toBe(false);
  });

  it('只有在開放的天數、在那個地點才遇得到', () => {
    const qs = newQuests(3, 1);
    const q = qs.youthHunt;
    expect(questAt(qs, q.node, q.opens - 1)).toBeNull();
    expect(questAt(qs, q.node, q.opens)).toBe('youthHunt');
    expect(questAt(qs, q.node, q.closes - 1)).toBe('youthHunt');
    expect(questAt(qs, q.node, q.closes)).toBeNull();
    const other = WORLD_NODES.find((n) => n.id !== q.node)!.id;
    expect(questAt(qs, other, q.opens)).toBeNull();
  });

  it('第一步開放後，在附近才聽得到消息', () => {
    const qs = newQuests(3, 1);
    const q = qs.youthHunt;
    expect(hearQuests(qs, new Set([q.node]), q.opens - 1).youthHunt.known).toBe(false);
    expect(hearQuests(qs, new Set(['northTown']), q.opens).youthHunt.known).toBe(q.node === 'northTown');
    expect(hearQuests(qs, new Set([q.node]), q.opens).youthHunt.known).toBe(true);
  });

  it('打完一步：下一步換到另一個地點（不是相鄰的），隔幾天才開放，而且玩家知道在哪裡', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const qs = newQuests(seed, 1);
      const q = qs.youthHunt;
      const next = completeStep(seed, q.opens, qs, 'youthHunt').youthHunt;
      const step = def.steps[1]!;
      expect(next.step).toBe(1);
      expect(next.node).not.toBe(q.node);
      const far = step.sites.filter((s) => s !== q.node && !neighbors(q.node).includes(s));
      if (far.length > 0) expect(neighbors(q.node)).not.toContain(next.node);
      expect(next.opens - q.opens).toBeGreaterThanOrEqual(step.after[0]);
      expect(next.opens - q.opens).toBeLessThanOrEqual(step.after[1]);
      expect(next.known).toBe(true);
    }
  });

  it('錯過一步：延後幾天，從備用地點重挑；錯過太多次，騎士永遠不會加入', () => {
    const qs = newQuests(5, 1);
    const q = qs.youthHunt;
    const once = tickQuests(5, q.closes, qs).youthHunt;
    expect(once.status).toBe('open');
    expect(once.misses).toBe(1);
    expect(once.moved).toBe(true);
    expect(once.node).not.toBe(q.node);
    expect(def.steps[0]!.sites).toContain(once.node);
    expect(once.opens).toBe(q.closes + def.retry);
    // 一口氣過了很久：每次錯過都算，超過容許的次數就失去這位騎士
    const gone = tickQuests(5, 999, qs).youthHunt;
    expect(gone.status).toBe('lost');
    expect(gone.misses).toBe(def.patience + 1);
  });

  it('在世界地圖上走完三步：騎士正式加入；早到可以在原地等', () => {
    let w = newWorld(11);
    expect(questHere(w)).toBeNull();
    for (let i = 0; i < def.steps.length; i++) {
      const q = w.quests.youthHunt;
      // 早到：等到約好的那一天
      w = { ...w, at: q.node };
      if (w.day < q.opens) w = wait(w, q.opens - w.day);
      expect(w.day).toBeGreaterThanOrEqual(q.opens);
      expect(questHere(w)).toBe('youthHunt');
      w = finishQuestStep(w, 'youthHunt');
    }
    expect(w.quests.youthHunt.status).toBe('joined');
    expect(questHere(meet(w))).toBeNull();
  });

  it('五十天內走得完：每一步一開放就去，最晚的一步也在最後一天之前出現', () => {
    const latest = def.steps.reduce<number>((d, s) => d + s.after[1], WORLD_RULES.startDay);
    expect(latest).toBeLessThan(WORLD_RULES.lastDay);
  });
});
