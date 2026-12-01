import { AIM_RULES, PROJECTILE_RULES } from '../data/combat';
import type { Vec3 } from '../math';
import type { TerrainQuery } from '../terrain/heightfield';
import type { Obstacle } from '../terrain/mapData';
import { segmentBox } from './geometry';

const G = PROJECTILE_RULES.gravity;

export type FireArc = 'direct' | 'lob';

export interface Launch {
  readonly arc: FireArc;
  readonly velocity: Vec3;
  /** 飛到瞄準點要多久（秒） */
  readonly time: number;
}

/** 發射 t 秒後的位置 */
export function positionAt(from: Vec3, v: Vec3, t: number): Vec3 {
  return { x: from.x + v.x * t, y: from.y + v.y * t, z: from.z + v.z * t - 0.5 * G * t * t };
}

/**
 * 以固定初速射中一點的角度：direct 較平、lob 較高。
 * 射不到時回傳空陣列。射程和高度優勢都由這裡自然產生（SPEC §7.4）。
 */
export function solveLaunch(from: Vec3, to: Vec3, speed: number): Launch[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1e-6) return [];
  const v2 = speed * speed;
  const disc = v2 * v2 - G * (G * d * d + 2 * dz * v2);
  if (disc < 0) return [];
  const root = Math.sqrt(disc);
  const make = (arc: FireArc, tan: number): Launch => {
    const cos = 1 / Math.sqrt(1 + tan * tan);
    const flat = speed * cos;
    return { arc, velocity: { x: (dx / d) * flat, y: (dy / d) * flat, z: flat * tan }, time: d / flat };
  };
  return [make('direct', (v2 - root) / (G * d)), make('lob', (v2 + root) / (G * d))];
}

/** 瞄準會移動的目標：先算飛行時間，再依目標速度修正瞄準點 */
export function solveMoving(from: Vec3, target: Vec3, velocity: { x: number; y: number }, speed: number, arc: FireArc, groundAt: (x: number, y: number) => number): { launch: Launch; aim: Vec3 } | null {
  const lift = target.z - groundAt(target.x, target.y);
  let aim = target;
  let launch: Launch | undefined;
  const steps = velocity.x === 0 && velocity.y === 0 ? 1 : AIM_RULES.leadSteps;
  for (let i = 0; i < steps; i++) {
    launch = solveLaunch(from, aim, speed).find((l) => l.arc === arc);
    if (!launch) return null;
    if (i === steps - 1) break;
    const x = target.x + velocity.x * launch.time;
    const y = target.y + velocity.y * launch.time;
    aim = { x, y, z: groundAt(x, y) + lift };
  }
  return launch ? { launch, aim } : null;
}

export interface ArcTrace {
  /** 發射點到瞄準點之間的彈道 */
  readonly points: readonly Vec3[];
  /** 在瞄準點之前碰到地形或障礙物的位置；null 代表可以通過 */
  readonly blockedAt: Vec3 | null;
}

/** 檢查彈道會不會先碰到地形或障礙物。只查詢，不使用亂數。 */
export function traceArc(from: Vec3, launch: Launch, terrain: TerrainQuery, obstacles: readonly Obstacle[]): ArcTrace {
  const points: Vec3[] = [from];
  const end = positionAt(from, launch.velocity, launch.time);
  const n = Math.max(1, Math.ceil(launch.time / AIM_RULES.traceStep));
  let a = from;
  for (let k = 1; k <= n; k++) {
    const b = positionAt(from, launch.velocity, (launch.time * k) / n);
    let t = terrain.raycast(a, b)?.t ?? Infinity;
    for (const o of obstacles) t = Math.min(t, segmentBox(a, b, o) ?? Infinity);
    if (t <= 1) {
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      points.push(p);
      const near = Math.sqrt((p.x - end.x) ** 2 + (p.y - end.y) ** 2 + (p.z - end.z) ** 2) <= AIM_RULES.arriveSlack;
      return { points, blockedAt: near ? null : p };
    }
    points.push(b);
    a = b;
  }
  return { points, blockedAt: null };
}
