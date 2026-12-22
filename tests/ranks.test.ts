import { describe, expect, it } from 'vitest';
import type { FormationId, RankOptions, ShooterPlace } from '../src/sim/data/formations';
import { FORMATIONS } from '../src/sim/data/formations';
import type { UnitKind } from '../src/sim/data/units';
import { arrangeFormation } from '../src/sim/formation/ranks';
import { formationOffsets, rankSort } from '../src/sim/formation/slots';
import { battleOn, dist, ground, move, runUntilIdle, unit, wall } from './helpers';

/** 混編前後排（SPEC §6.1，設計師在 2026-12-22 同意） */
const SY = FORMATIONS.line.spacingY;
const on = (shooters: ShooterPlace = 'back', reachBehind = true): RankOptions => ({ reachBehind, shooters });

function troop(counts: Partial<Record<UnitKind, number>>): { id: number; pos: { x: number; y: number }; def: { kind: UnitKind } }[] {
  const out: { id: number; pos: { x: number; y: number }; def: { kind: UnitKind } }[] = [];
  for (const [kind, n] of Object.entries(counts) as [UnitKind, number][]) {
    for (let i = 0; i < n; i++) out.push({ id: out.length + 1, pos: { x: out.length, y: 0 }, def: { kind } });
  }
  return out;
}

function layout(counts: Partial<Record<UnitKind, number>>, ranks?: RankOptions, formation: FormationId = 'line', width: number | null = null) {
  const a = arrangeFormation(troop(counts), formation, width, ranks);
  return a.units.map((u, i) => ({ kind: u.def.kind, right: a.offsets[i]!.right, forward: a.offsets[i]!.forward }));
}

const front = (l: ReturnType<typeof layout>): number => Math.max(...l.map((p) => p.forward));
const of = (l: ReturnType<typeof layout>, kind: UnitKind) => l.filter((p) => p.kind === kind);

describe('混編前後排', () => {
  it('沒有偏好時和原本的排法相同', () => {
    const t = troop({ guard: 3, polearm: 3, archer: 2 });
    const a = arrangeFormation(t, 'line', null, undefined);
    expect(a.ranked).toBe(false);
    expect(a.units.map((u) => u.id)).toEqual(rankSort(t).map((u) => u.id));
    expect(a.offsets).toEqual(formationOffsets('line', t.length, null));
  });

  it('長柄手站在盾衛正後方，一人對一人', () => {
    const l = layout({ guard: 4, polearm: 4 }, on());
    const top = front(l);
    for (const g of of(l, 'guard')) expect(g.forward).toBeCloseTo(top);
    for (const p of of(l, 'polearm')) {
      expect(p.forward).toBeCloseTo(top - SY);
      expect(of(l, 'guard').some((g) => Math.abs(g.right - p.right) < 1e-6)).toBe(true);
    }
  });

  it('正後方放不下的長武器排到第一排兩側，不往第三排放', () => {
    const l = layout({ guard: 2, polearm: 4, militia: 1 }, on());
    const top = front(l);
    const rows = new Set(l.map((p) => p.forward.toFixed(3)));
    expect(rows.size).toBe(2);
    const firstRow = l.filter((p) => Math.abs(p.forward - top) < 1e-6);
    expect(firstRow.length).toBe(5);
    // 盾衛在中間，長武器在兩側
    const guards = of(l, 'guard').map((g) => g.right);
    for (const p of firstRow.filter((p) => p.kind !== 'guard')) expect(p.right < Math.min(...guards) || p.right > Math.max(...guards)).toBe(true);
  });

  it('拉得比第一排人數寬時，空位由長武器補上', () => {
    const l = layout({ guard: 2, polearm: 2 }, on(), 'line', 3 * FORMATIONS.line.spacingX);
    const top = front(l);
    expect(l.every((p) => Math.abs(p.forward - top) < 1e-6)).toBe(true);
  });

  it('沒有其他近戰、或關掉長武器在後時，長武器站第一排', () => {
    for (const l of [layout({ polearm: 3, archer: 2 }, on()), layout({ guard: 2, polearm: 2, archer: 2 }, on('back', false))]) {
      const top = front(l);
      for (const p of of(l, 'polearm')) expect(p.forward).toBeCloseTo(top);
    }
  });

  it('散兵陣不把長武器排到後面', () => {
    const l = layout({ guard: 2, polearm: 2 }, on(), 'loose');
    const top = front(l);
    for (const p of of(l, 'polearm')) expect(p.forward).toBeCloseTo(top);
  });

  it('射手位置：後面、兩側、中間', () => {
    const counts = { guard: 3, polearm: 3, archer: 2 };
    const back = layout(counts, on('back'));
    const melee = back.filter((p) => p.kind !== 'archer');
    for (const a of of(back, 'archer')) expect(a.forward).toBeLessThan(Math.min(...melee.map((p) => p.forward)));

    for (const place of ['flanks', 'center'] as const) {
      const l = layout(counts, on(place));
      const top = front(l);
      const firstRow = l.filter((p) => Math.abs(p.forward - top) < 1e-6);
      const archers = firstRow.filter((p) => p.kind === 'archer').map((p) => p.right);
      const others = firstRow.filter((p) => p.kind !== 'archer').map((p) => p.right);
      expect(archers.length).toBe(2);
      // 兩側：射手在所有近戰外面；中間：近戰在射手兩邊
      const outside = (x: number, list: number[]): boolean => x < Math.min(...list) || x > Math.max(...list);
      if (place === 'flanks') for (const a of archers) expect(outside(a, others)).toBe(true);
      else {
        for (const a of archers) expect(outside(a, others)).toBe(false);
        expect(others.some((o) => o < Math.min(...archers)) && others.some((o) => o > Math.max(...archers))).toBe(true);
      }
      // 長柄手仍在盾衛正後方
      for (const p of of(l, 'polearm')) expect(p.forward).toBeCloseTo(top - SY);
    }
  });

  it('草藥婦排在最後一排中間；站位不重複', () => {
    const l = layout({ guard: 3, polearm: 2, archer: 3, herbalist: 1 }, on('back'));
    const h = of(l, 'herbalist')[0]!;
    expect(h.forward).toBeCloseTo(Math.min(...l.map((p) => p.forward)));
    expect(Math.abs(h.right)).toBeLessThan(FORMATIONS.line.spacingX);
    l.forEach((p, i) => {
      for (const q of l.slice(i + 1)) expect(Math.hypot(p.right - q.right, p.forward - q.forward)).toBeGreaterThan(0.9);
    });
  });

  it('實際移動後，長柄手站在盾衛身後', () => {
    const spawns = [
      ...[0, 1, 2].map((i) => unit(1 + i, 10 + i * 1.2, 10, 'guard')),
      ...[0, 1, 2].map((i) => unit(4 + i, 10 + i * 1.2, 12, 'polearm')),
      ...[0, 1].map((i) => unit(7 + i, 10 + i * 1.2, 14, 'archer')),
    ];
    const b = battleOn(ground(60, 60), spawns);
    // 往 +x 走，面向 +x
    b.enqueue(move([1, 2, 3, 4, 5, 6, 7, 8], 40, 30, { facing: 0, ranks: on('back') }));
    runUntilIdle(b, 60);
    const guards = [1, 2, 3].map((id) => b.unit(id)!.pos);
    for (const id of [4, 5, 6]) {
      const p = b.unit(id)!.pos;
      // 正前方約一排的距離有一名盾衛
      expect(guards.some((g) => Math.abs(g.y - p.y) < 0.4 && g.x - p.x > 0.8 && g.x - p.x < 1.6)).toBe(true);
    }
    for (const id of [7, 8]) expect(Math.max(...guards.map((g) => g.x)) - b.unit(id)!.pos.x).toBeGreaterThan(1.5);
    expect(dist(b.unit(4)!.pos, b.unit(5)!.pos)).toBeGreaterThan(0.9);
  });

  it('穿過窄口改成縱隊後，恢復時長柄手仍在盾衛身後', () => {
    const spawns = [
      ...[0, 1, 2, 3].map((i) => unit(1 + i, 8, 20 + i * 1.2, 'guard')),
      ...[0, 1, 2, 3].map((i) => unit(5 + i, 6.5, 20 + i * 1.2, 'polearm')),
    ];
    // x = 30 有一道牆，只留 3 m 的口
    const b = battleOn(ground(70, 44), spawns, [wall(30, 0, 1, 20.5), wall(30, 23.5, 1, 20.5)]);
    b.enqueue(move([1, 2, 3, 4, 5, 6, 7, 8], 55, 22, { facing: 0, ranks: on('back') }));
    runUntilIdle(b, 90);
    const guards = [1, 2, 3, 4].map((id) => b.unit(id)!.pos);
    for (const id of [5, 6, 7, 8]) {
      const p = b.unit(id)!.pos;
      expect(guards.some((g) => Math.abs(g.y - p.y) < 0.4 && g.x - p.x > 0.8 && g.x - p.x < 1.6), `#${id}`).toBe(true);
    }
  });

  it('不合法的偏好會被拒絕', () => {
    const b = battleOn(ground(40, 40), [unit(1, 10, 10), unit(2, 12, 10, 'polearm')]);
    const bad = move([1, 2], 20, 20, { ranks: { reachBehind: true, shooters: 'sideways' as ShooterPlace } });
    expect(b.preview(bad).ok).toBe(false);
  });
});
