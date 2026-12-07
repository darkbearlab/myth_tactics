import { describe, expect, it } from 'vitest';
import { KNIGHT_QUESTS, TOWNS, WORLD_NODES, WORLD_ROADS, WORLD_RULES, CHAINS } from '../src/roster/data/worldMap';
import { HEROES } from '../src/roster/data/heroes';
import { completeStep, hearQuests, hearTown, hintOf, newQuests, questAt, questDef, roadQuests, tickQuests, townNews } from '../src/roster/knightQuests';
import type { QuestWorld } from '../src/roster/knightQuests';
import { WORLD_TEXT } from '../src/ui/worldText';
import { finishQuestStep, hearTavern, newWorld, planTrip, questHere, retake, roadsAt, otherEnd, tavernNews, wait } from '../src/roster/worldMap';
import type { WorldState } from '../src/roster/worldMap';

const def = questDef('youthHunt');
/** 還沒收復任何城鎮 */
const NONE: QuestWorld = { retaken: [] };
const neighbors = (id: string): string[] => WORLD_ROADS.filter((r) => r.a === id || r.b === id).map((r) => (r.a === id ? r.b : r.a));

/** 把玩家直接放到這一步的地點和開放的那一天 */
const meet = (w: WorldState): WorldState => {
  const q = w.quests.youthHunt;
  return { ...w, at: q.node, day: Math.max(w.day, q.opens) };
};

describe('騎士的系列任務（SPEC §23.8）', () => {
  it('資料：每一步的地點都是沒有其他事件的中途地點；加入的第一個人是騎士，後面可以帶同行者（白帆之槍）', () => {
    const busy = new Set(WORLD_NODES.filter((n) => n.blocked || n.tags?.some((t) => CHAINS.some((c) => c.site === t))).map((n) => n.id));
    const towns = new Set<string>(TOWNS.map((t) => t.id));
    for (const q of KNIGHT_QUESTS) {
      const heroes = q.joins.flatMap((j) => ('hero' in j ? [j.hero] : []));
      expect(heroes.length).toBeGreaterThan(0);
      expect(HEROES[heroes[0]!].role).toBe('captain');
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
      const next = completeStep(seed, q.opens, qs, 'youthHunt', NONE).youthHunt;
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
    const once = tickQuests(5, q.closes, qs, NONE).youthHunt;
    expect(once.status).toBe('open');
    expect(once.misses).toBe(1);
    expect(once.moved).toBe(true);
    expect(once.node).not.toBe(q.node);
    expect(def.steps[0]!.sites).toContain(once.node);
    expect(once.opens).toBe(q.closes + def.retry);
    // 一口氣過了很久：每次錯過都算，超過容許的次數就失去這位騎士
    const gone = tickQuests(5, 999, qs, NONE).youthHunt;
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
    for (const q of KNIGHT_QUESTS) {
      const latest = q.steps.reduce<number>((d, s) => d + s.after[1], WORLD_RULES.startDay);
      expect(latest).toBeLessThan(WORLD_RULES.lastDay);
    }
  });

  describe('日盛騎士：酒館的傳聞、沒有提示的一步、錯過就失去他', () => {
    const sun = questDef('sunGraves');
    /** 把第一步和第二步直接打完，停在第三步 */
    const toStep = (seed: number, n: number) => {
      let qs = newQuests(seed, 1);
      for (let i = 0; i < n; i++) qs = completeStep(seed, qs.sunGraves.opens, qs, 'sunGraves', NONE);
      return qs;
    };

    it('第一步只在酒館聽得到：在附近聽不到；開放後任何收復的城鎮都聽得到', () => {
      const qs = newQuests(4, 1);
      const q = qs.sunGraves;
      expect(hintOf(sun, 0)).toBe('town');
      expect(hearQuests(qs, new Set([q.node]), q.opens).sunGraves.known).toBe(false);
      expect(townNews(qs, q.opens - 1)).not.toContain('sunGraves');
      expect(townNews(qs, q.opens)).toContain('sunGraves');
      const heard = hearTown(qs, q.opens);
      expect(heard.sunGraves.known).toBe(true);
      expect(townNews(heard, q.opens)).not.toContain('sunGraves');
    });

    it('世界地圖：酒館有新傳聞（紅點）；陷落的城鎮聽不到，收復的城鎮進城就聽到', () => {
      let w = newWorld(4);
      w = { ...w, day: w.quests.sunGraves.opens, at: 'market' };
      expect(tavernNews(w)).toContain('sunGraves');
      expect(hearTavern(w).quests.sunGraves.known).toBe(false);
      w = hearTavern(retake(w, 'market'));
      expect(w.quests.sunGraves.known).toBe(true);
      expect(tavernNews(w)).not.toContain('sunGraves');
    });

    it('第二步也是酒館的傳聞；第三步沒有提示，放在第二步的地點兩步以內', () => {
      for (let seed = 1; seed <= 30; seed++) {
        const two = toStep(seed, 1).sunGraves;
        expect(two.known).toBe(false);
        const three = toStep(seed, 2).sunGraves;
        expect(three.step).toBe(2);
        expect(three.known).toBe(false);
        const near = new Set([...neighbors(two.node), ...neighbors(two.node).flatMap(neighbors)]);
        expect(near.has(three.node)).toBe(true);
        expect(three.node).not.toBe(two.node);
      }
    });

    it('第三步錯過一次就永遠失去他（重傷沒人救）；第一步錯過還會延後', () => {
      const qs = toStep(9, 2);
      expect(tickQuests(9, qs.sunGraves.closes, qs, NONE).sunGraves.status).toBe('lost');
      const first = newQuests(9, 1);
      expect(tickQuests(9, first.sunGraves.closes, first, NONE).sunGraves.status).toBe('open');
    });
  });

  describe('凱和老騎士：收復城鎮後才開始、沒有戰鬥的一步、路上遇到、回到同一座城鎮', () => {
    const kay = questDef('kayEctor');
    const town: QuestWorld = { retaken: ['market'] };

    it('還沒收復城鎮時不會開始；收復一座後，第一步放在收復的城鎮，只在酒館聽得到', () => {
      const qs = newQuests(6, 1);
      expect(qs.kayEctor.status).toBe('dormant');
      expect(tickQuests(6, 20, qs, NONE).kayEctor.status).toBe('dormant');
      const on = tickQuests(6, 20, qs, town).kayEctor;
      expect(on.status).toBe('open');
      expect(on.node).toBe('market');
      expect(on.opens - 20).toBeGreaterThanOrEqual(kay.steps[0]!.after[0]);
      expect(on.opens - 20).toBeLessThanOrEqual(kay.steps[0]!.after[1]);
      expect(hintOf(kay, 0)).toBe('town');
      expect(kay.steps[0]!.battle).toBe(false);
    });

    it('世界地圖：收復城鎮就開始，凱在那座城鎮的酒館', () => {
      let w = newWorld(6);
      expect(w.quests.kayEctor.status).toBe('dormant');
      w = retake({ ...w, at: 'market' }, 'market');
      expect(w.quests.kayEctor.status).toBe('open');
      w = { ...w, day: w.quests.kayEctor.opens };
      expect(tavernNews(w)).toContain('kayEctor');
      expect(questHere(w)).toBe('kayEctor');
    });

    /** 開始並完成第一步，停在路上的第二步 */
    const onRoad = (seed: number) => {
      const qs = tickQuests(seed, 10, newQuests(seed, 1), town);
      return completeStep(seed, qs.kayEctor.opens, qs, 'kayEctor', town);
    };

    it('第二步在路上：不在任何地點等，走的路靠近凱的城鎮時優先遇到', () => {
      const qs = onRoad(3);
      const q = qs.kayEctor;
      expect(q.step).toBe(1);
      expect(q.node).toBe('market');
      expect(q.known).toBe(false);
      expect(hintOf(kay, 1)).toBe('road');
      for (const n of WORLD_NODES) expect(questAt(qs, n.id, q.opens)).not.toBe('kayEctor');
      const road = roadsAt('market')[0]!;
      expect(roadQuests(qs, q.opens, [road.a, road.b]).near).toEqual(['kayEctor']);
      expect(roadQuests(qs, q.opens - 1, [road.a, road.b]).near).toEqual([]);
    });

    it('世界地圖：故事的骰子中了，靠近凱的城鎮的路一定是老騎士；遠的路和平民的故事一起抽', () => {
      let near = 0;
      let far = 0;
      for (let seed = 1; seed <= 200; seed++) {
        let w = retake({ ...newWorld(seed), at: 'market' }, 'market');
        w = finishQuestStep({ ...w, day: w.quests.kayEctor.opens }, 'kayEctor');
        w = { ...w, day: w.quests.kayEctor.opens };
        for (const at of WORLD_NODES.map((n) => n.id)) {
          for (const r of roadsAt(at)) {
            const trip = planTrip({ ...w, at }, otherEnd(r, at));
            const e = trip?.encounter;
            if (!e || e.kind === 'hostile') continue;
            const close = roadQuests(w.quests, w.day + e.day - 1, [r.a, r.b]).near.length > 0;
            if (close) {
              expect(e.kind).toBe('quest');
              near++;
            } else if (e.kind === 'quest') far++;
          }
        }
      }
      expect(near).toBeGreaterThan(0);
      expect(far).toBeGreaterThan(0);
    });

    it('第三步回到同一座城鎮；打完父子倆和兩名民兵一起加入', () => {
      for (let seed = 1; seed <= 20; seed++) {
        let qs = onRoad(seed);
        qs = completeStep(seed, qs.kayEctor.opens, qs, 'kayEctor', town);
        expect(qs.kayEctor.step).toBe(2);
        expect(qs.kayEctor.node).toBe('market');
        qs = completeStep(seed, qs.kayEctor.opens, qs, 'kayEctor', town);
        expect(qs.kayEctor.status).toBe('joined');
      }
      expect(kay.joins).toEqual([{ hero: 'steward' }, { hero: 'elder' }, { kind: 'militia' }, { kind: 'militia' }]);
    });
  });

  describe('兩兄弟：收復兩座城鎮後才開始，酒館裡的弟弟、回到同一座城鎮', () => {
    const bro = questDef('brothers');
    const two: QuestWorld = { retaken: ['market', 'harbor'] };

    it('收復一座城鎮還不會開始；收復兩座後，第一步在收復的城鎮，沒有戰鬥', () => {
      const qs = newQuests(8, 1);
      expect(qs.brothers.status).toBe('dormant');
      expect(tickQuests(8, 20, qs, { retaken: ['market'] }).brothers.status).toBe('dormant');
      const on = tickQuests(8, 20, qs, two).brothers;
      expect(on.status).toBe('open');
      expect(two.retaken).toContain(on.node);
      expect(hintOf(bro, 0)).toBe('town');
      expect(bro.steps[0]!.battle).toBe(false);
    });

    it('第二步在別的中途地點，第三步回到第一步的城鎮；打完兩兄弟一起加入', () => {
      for (let seed = 1; seed <= 20; seed++) {
        let qs = tickQuests(seed, 20, newQuests(seed, 1), two);
        const town = qs.brothers.node;
        qs = completeStep(seed, qs.brothers.opens, qs, 'brothers', two);
        expect(bro.steps[1]!.sites).toContain(qs.brothers.node);
        expect(qs.brothers.known).toBe(true);
        qs = completeStep(seed, qs.brothers.opens, qs, 'brothers', two);
        expect(qs.brothers.node).toBe(town);
        qs = completeStep(seed, qs.brothers.opens, qs, 'brothers', two);
        expect(qs.brothers.status).toBe('joined');
      }
      expect(bro.joins).toEqual([{ hero: 'pure' }, { hero: 'hothead' }]);
    });
  });

  describe('崔斯坦：打敗失控的他 → 路上他來找我們（沒有戰鬥）→ 決戰，錯過就失去他', () => {
    const tri = questDef('tristan');

    it('第一步在附近聽到傳聞；第二步在路上，以第一步的地點為中心；第三步錯過就失去他', () => {
      expect(hintOf(tri, 0)).toBe('near');
      expect(hintOf(tri, 1)).toBe('road');
      expect(tri.steps[1]!.battle).toBe(false);
      for (let seed = 1; seed <= 20; seed++) {
        let qs = newQuests(seed, 1);
        const first = qs.tristan.node;
        qs = completeStep(seed, qs.tristan.opens, qs, 'tristan', NONE);
        expect(qs.tristan.node).toBe(first);
        qs = completeStep(seed, qs.tristan.opens, qs, 'tristan', NONE);
        expect(tri.steps[2]!.sites).toContain(qs.tristan.node);
        expect(qs.tristan.known).toBe(true);
        expect(tickQuests(seed, qs.tristan.closes, qs, NONE).tristan.status).toBe('lost');
      }
    });

    it('打完和白帆之槍一起加入：她是同行者，用長矛', () => {
      expect(tri.joins).toEqual([{ hero: 'hunter' }, { hero: 'sail' }]);
      expect(HEROES.sail.role).toBe('companion');
      expect(HEROES.sail.kind).toBe('polearm');
    });
  });

  describe('斷手騎士：湖邊 → 摩根在路上說出霧是梅林弄的（沒有戰鬥）→ 告訴到處打聽的他（沒有戰鬥）→ 路上一起打', () => {
    const mai = questDef('maimed');

    it('第一步一定在湖邊，錯過也還是在湖邊（他每天都去）', () => {
      for (let seed = 1; seed <= 20; seed++) {
        const qs = newQuests(seed, 1);
        expect(qs.maimed.node).toBe('lake');
        expect(tickQuests(seed, qs.maimed.closes, qs, NONE).maimed.node).toBe('lake');
      }
    });

    it('摩根在湖附近的路上；第三步靠附近的傳聞；最後一步在路上，有戰鬥', () => {
      expect([1, 2, 3].map((i) => hintOf(mai, i))).toEqual(['road', 'near', 'road']);
      expect(mai.steps[1]!.battle).toBe(false);
      expect(mai.steps[2]!.battle).toBe(false);
      expect(mai.steps[3]!.battle).toBeUndefined();
      for (let seed = 1; seed <= 20; seed++) {
        let qs = newQuests(seed, 1);
        qs = completeStep(seed, qs.maimed.opens, qs, 'maimed', NONE);
        expect(qs.maimed.node).toBe('lake');
        expect(roadQuests(qs, qs.maimed.opens, ['lake', 'hillTown']).near).toContain('maimed');
        qs = completeStep(seed, qs.maimed.opens, qs, 'maimed', NONE);
        expect(mai.steps[2]!.sites).toContain(qs.maimed.node);
        expect(qs.maimed.known).toBe(false);
        expect(hearQuests(qs, new Set([qs.maimed.node]), qs.maimed.opens).maimed.known).toBe(true);
        qs = completeStep(seed, qs.maimed.opens, qs, 'maimed', NONE);
        expect(mai.steps[3]!.sites).toContain(qs.maimed.node);
        qs = completeStep(seed, qs.maimed.opens, qs, 'maimed', NONE);
        expect(qs.maimed.status).toBe('joined');
      }
      expect(mai.joins).toEqual([{ hero: 'witness' }]);
    });
  });

  it('文字：每一步都有標題和結果；靠傳聞的步驟都有傳聞的文字', () => {
    for (const d of KNIGHT_QUESTS) {
      const t = WORLD_TEXT.quests[d.id];
      expect(t.steps.length).toBe(d.steps.length);
      d.steps.forEach((_, i) => {
        const h = hintOf(d, i);
        if (h === 'near' || h === 'town') expect(t.steps[i]!.rumor).toBeDefined();
      });
    }
  });
});
