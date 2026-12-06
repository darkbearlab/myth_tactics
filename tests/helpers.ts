import { expect } from 'vitest';
import type { BattleView } from '../src/sim/battle';
import { Battle } from '../src/sim/battle';
import type { Command, MoveCommand } from '../src/sim/commands';
import type { Team, UnitKind } from '../src/sim/data/units';
import { MAX_BODY_RADIUS, UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { Vec2 } from '../src/sim/math';
import { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';
import type { UnitSpawn } from '../src/sim/unit';
import type { WarResult, Warband } from '../src/roster/warband';
import { newWarband, settle } from '../src/roster/warband';

/** 用公式建立測試地形；預設是平地 */
export function ground(width: number, height: number, z: (x: number, y: number) => number = () => 1): Heightfield {
  const heights: number[] = [];
  for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) heights.push(z(x, y));
  return new Heightfield(parseMap({ version: MAP_VERSION, id: 't', name: 't', width, height, heights, obstacles: [], foliage: [], surfaces: [] }));
}

export function wall(x: number, y: number, w: number, h: number): Obstacle {
  return { x, y, w, h, bottom: 0, top: 5 };
}

export function unit(id: number, x: number, y: number, kind: UnitKind = 'guard', team: Team = 'player', facing = 0): UnitSpawn {
  return { id, team, pos: { x, y }, facing, def: UNIT_DEFS[kind] };
}

/** 排成方陣的測試單位，編號從 firstId 開始 */
export function block(firstId: number, count: number, x: number, y: number, kind: UnitKind | null = null, team: Team = 'player'): UnitSpawn[] {
  const order: UnitKind[] = ['archer', 'guard', 'skirmisher', 'polearm'];
  return Array.from({ length: count }, (_, i) => unit(firstId + i, x + (i % 6), y + Math.floor(i / 6), kind ?? order[i % 4]!, team));
}

export function battleOn(terrain: Heightfield, spawns: UnitSpawn[], obstacles: Obstacle[] = []): Battle {
  return new Battle({ seed: 1, terrain, obstacles, spawns });
}

export function move(unitIds: number[], x: number, y: number, extra: Partial<MoveCommand> = {}): Command {
  return { type: 'move', team: 'player', unitIds, point: { x, y }, facing: null, formation: 'line', width: null, ...extra };
}

export const dist = (a: Vec2, b: Vec2): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

/** 每一拍都必須成立的規則：沒有人重疊，也沒有人站在不能站的位置 */
export function checkBodies(b: BattleView): void {
  const u = b.units;
  for (let i = 0; i < u.length; i++) {
    const a = u[i]!;
    const cell = Math.floor(a.pos.y / 0.5) * b.nav.cols + Math.floor(a.pos.x / 0.5);
    if (b.nav.stateAt(cell) !== 0) throw new Error(`第 ${b.tick} 拍：單位 ${a.id} 站在不能站的位置`);
    for (const o of b.obstacles) {
      const dx = Math.max(o.x - a.pos.x, 0, a.pos.x - (o.x + o.w));
      const dy = Math.max(o.y - a.pos.y, 0, a.pos.y - (o.y + o.h));
      if (Math.sqrt(dx * dx + dy * dy) < a.def.radius - 1e-9) throw new Error(`第 ${b.tick} 拍：單位 ${a.id} 碰到障礙物`);
    }
    for (let j = i + 1; j < u.length; j++) {
      const c = u[j]!;
      const far = 2 * MAX_BODY_RADIUS + 0.1;
      if (Math.abs(a.pos.x - c.pos.x) > far || Math.abs(a.pos.y - c.pos.y) > far) continue;
      const gap = dist(a.pos, c.pos) - a.def.radius - c.def.radius;
      if (gap < -1e-5) throw new Error(`第 ${b.tick} 拍：單位 ${a.id} 和 ${c.id} 重疊 ${(-gap).toFixed(5)} m`);
    }
  }
}

/** 推進到沒有部隊在移動，每一拍都檢查碰撞規則；超過時間就算失敗 */
export function runUntilIdle(b: Battle, maxSeconds: number, each?: () => void): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < maxSeconds * 30; i++) {
    events.push(...b.step());
    checkBodies(b);
    each?.();
    if (b.groups.length === 0 && b.units.every((u) => u.target === null)) return events;
  }
  throw new Error(`${maxSeconds} 秒後仍在移動：${b.groups.map((g) => g.phase).join(',')}`);
}

export function runTicks(b: Battle, ticks: number, each?: () => void): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    events.push(...b.step());
    checkBodies(b);
    each?.();
  }
  return events;
}

export function expectNoSharedPosts(b: BattleView): void {
  for (const a of b.units) {
    for (const c of b.units) {
      if (a.id < c.id) expect(dist(a.post, c.post), `單位 ${a.id} 和 ${c.id} 的站位`).toBeGreaterThan(0.7);
    }
  }
}

/** 戰役骨架：所有出戰的人都活著、有戰功、留在原本的組 */
export function allWell(w: Warband): WarResult[] {
  return [
    ...w.bands.flatMap((b, i) => [b.captain, ...b.members].map((s) => ({ id: s.id, survived: true, merit: true, missing: false, band: i }))),
    ...w.companions.map((c, i) => ({ id: c.id, survived: true, merit: false, missing: false, band: w.bands.length + i })),
  ];
}

/**
 * 打完第一場（舊王都）之後的隊伍：其他英雄已經加入，第二場的整備可以徵兵。
 * 第一場只有首席騎士一組、不能徵兵（SPEC §21），所以測整備和結算的規則時從這裡開始
 */
export function afterFirstStage(): Warband {
  const w = newWarband();
  return settle(w, allWell(w));
}
