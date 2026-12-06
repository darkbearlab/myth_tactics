import { PASSAGE } from '../data/mapRules';
import type { PassageKind } from '../data/mapRules';
import type { Vec2 } from '../math';
import type { Obstacle } from './mapData';

/** 地圖上規定的一條路線：沿著折線量通道寬度（SPEC §3.10） */
export interface PassageRoute {
  readonly name: string;
  readonly kind: PassageKind;
  readonly points: readonly [Vec2, Vec2, ...Vec2[]];
}

export type PassageProblem =
  /** 兩個障礙物（或障礙物和地圖邊緣）之間的細縫：不貼在一起，又比 gap 窄 */
  | { readonly code: 'sliver'; readonly at: Vec2; readonly width: number }
  /** 路線上最窄的地方比規定窄 */
  | { readonly code: 'narrow'; readonly route: string; readonly at: Vec2; readonly width: number; readonly need: number }
  /** 路線穿過障礙物 */
  | { readonly code: 'blocked'; readonly route: string; readonly at: Vec2 };

/** 小於這個距離就當作貼在一起 */
const TOUCH = 0.05;
/** 沿路線每隔多遠量一次；兩端各留這麼多不量（路線接到別的路時，端點常落在牆角上） */
const STEP = 0.5;
/** 量不到牆時當作這麼寬 */
const OPEN = 1000;

/** 兩個長方形之間的距離，以及縫隙正中間的點 */
function rectGap(a: Obstacle, b: Obstacle): { width: number; mid: Vec2 } {
  const axis = (lo1: number, hi1: number, lo2: number, hi2: number): { gap: number; mid: number } => {
    const lo = Math.max(lo1, lo2);
    const hi = Math.min(hi1, hi2);
    return lo > hi ? { gap: lo - hi, mid: (lo + hi) / 2 } : { gap: 0, mid: (lo + hi) / 2 };
  };
  const x = axis(a.x, a.x + a.w, b.x, b.x + b.w);
  const y = axis(a.y, a.y + a.h, b.y, b.y + b.h);
  return { width: Math.hypot(x.gap, y.gap), mid: { x: x.mid, y: y.mid } };
}

/** 縫隙正中間被別的障礙物蓋住（含貼邊），就不是細縫 */
const covered = (p: Vec2, obstacles: readonly Obstacle[]): boolean =>
  obstacles.some((o) => p.x >= o.x - TOUCH && p.x <= o.x + o.w + TOUCH && p.y >= o.y - TOUCH && p.y <= o.y + o.h + TOUCH);

const inside = (o: Obstacle, p: Vec2): boolean => p.x > o.x && p.x < o.x + o.w && p.y > o.y && p.y < o.y + o.h;

/** 從 p 沿 dir（單位向量）走多遠會碰到長方形；碰不到是 OPEN */
function rayToRect(p: Vec2, dir: Vec2, o: Obstacle): number {
  let t0 = 0;
  let t1 = OPEN;
  for (const [pos, d, lo, hi] of [
    [p.x, dir.x, o.x, o.x + o.w],
    [p.y, dir.y, o.y, o.y + o.h],
  ] as const) {
    if (Math.abs(d) < 1e-12) {
      if (pos < lo || pos > hi) return OPEN;
      continue;
    }
    const a = (lo - pos) / d;
    const b = (hi - pos) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1 ? t0 : OPEN;
}

/** 從 p 沿 dir 到最近的障礙物或地圖邊緣的距離 */
function reach(p: Vec2, dir: Vec2, obstacles: readonly Obstacle[], width: number, height: number): number {
  let best = OPEN;
  if (dir.x > 1e-12) best = Math.min(best, (width - p.x) / dir.x);
  if (dir.x < -1e-12) best = Math.min(best, -p.x / dir.x);
  if (dir.y > 1e-12) best = Math.min(best, (height - p.y) / dir.y);
  if (dir.y < -1e-12) best = Math.min(best, -p.y / dir.y);
  for (const o of obstacles) best = Math.min(best, rayToRect(p, dir, o));
  return best;
}

/**
 * 檢查地圖是否符合通道寬度規定（SPEC §3.10）：
 * 1. 任兩個障礙物之間、障礙物和地圖邊緣之間，不是貼在一起就是至少隔 PASSAGE.gap；
 * 2. 每條規定的路線上，垂直於路線量到的寬度都不小於它的等級。
 * 只是設計檢查，戰鬥不會用到。沒有問題時回傳空陣列。
 */
export function checkPassages(obstacles: readonly Obstacle[], width: number, height: number, routes: readonly PassageRoute[] = []): PassageProblem[] {
  const problems: PassageProblem[] = [];
  const sliver = (d: number): boolean => d > TOUCH && d < PASSAGE.gap - 1e-9;
  obstacles.forEach((a, i) => {
    const others = obstacles.filter((_, k) => k !== i);
    for (let j = i + 1; j < obstacles.length; j++) {
      const b = obstacles[j]!;
      const g = rectGap(a, b);
      if (sliver(g.width) && !covered(g.mid, others.filter((o) => o !== b))) problems.push({ code: 'sliver', at: g.mid, width: g.width });
    }
    const cy = a.y + a.h / 2;
    const cx = a.x + a.w / 2;
    const edges: [number, Vec2][] = [
      [a.x, { x: a.x / 2, y: cy }],
      [width - a.x - a.w, { x: (a.x + a.w + width) / 2, y: cy }],
      [a.y, { x: cx, y: a.y / 2 }],
      [height - a.y - a.h, { x: cx, y: (a.y + a.h + height) / 2 }],
    ];
    for (const [d, at] of edges) if (sliver(d) && !covered(at, others)) problems.push({ code: 'sliver', at, width: d });
  });
  for (const route of routes) {
    const need = PASSAGE[route.kind];
    let worst: { at: Vec2; width: number } | null = null;
    walk: for (let k = 1; k < route.points.length; k++) {
      const p = route.points[k - 1]!;
      const q = route.points[k]!;
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      if (len < 1e-9) continue;
      const dir = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
      const left = { x: -dir.y, y: dir.x };
      const right = { x: dir.y, y: -dir.x };
      for (let s = STEP; s <= len - STEP + 1e-9; s += STEP) {
        const at = { x: p.x + dir.x * s, y: p.y + dir.y * s };
        if (obstacles.some((o) => inside(o, at))) {
          problems.push({ code: 'blocked', route: route.name, at });
          worst = null;
          break walk;
        }
        const w = reach(at, left, obstacles, width, height) + reach(at, right, obstacles, width, height);
        if (!worst || w < worst.width) worst = { at, width: w };
      }
    }
    if (worst && worst.width < need - 1e-9) problems.push({ code: 'narrow', route: route.name, at: worst.at, width: worst.width, need });
  }
  return problems;
}
