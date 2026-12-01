import { describe, expect, it } from 'vitest';
import { loadP2Map } from '../src/app/p2Scenarios';
import { PATHING } from '../src/sim/data/pathing';
import { CELL_BLOCKED, CELL_OPEN, CELL_STEEP, NavGrid, slopeFactor } from '../src/sim/nav/grid';
import { findPathNow, PathSearch, pathCost, smoothPath } from '../src/sim/nav/pathSearch';
import { PathService } from '../src/sim/nav/pathService';
import { Rng } from '../src/sim/rng';
import { ground, wall } from './helpers';

const RADIUS = 0.35;
const none = (g: NavGrid) => () => new Uint8Array(g.cols * g.rows);

function p2Grid(): NavGrid {
  const { terrain, map } = loadP2Map();
  return new NavGrid(terrain, map.obstacles, RADIUS);
}

describe('尋路格', () => {
  it('可以走的格子裡，任何一點都不會碰到障礙物或地圖邊界', () => {
    const obstacles = [wall(4.2, 3.1, 2.3, 1.7)];
    const g = new NavGrid(ground(12, 8), obstacles, RADIUS);
    const rng = new Rng(3);
    let open = 0;
    for (let i = 0; i < 4000; i++) {
      const x = rng.range(0, 12);
      const y = rng.range(0, 8);
      if (!g.isWalkable(x, y)) continue;
      open++;
      const o = obstacles[0]!;
      const dx = Math.max(o.x - x, 0, x - (o.x + o.w));
      const dy = Math.max(o.y - y, 0, y - (o.y + o.h));
      expect(Math.sqrt(dx * dx + dy * dy)).toBeGreaterThanOrEqual(RADIUS);
      expect(Math.min(x, y, 12 - x, 8 - y)).toBeGreaterThanOrEqual(RADIUS);
    }
    expect(open).toBeGreaterThan(1500);
  });

  it('超過 40 度的坡不能走，39 度可以', () => {
    const slope = (deg: number) => ground(8, 4, (x) => Math.min(8, Math.max(0, x - 3) * Math.tan((deg * Math.PI) / 180) * (x <= 5 ? 1 : 2 / (x - 3))));
    expect(new NavGrid(slope(39), [], RADIUS).isWalkable(4.25, 2.25)).toBe(true);
    const steep = new NavGrid(slope(41), [], RADIUS);
    expect(steep.state[steep.indexAt(4.25, 2.25)]).toBe(CELL_STEEP);
    expect(steep.state[steep.indexAt(1.25, 2.25)]).toBe(CELL_OPEN);
    expect(steep.state[steep.indexAt(0.1, 2.25)]).toBe(CELL_BLOCKED);
  });

  it('P2 地圖有過陡的坡，3 m 窄口可以通過', () => {
    const g = p2Grid();
    expect([...g.state].filter((s) => s === CELL_STEEP).length).toBeGreaterThan(20);
    for (const y of [10, 54]) expect(g.lineWalkable({ x: 45, y }, { x: 50, y })).toBe(true);
    expect(g.lineWalkable({ x: 45, y: 15 }, { x: 50, y: 15 })).toBe(false);
  });

  it('直線檢查和方向無關，也不會從兩個障礙物的對角縫隙穿過', () => {
    const g = p2Grid();
    const rng = new Rng(8);
    for (let i = 0; i < 400; i++) {
      const a = { x: rng.range(1, 95), y: rng.range(1, 63) };
      const b = { x: rng.range(1, 95), y: rng.range(1, 63) };
      expect(g.lineWalkable(a, b)).toBe(g.lineWalkable(b, a));
    }
    const corner = new NavGrid(ground(8, 8), [wall(0, 4, 4, 4), wall(4, 0, 4, 4)], 0.01);
    expect(corner.lineWalkable({ x: 3.25, y: 3.25 }, { x: 4.75, y: 4.75 })).toBe(false);
  });
});

describe('坡度成本', () => {
  it('上坡較慢、下坡稍快，而且有上下限', () => {
    expect(slopeFactor(0)).toBe(1);
    expect(slopeFactor(0.5)).toBeLessThan(slopeFactor(0.2));
    expect(slopeFactor(-0.2)).toBeGreaterThan(1);
    expect(slopeFactor(9)).toBe(0.35);
    expect(slopeFactor(-9)).toBe(1.1);
  });

  it('同一段坡，上坡的成本比下坡高', () => {
    const g = new NavGrid(ground(20, 6, (x) => x * 0.4), [], RADIUS);
    const low = { x: 2, y: 3 };
    const high = { x: 18, y: 3 };
    expect(g.segmentCost(low, high, null)).toBeGreaterThan(g.segmentCost(high, low, null) * 1.3);
  });

  it('如果繞過山丘比較快，就會繞路', () => {
    const hill = (x: number, y: number): number => 7 * Math.exp(-(((x - 20) / 4) ** 2 + ((y - 10) / 3) ** 2) / 1.6);
    const g = new NavGrid(ground(40, 20, hill), [], RADIUS);
    const path = findPathNow(g, { x: 5, y: 10 }, { x: 35, y: 10 })!;
    expect(Math.max(...path.map((p) => Math.abs(p.y - 10)))).toBeGreaterThan(3);
    expect(pathCost(g, path)).toBeLessThan(g.segmentCost({ x: 5, y: 10 }, { x: 35, y: 10 }, null));
  });
});

describe('路徑', () => {
  it('隨機路徑都能走，平滑後也不會增加成本', () => {
    const g = p2Grid();
    const rng = new Rng(12);
    let tested = 0;
    while (tested < 40) {
      const a = { x: rng.range(1, 95), y: rng.range(1, 63) };
      const b = { x: rng.range(1, 95), y: rng.range(1, 63) };
      if (!g.isWalkable(a.x, a.y) || g.componentAt(a.x, a.y) !== g.componentAt(b.x, b.y)) continue;
      tested++;
      const path = findPathNow(g, a, b)!;
      expect(path[0]).toEqual(a);
      expect(path[path.length - 1]).toEqual(b);
      for (let i = 1; i < path.length; i++) expect(g.lineWalkable(path[i - 1]!, path[i]!)).toBe(true);
    }
    // 直接比較平滑前後的成本
    const raw = Array.from({ length: 30 }, (_, i) => ({ x: 52.25 + i * 0.5, y: 40.25 + (i % 2) * 0.5 }));
    const smooth = smoothPath(g, raw, null);
    expect(smooth.length).toBeLessThan(raw.length);
    expect(pathCost(g, smooth)).toBeLessThanOrEqual(pathCost(g, raw) + 1e-6);
  });

  it('有其他路可走時，會繞過站穩的人', () => {
    const g = new NavGrid(ground(20, 12), [], RADIUS);
    const occupied = new Uint8Array(g.cols * g.rows);
    for (let y = 3; y <= 9; y += 0.5) g.markDisc(occupied, 10, y, 0.7);
    const path = findPathNow(g, { x: 3, y: 6 }, { x: 17, y: 6 }, occupied)!;
    expect(Math.max(...path.map((p) => Math.abs(p.y - 6)))).toBeGreaterThan(3);
  });

  it('分成多拍計算時，結果和一次算完相同', () => {
    const g = p2Grid();
    const a = { x: 5, y: 5 };
    const b = { x: 90, y: 60 };
    const s = new PathSearch(g);
    s.begin(a, b, null);
    let rounds = 0;
    while (s.status === 'running') {
      expect(s.advance(137)).toBeLessThanOrEqual(137);
      rounds++;
    }
    expect(rounds).toBeGreaterThan(10);
    expect(s.result()).toEqual(findPathNow(g, a, b));
  });
});

describe('尋路佇列', () => {
  it('每拍都不會超過請求數和搜尋格數的上限，做不完就留到下一拍', () => {
    const g = p2Grid();
    const s = new PathService(g);
    for (let i = 0; i < 30; i++) s.request({ owner: `u${i}`, start: { x: 3, y: 3 + i }, goal: { x: 92, y: 60 - i }, reason: 'order' }, 0);
    const order: string[] = [];
    for (let tick = 0; s.pending > 0; tick++) {
      const done = s.update(tick, none(g));
      expect(done.length).toBeLessThanOrEqual(PATHING.maxRequestsPerTick);
      expect(s.stats.nodesLastTick).toBeLessThanOrEqual(PATHING.maxNodesPerTick);
      order.push(...done.map((r) => r.owner));
      if (tick === 0) expect(s.pending).toBeGreaterThan(0);
    }
    // 先來先處理
    expect(order).toEqual(Array.from({ length: 30 }, (_, i) => `u${i}`));
  });

  it('可以取消正在計算和還在排隊的請求；同一個 owner 只保留最新的一筆', () => {
    const g = p2Grid();
    const s = new PathService(g);
    const far = { start: { x: 3, y: 3 }, goal: { x: 92, y: 60 }, reason: 'order' } as const;
    s.request({ owner: 'a', ...far }, 0);
    s.request({ owner: 'b', ...far }, 0);
    s.update(0, none(g));
    s.cancel('a');
    s.cancel('b');
    expect(s.pending).toBe(0);
    expect(s.update(1, none(g))).toEqual([]);
    expect(s.stats.cancelled).toBe(2);
    s.request({ owner: 'c', ...far }, 2);
    s.request({ owner: 'c', ...far, goal: { x: 10, y: 4 } }, 2);
    expect(s.pending).toBe(1);
    const [r] = s.update(2, none(g));
    expect(r!.path!.at(-1)).toEqual({ x: 10, y: 4 });
  });

  it('失敗後要等一段時間才能重試同一條路；換目的地可以立刻嘗試', () => {
    const g = new NavGrid(ground(20, 8), [wall(9, 0, 2, 8)], RADIUS);
    const s = new PathService(g);
    const req = { owner: 'u1', start: { x: 4, y: 4 }, goal: { x: 16, y: 4 }, reason: 'order' } as const;
    expect(s.request(req, 10)).toBe(true);
    expect(s.update(10, none(g))).toEqual([{ owner: 'u1', goal: req.goal, path: null }]);
    expect(s.request(req, 11)).toBe(false);
    expect(s.request({ ...req, goal: { x: 6, y: 6 } }, 11)).toBe(true);
    s.update(11, none(g));
    expect(s.request(req, 10 + PATHING.retryCooldownTicks)).toBe(true);
  });
});
