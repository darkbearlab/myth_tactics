import { describe, expect, it } from 'vitest';
import { countKinds, createLevelBattle } from '../src/app/levelBattle';
import { RECRUITS } from '../src/roster/data/force';
import { deploy, standardCampaign } from '../src/roster/roster';
import type { LevelDef } from '../src/sim/data/levels';
import { LEVELS } from '../src/sim/data/levels';
import { MAX_BODY_RADIUS, SOLDIER_KINDS } from '../src/sim/data/units';
import type { Vec2 } from '../src/sim/math';
import { NavGrid } from '../src/sim/nav/grid';
import { findPathNow } from '../src/sim/nav/pathSearch';
import { Heightfield } from '../src/sim/terrain/heightfield';
import { parseMap } from '../src/sim/terrain/mapData';
import { Autopilot } from '../tools/autopilot';
import { checkBodies, dist } from './helpers';

function open(level: LevelDef): { grid: NavGrid; terrain: Heightfield } {
  const map = parseMap(level.map);
  const terrain = new Heightfield(map);
  return { terrain, grid: new NavGrid(terrain, map.obstacles, MAX_BODY_RADIUS) };
}

const foesOf = (level: LevelDef): number => level.enemies.reduce((n, e) => n + countKinds(e.kinds).length, 0);
const battleOf = (index: number, seed = 1) => createLevelBattle(LEVELS[index]!, deploy(standardCampaign(index)), seed);

/** 目標區域的中心；打倒指定部隊時是那些部隊的位置 */
const goalsOf = (level: LevelDef): Vec2[] =>
  level.objectives.flatMap((o) => {
    if (o.type === 'capture') return o.zones.map((z) => z.center);
    if (o.type === 'escape') return [o.zone.center];
    if (o.type === 'script') return [];
    if (o.type === 'escort') return [o.zone.center];
    if (o.type === 'protect') return [];
    return level.enemies.filter((e) => o.squads.includes(e.id)).map((e) => e.center);
  });

describe('五個關卡', () => {
  it('共有五關，代號不重複；敵軍逐關增加，人數一直多於我方', () => {
    expect(LEVELS.length).toBe(5);
    expect(RECRUITS.length).toBe(LEVELS.length);
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(5);
    const foes = LEVELS.map(foesOf);
    expect(foes).toEqual([36, 48, 60, 72, 90]);
    LEVELS.forEach((_, i) => expect(foes[i]!).toBeGreaterThan(standardCampaign(i).soldiers.length * 1.5));
    const last = new Set(LEVELS.flatMap((l) => l.enemies.flatMap((e) => countKinds(e.kinds))));
    // 封存的五關只用原本的七種士兵；怪物只出現在分組試驗（SPEC §4.4）
    expect(last).toEqual(new Set(SOLDIER_KINDS));
  });

  for (const [i, level] of LEVELS.entries()) {
    describe(`第 ${i + 1} 關 ${level.id}`, () => {
      it('地圖尺寸和設定相同；滿編時所有人都在能站的位置', () => {
        const { terrain } = open(level);
        expect([terrain.width, terrain.height]).toEqual([level.width, level.height]);
        const { battle } = battleOf(i);
        checkBodies(battle);
        expect(battle.units.filter((u) => u.team === 'player').length).toBe(standardCampaign(i).soldiers.length);
        expect(battle.units.filter((u) => u.team === 'enemy').length).toBe(foesOf(level));
      });

      it('敵人分散成小隊，都有警戒規則；開場時不會發現我方', () => {
        for (const e of level.enemies) {
          expect(countKinds(e.kinds).length, e.id).toBeLessThanOrEqual(11);
          expect(['camp', 'patrol']).toContain(e.mission.type);
          if (!('awareness' in e.mission)) continue;
          const route = e.mission.type === 'patrol' ? e.mission.route : [e.center];
          for (const p of route) expect(dist(p, level.start.center), e.id).toBeGreaterThan(e.mission.awareness.sight + 6);
        }
        // 營地之間要有距離，不會全部連成一片
        const camps = level.enemies.filter((e) => e.mission.type === 'camp');
        const isolated = camps.filter((a) => camps.every((b) => a === b || dist(a.center, b.center) > 26));
        expect(isolated.length).toBe(camps.length);
      });

      it('所有敵人、巡邏點和目標都走得到', () => {
        const { grid } = open(level);
        const routes = level.enemies.flatMap((e) => (e.mission.type === 'patrol' ? e.mission.route : [e.center]));
        for (const p of [...routes, ...goalsOf(level)]) {
          expect(grid.isWalkable(p.x, p.y), JSON.stringify(p)).toBe(true);
          expect(findPathNow(grid, level.start.center, p), JSON.stringify(p)).not.toBeNull();
        }
      });

      it('目標設定有效，也離起點夠遠', () => {
        const ids = level.enemies.map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(level.objectives.length).toBeGreaterThan(0);
        for (const o of level.objectives) {
          if (o.type === 'defeat') for (const id of o.squads) expect(ids).toContain(id);
          if (o.type === 'capture') expect(o.need).toBeLessThanOrEqual(o.zones.length);
        }
        expect(Math.max(...goalsOf(level).map((p) => dist(p, level.start.center)))).toBeGreaterThan(90);
      });

      it('種子和指令相同時，前 60 秒的結果完全相同', () => {
        const trace = (): string[] => {
          const { battle } = battleOf(i, 7);
          const pilot = new Autopilot('rush');
          const out: string[] = [];
          for (let k = 0; k < 1800; k++) {
            for (const c of pilot.commands(battle)) battle.enqueue(c);
            battle.step();
            if (k % 60 === 0) out.push(battle.hash());
          }
          return out;
        };
        expect(trace()).toEqual(trace());
        // 要跑兩場各 60 秒的戰鬥；只限制時間，比對的條件不變
      }, 30000);

      it('我方不動時，敵人只會駐守或巡邏，不會自己找過來', () => {
        const { battle } = battleOf(i);
        const events = [];
        while (battle.tick < 30 * 90) events.push(...battle.step());
        expect(events.filter((e) => e.type === 'alerted' || e.type === 'damage')).toEqual([]);
        expect(battle.outcome).toBeNull();
      });

      it('自動對戰能分出勝負，而且全程符合碰撞規則', () => {
        const { battle } = battleOf(i, 3);
        const pilot = new Autopilot('careful');
        while (!battle.outcome && battle.tick < 30 * 1800) {
          for (const c of pilot.commands(battle)) battle.enqueue(c);
          battle.step();
          if (battle.tick % 10 === 0) checkBodies(battle);
        }
        expect(battle.outcome).not.toBeNull();
      }, 60000);
    });
  }

  it('第 2 關可以走山谷，也可以走南北兩側；山壁上有缺口', () => {
    const { grid } = open(LEVELS[1]!);
    // 北山壁 y=84～87，缺口在 x=84～97；南山壁 y=42～45，缺口在 x=70～84
    for (const [x, y, ok] of [[90.5, 85.5, true], [60, 85.5, false], [77, 43.5, true], [110, 43.5, false]] as const) {
      expect(grid.lineWalkable({ x, y: y - 4 }, { x, y: y + 4 }), `x=${x}, y=${y}`).toBe(ok);
    }
    expect(grid.isWalkable(120, 108) && grid.isWalkable(120, 24)).toBe(true);
  });

  it('第 5 關的長岩壁只有南、中、北三個缺口', () => {
    const { grid } = open(LEVELS[4]!);
    for (const [y, ok] of [[24, true], [80, true], [135, true], [50, false], [110, false], [10, false], [150, false]] as const) {
      expect(grid.lineWalkable({ x: 147, y }, { x: 156, y }), `y=${y}`).toBe(ok);
    }
  });
});
