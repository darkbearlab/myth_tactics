import { describe, expect, it } from 'vitest';
import { countKinds, createLevelBattle } from '../src/app/levelBattle';
import { deploy, newCampaign } from '../src/roster/roster';
import type { LevelDef } from '../src/sim/data/levels';
import { LEVELS } from '../src/sim/data/levels';
import { RANK_ORDER, UNIT_DEFS } from '../src/sim/data/units';
import { formationOffsets, placeSlots } from '../src/sim/formation/slots';
import { CELL_STEEP, NavGrid } from '../src/sim/nav/grid';
import { findPathNow } from '../src/sim/nav/pathSearch';
import { Heightfield } from '../src/sim/terrain/heightfield';
import { parseMap } from '../src/sim/terrain/mapData';
import { checkBodies, dist } from './helpers';

const total = (kinds: object): number => Object.values(kinds).reduce((a: number, b: number) => a + b, 0);

/** 這一關最大的身體半徑；和 Battle 使用相同的尋路格 */
function largest(level: LevelDef): number {
  const kinds = [level.strength, ...level.enemies.map((e) => e.kinds)].flatMap(countKinds);
  return Math.max(...kinds.map((k) => UNIT_DEFS[k].radius));
}

function open(level: LevelDef): { grid: NavGrid; terrain: Heightfield } {
  const map = parseMap(level.map);
  const terrain = new Heightfield(map);
  return { terrain, grid: new NavGrid(terrain, map.obstacles, largest(level)) };
}

const battleOf = (level: LevelDef, seed = 1) => createLevelBattle(level, deploy(newCampaign(), level.strength), seed);

describe('五個關卡', () => {
  it('共有五關，代號不重複；敵軍逐關增加，最後一關是 24 對 40', () => {
    expect(LEVELS.length).toBe(5);
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(5);
    const foes = LEVELS.map((l) => l.enemies.reduce((s, e) => s + total(e.kinds), 0));
    expect(foes).toEqual([...foes].sort((a, b) => a - b));
    const last = LEVELS[4]!;
    expect([total(last.strength), foes[4]]).toEqual([24, 40]);
    const kinds = last.enemies.flatMap((e) => countKinds(e.kinds));
    for (const kind of RANK_ORDER) {
      expect(kinds, `第五關敵軍的 ${kind}`).toContain(kind);
      expect(countKinds(last.strength), `第五關我方的 ${kind}`).toContain(kind);
    }
    // 第一關只使用原本的四個兵種
    const first = [LEVELS[0]!.strength, ...LEVELS[0]!.enemies.map((e) => e.kinds)].flatMap(countKinds);
    expect(first.some((k) => k === 'giant' || k === 'sapper' || k === 'grenadier')).toBe(false);
  });

  for (const [i, level] of LEVELS.entries()) {
    describe(`第 ${i + 1} 關 ${level.id}`, () => {
      it('可以開始；所有人都在能站的位置，開場時雙方也有足夠距離', () => {
        const { battle } = battleOf(level);
        checkBodies(battle);
        const mine = battle.units.filter((u) => u.team === 'player');
        expect(mine.length).toBe(total(level.strength));
        for (const e of battle.units) {
          if (e.team === 'enemy') for (const u of mine) expect(dist(e.pos, u.pos)).toBeGreaterThan(18);
        }
      });

      it('我方可以走到每一隊敵人的位置、繞行路線和增援進場點', () => {
        const { grid } = open(level);
        const points = level.enemies.flatMap((e) => [e.center, ...(e.mission.type === 'flank' ? e.mission.route : [])]);
        for (const p of points) {
          expect(grid.isWalkable(p.x, p.y), JSON.stringify(p)).toBe(true);
          expect(findPathNow(grid, level.start.center, p), JSON.stringify(p)).not.toBeNull();
        }
      });

      it('增援有足夠的位置進場，也不會在我方旁邊出現；支援對象都存在', () => {
        const { grid } = open(level);
        const ids = level.enemies.map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const e of level.enemies) {
          if (e.mission.type === 'support') expect(ids).toContain(e.mission.squad);
          if (!e.arrival) continue;
          const kinds = countKinds(e.kinds);
          const slots = placeSlots(grid, kinds, formationOffsets(e.formation, kinds.length, e.width), e.center, e.facing, []);
          expect(slots.length).toBe(kinds.length);
          const edge = Math.min(e.center.x, e.center.y, 96 - e.center.x, 64 - e.center.y);
          expect(edge).toBeLessThanOrEqual(6);
        }
      });

      it('種子相同時，前 40 秒的結果完全相同', () => {
        const trace = (): string[] => {
          const { battle } = createLevelBattle(level, deploy(newCampaign(), level.strength), 7, { type: 'attack', delay: 0 });
          const out: string[] = [];
          for (let k = 0; k < 1200; k++) {
            battle.step();
            if (k % 20 === 0) out.push(battle.hash());
          }
          return out;
        };
        expect(trace()).toEqual(trace());
      });

      it('自動對戰能分出勝負，而且全程符合碰撞規則', () => {
        const mission = level.id === 'mound' ? ({ type: 'defend', radius: 14 } as const) : ({ type: 'attack', delay: 3 } as const);
        const { battle } = createLevelBattle(level, deploy(newCampaign(), level.strength), 3, mission);
        while (!battle.outcome && battle.tick < 30 * 900) {
          battle.step();
          if (battle.tick % 3 === 0) checkBodies(battle);
        }
        expect(battle.outcome).not.toBeNull();
      });
    });
  }

  it('第 2 關有 4 m 窄口和北側通道，中間的岩壁不能走', () => {
    const { grid } = open(LEVELS[1]!);
    for (const [y, ok] of [[24, true], [49, true], [36, false], [10, false]] as const) {
      expect(grid.lineWalkable({ x: 42, y }, { x: 51, y }), `y=${y}`).toBe(ok);
    }
  });

  it('第 3 關的台地西側太陡，其他方向可以走上去', () => {
    const { grid } = open(LEVELS[2]!);
    const steep = (x0: number, x1: number, y: number): boolean => {
      for (let x = x0; x < x1; x += 0.25) if (grid.state[grid.indexAt(x, y)] === CELL_STEEP) return true;
      return false;
    };
    expect(steep(44, 60, 32.2)).toBe(true);
    expect(grid.lineWalkable({ x: 60, y: 8 }, { x: 60, y: 32 })).toBe(true);
    expect(grid.lineWalkable({ x: 60, y: 60 }, { x: 60, y: 32 })).toBe(true);
    expect(grid.lineWalkable({ x: 90, y: 32.2 }, { x: 62, y: 32.2 })).toBe(true);
  });

  it('第 5 關有 3 m 窄口、中央開口和北側繞路（SPEC §3.5）', () => {
    const { grid, terrain } = open(LEVELS[4]!);
    for (const [y, ok] of [[11.5, true], [38, true], [60, true], [22, false], [51, false]] as const) {
      expect(grid.lineWalkable({ x: 36, y }, { x: 42, y }), `y=${y}`).toBe(ok);
    }
    expect(terrain.heightAt(55, 37)).toBeGreaterThan(5);
  });
});
