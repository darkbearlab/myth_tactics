import { describe, expect, it } from 'vitest';
import { createSetupBattle } from '../src/app/levelBattle';
import { setups } from '../src/app/warbandFlow';
import { LINEUP } from '../src/roster/data/lineup';
import { fieldedCount, heroesForHire, hireHero, hireSoldier, newLineup } from '../src/roster/lineup';
import { assign, everyone, makeCaptain } from '../src/roster/warband';
import { Battle } from '../src/sim/battle';
import { BANDIT_RULES, ENCOUNTER_IDS, ENCOUNTER_LAYOUTS, ESCORT_RULES, banditCount, banditSquads } from '../src/sim/data/encounters';
import { ENCOUNTERS, banditLevel } from '../src/sim/data/levels';
import { UNIT_DEFS } from '../src/sim/data/units';
import { Objectives } from '../src/sim/objectives';
import { parseMap } from '../src/sim/terrain/mapData';
import type { UnitState } from '../src/sim/unit';
import { ground, unit } from './helpers';

describe('遭遇戰的關卡（SPEC §24）', () => {
  it('七張地圖都讀得進來，大小和關卡資料相同', () => {
    for (const id of ENCOUNTER_IDS) {
      const map = parseMap(ENCOUNTERS[id].map);
      expect(map.width).toBe(ENCOUNTER_LAYOUTS[id].width);
      expect(map.height).toBe(ENCOUNTER_LAYOUTS[id].height);
    }
  });

  it('用預設的測試陣容和大一點的陣容（5 組加 2 名同行者）打每一場 40 秒不會出錯', () => {
    let big = newLineup();
    for (const h of ['hunter', 'sun', 'pure', 'elder', 'herbalist', 'maiden'] as const) big = hireHero(big, h)!;
    for (const s of big.reserve.filter((x) => x.hero)) big = makeCaptain(big, s.id);
    for (let i = 0; i < 20; i++) big = hireSoldier(big, i % 2 === 0 ? 'guard' : 'archer')!;
    for (const [i, s] of big.reserve.entries()) big = assign(big, s.id, i % big.bands.length);
    expect(big.bands).toHaveLength(5);
    expect(big.reserve).toHaveLength(0);
    for (const lineup of [newLineup(), big]) runAll(setups(lineup));
  });

  const runAll = (bands: ReturnType<typeof setups>): void => {
    for (const id of ENCOUNTER_IDS) {
      const level = id === 'bandits' ? banditLevel(6) : ENCOUNTERS[id];
      let created;
      try {
        created = createSetupBattle(level, bands, 7);
      } catch (e) {
        throw new Error(`${id}：${(e as Error).message}`);
      }
      const { battle } = created;
      for (let i = 0; i < 30 * 40 && !battle.outcome; i++) battle.step();
      expect(battle.everyone.some((u) => u.team === 'player' && u.status === 'active')).toBe(true);
    }
  };

  it('護送：平民一開始就出現，跟著第 1 組，帶著平民標籤', () => {
    const { battle } = createSetupBattle(ENCOUNTERS.escort, setups(newLineup()), 3);
    battle.step();
    battle.step();
    const civilians = battle.units.filter((u) => u.label === ESCORT_RULES.label);
    expect(civilians).toHaveLength(ESCORT_RULES.count);
    for (const c of civilians) {
      expect(c.band).toBe(1);
      expect(c.def.tags).toContain('bait');
    }
  });

  it('每組各自的起點：夜襲的四組站在不同的位置', () => {
    const w = newLineup();
    const four = [w.bands[0]!, w.bands[0]!, w.bands[0]!, w.bands[0]!];
    const { battle } = createSetupBattle(ENCOUNTERS.night, setups({ ...w, bands: four }), 1);
    const spots = ENCOUNTER_LAYOUTS.night.start.spots!;
    for (let b = 1; b <= 4; b++) {
      const captain = battle.units.find((u) => u.band === b && u.captain)!;
      const spot = spots[b - 1]!;
      expect(Math.hypot(captain.pos.x - spot.x, captain.pos.y - spot.y)).toBeLessThan(4);
    }
  });
});

describe('盜賊的人數（SPEC §24.1）', () => {
  it('上場人數的 0.6～1.0 倍，至少 4 人', () => {
    expect(banditCount(10, 0)).toBe(6);
    expect(banditCount(10, 1)).toBe(10);
    expect(banditCount(3, 0.5)).toBe(BANDIT_RULES.minimum);
    expect(banditCount(20, 0.5)).toBe(16);
  });

  it('分隊的總人數等於盜賊人數，弓手都在山脊上，打倒全部才結束', () => {
    for (const n of [4, 7, 12, 19]) {
      const squads = banditSquads(n);
      const total = squads.reduce((sum, s) => sum + Object.values(s.kinds).reduce((a, b) => a + (b ?? 0), 0), 0);
      expect(total).toBe(n);
      for (const s of squads) if (s.id !== 'ridgeArchers') expect(s.kinds.archer ?? 0).toBe(0);
      const level = banditLevel(n);
      expect(level.objectives).toEqual([{ type: 'defeat', squads: squads.map((s) => s.id) }]);
    }
  });
});

describe('護送目標（SPEC §24）', () => {
  const def = { type: 'escort' as const, label: 'civilian', zone: { center: { x: 50, y: 0 }, radius: 5 }, need: 2 };
  const person = (x: number, label = 'civilian'): UnitState => ({ team: 'player', label, pos: { x, y: 0 } }) as unknown as UnitState;
  const world = (active: UnitState[]) => ({ active, squads: [], isAlive: () => true, emit: () => {} });

  it('平民出現前不算失敗；夠多的平民走進區域就完成', () => {
    const o = new Objectives([def]);
    o.update(world([]));
    expect(o.failed([])).toBe(false);
    const people = [person(0), person(1), person(2)];
    o.update(world(people));
    expect(o.complete).toBe(false);
    o.update(world([person(50), person(51), person(2)]));
    expect(o.complete).toBe(true);
  });

  it('出現過以後，活著的平民少於需要的人數就失敗；其他人不算', () => {
    const o = new Objectives([def]);
    o.update(world([person(0), person(1), person(2)]));
    o.update(world([person(0), person(5, 'guard')]));
    expect(o.failed([])).toBe(true);
  });
});

describe('怪物優先追平民（SPEC §24）', () => {
  it('平民比盾衛遠一點時，怪物還是先追平民', () => {
    const bait = { ...unit(3, 13.5, 10, 'militia', 'player', 0), def: { ...UNIT_DEFS.militia, tags: ['bait' as const] } };
    const b = new Battle({ seed: 1, terrain: ground(40, 20), obstacles: [], spawns: [unit(1, 10, 10, 'grunt', 'enemy', 0), unit(2, 12, 10, 'guard', 'player', Math.PI), bait], squads: [], combat: true });
    for (let i = 0; i < 20; i++) b.step();
    expect(b.unit(1)!.foe).toBe(3);
  });

  it('沒有平民標籤時追最近的人', () => {
    const b = new Battle({ seed: 1, terrain: ground(40, 20), obstacles: [], spawns: [unit(1, 10, 10, 'grunt', 'enemy', 0), unit(2, 12, 10, 'guard', 'player', Math.PI), unit(3, 13.5, 10, 'militia', 'player', 0)], squads: [], combat: true });
    for (let i = 0; i < 20; i++) b.step();
    expect(b.unit(1)!.foe).toBe(2);
  });
});

describe('測試陣容（SPEC §24.2）', () => {
  it('新的陣容是戰役開局的隊伍加上測試用的錢', () => {
    const w = newLineup();
    expect(w.purse).toEqual(LINEUP.purse);
    expect(w.bands).toHaveLength(1);
    expect(fieldedCount(w)).toBe(5);
  });

  it('照價錢買小兵，沒有數量上限；錢不夠就買不了', () => {
    let w = newLineup();
    for (let i = 0; i < 5; i++) w = hireSoldier(w, 'greatsword')!;
    expect(w.reserve.filter((s) => s.kind === 'greatsword')).toHaveLength(5);
    expect(w.purse.gold).toBe(LINEUP.purse.gold - 5 * 70);
    expect(hireSoldier({ ...w, purse: { gold: 0, renown: 0 } }, 'militia')).toBeNull();
    // 怪物不是酒館賣的
    expect(hireSoldier(w, 'grunt')).toBeNull();
  });

  it('騎士和隨行人員只能請一次：騎士進預備隊、隨行人員進同行者', () => {
    let w = newLineup();
    expect(heroesForHire(w)).not.toContain('champion');
    w = hireHero(w, 'hunter')!;
    w = hireHero(w, 'herbalist')!;
    expect(w.reserve.some((s) => s.hero === 'hunter')).toBe(true);
    expect(w.companions.some((s) => s.hero === 'herbalist')).toBe(true);
    expect(hireHero(w, 'hunter')).toBeNull();
    expect(w.purse.renown).toBe(LINEUP.purse.renown - LINEUP.knightRenown - LINEUP.companionRenown);
    expect(everyone(w).filter((s) => s.hero === 'hunter')).toHaveLength(1);
  });
});
