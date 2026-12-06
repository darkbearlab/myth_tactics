import { BODY_RULES } from '../data/movement';
import { hasTag } from '../tags';
import { TICK_RATE } from '../constants';
import { AIM_RULES, BLAST_RULES, PROJECTILE_RULES } from '../data/combat';
import { SURFACE_RULES } from '../data/surface';
import type { RangedDef } from '../data/units';
import type { NoShotReason } from '../events';
import type { Vec2, Vec3 } from '../math';
import type { FireMode, UnitState } from '../unit';
import type { FireArc, Launch } from './ballistics';
import { positionAt, solveMoving, traceArc } from './ballistics';
import { segmentCapsuleGap } from './geometry';
import { canSee } from './sight';
import type { CombatWorld } from './world';
import { bodyPoint, edgeDistance } from './world';

type AimWorld = Pick<CombatWorld, 'terrain' | 'obstacles' | 'active'>;

/** 一種射擊方式的計算結果；預覽和實際射擊共用 */
export interface ShotPlan {
  readonly ok: boolean;
  readonly reason: NoShotReason | null;
  readonly arc: FireArc | null;
  readonly launch: Launch | null;
  /** 預計彈道；射不到時可能是空的 */
  readonly points: readonly Vec3[];
  /** 先碰到地形或障礙物的位置 */
  readonly blockedAt: Vec3 | null;
  /** 抵達目標時的散布半徑（公尺） */
  readonly spreadRadius: number;
  /** 預計的爆炸位置和半徑；不會爆炸時是 null */
  readonly blast: { readonly pos: Vec2; readonly radius: number } | null;
  /** 打到隊友的風險（0～1），以及可能波及的隊友 */
  readonly risk: number;
  readonly allies: readonly number[];
}

const ARCS: Readonly<Record<FireMode, readonly FireArc[]>> = {
  auto: ['direct', 'lob'],
  direct: ['direct'],
  lob: ['lob'],
};

const LOB_FIRST: readonly FireArc[] = ['lob', 'direct'];

/** 都不能射時，優先說明玩家比較能處理的原因 */
const REASON_ORDER: readonly NoShotReason[] = ['unsafe', 'blocked', 'noSight', 'tooClose', 'outOfRange'];

/** 單一隊友的風險低於這個值時，不標示出來 */
const MIN_SHOWN_RISK = 0.1;

const fail = (reason: NoShotReason, extra: Partial<ShotPlan> = {}): ShotPlan => ({
  ok: false,
  reason,
  arc: null,
  launch: null,
  points: [],
  blockedAt: null,
  spreadRadius: 0,
  blast: null,
  risk: 0,
  allies: [],
  ...extra,
});

export function launchPoint(w: Pick<CombatWorld, 'terrain'>, shooter: UnitState, ranged: RangedDef): Vec3 {
  return bodyPoint(w, shooter.pos, ranged.launchHeight);
}

/** 在平地上最遠能射多遠；只用來快速排除太遠的敵人，不是實際射程 */
export function roughRange(ranged: RangedDef): number {
  return (ranged.speed * ranged.speed) / PROJECTILE_RULES.gravity;
}

/**
 * 計算能不能安全射中目標（SPEC §7.3～7.5）。
 * 只讀取狀態，不使用亂數；玩家、AI 和預覽都使用同一套規則。
 */
export function planShot(w: AimWorld, shooter: UnitState, target: UnitState, mode: FireMode): ShotPlan {
  const ranged = shooter.def.ranged;
  if (!ranged) return fail('outOfRange');
  if (edgeDistance(shooter, target) < ranged.minRange) return fail('tooClose');
  let best: ShotPlan | null = null;
  const arcs = mode === 'auto' && ranged.lobFirst ? LOB_FIRST : ARCS[mode];
  for (const arc of arcs) {
    const plan = planArc(w, shooter, target, ranged, arc);
    if (plan.ok) return plan;
    if (!best || REASON_ORDER.indexOf(plan.reason!) < REASON_ORDER.indexOf(best.reason!)) best = plan;
  }
  return best!;
}

function planArc(w: AimWorld, shooter: UnitState, target: UnitState, ranged: RangedDef, arc: FireArc): ShotPlan {
  const from = launchPoint(w, shooter, ranged);
  const aimAt = bodyPoint(w, target.pos, target.def.bodyHeight * AIM_RULES.aimHeight);
  const velocity = { x: (target.pos.x - target.prevPos.x) * TICK_RATE, y: (target.pos.y - target.prevPos.y) * TICK_RATE };
  const solved = solveMoving(from, aimAt, velocity, ranged.speed, arc, (x, y) => w.terrain.heightAt(x, y));
  if (!solved) return fail('outOfRange', { arc });
  // 弓不能往天上射：仰角超過上限時，這種射法就射不到
  if (ranged.pitchLimit !== undefined && Math.abs(pitchOf(solved.launch)) > ranged.pitchLimit) return fail('outOfRange', { arc });
  if (arc === 'direct' && !canSee(shooter, target, w.terrain, w.obstacles)) return fail('noSight', { arc });
  const { launch } = solved;
  // 預判目標會跑到自己附近時，箭會落回自己身上，所以和敵人太近一樣不射
  if (Math.hypot(solved.aim.x - shooter.pos.x, solved.aim.y - shooter.pos.y) - shooter.def.radius < ranged.minRange) {
    return fail('tooClose', { arc });
  }
  const trace = traceArc(from, launch, w.terrain, w.obstacles);
  const flat = Math.sqrt((solved.aim.x - from.x) ** 2 + (solved.aim.y - from.y) ** 2);
  const spreadRadius = flat * Math.tan(spreadOf(shooter));
  const blast = ranged.blast ? { pos: { x: solved.aim.x, y: solved.aim.y }, radius: ranged.blast.radius } : null;
  const base = { arc, launch, points: trace.points, spreadRadius, blast };
  if (trace.blockedAt) return fail('blocked', { ...base, blockedAt: trace.blockedAt });
  const path = friendlyRisk(w, shooter, from, launch, trace.points, spreadOf(shooter));
  // 會炸到隊友或自己就不投擲；不考慮掩護，寧可保守一點
  const caught = blast ? alliesNear(w, shooter.team, blast.pos, blast.radius + spreadRadius * BLAST_RULES.spreadMargin) : [];
  const risk = caught.length > 0 ? 1 : path.risk;
  const allies = [...new Set([...path.allies, ...caught])].sort((a, b) => a - b);
  if (risk > AIM_RULES.maxFriendlyRisk) return fail('unsafe', { ...base, risk, allies });
  return { ...base, ok: true, reason: null, blockedAt: null, risk, allies };
}

/** 實際的偏差：站在沼澤或河流裡比較不準（SPEC §3.8） */
export function spreadOf(u: UnitState): number {
  // 必中，或屏息時站著不動夠久：沒有散布（SPEC §19.8）
  if (u.effects.some((e) => e.source === 'trueShot')) return 0;
  if (hasTag(u, 'steadyAim') && u.plantedTicks >= BODY_RULES.braceTicks) return 0;
  const spread = u.def.ranged?.spread ?? 0;
  return u.mired ? spread * SURFACE_RULES.spreadFactor : spread;
}

/** 出手仰角（弧度）；往下射是負的 */
export function pitchOf(launch: Pick<Launch, 'velocity'>): number {
  return Math.atan2(launch.velocity.z, Math.hypot(launch.velocity.x, launch.velocity.y));
}

/** 身體有任何部分在範圍內的隊友 */
export function alliesNear(w: Pick<CombatWorld, 'active'>, team: UnitState['team'], p: Vec2, range: number): number[] {
  return w.active
    .filter((u) => u.team === team && Math.sqrt((u.pos.x - p.x) ** 2 + (u.pos.y - p.y) ** 2) - u.def.radius <= range)
    .map((u) => u.id);
}

/**
 * 估計打到隊友的風險：彈道離隊友越近、距離越遠（散布越大），風險越高。
 * 也會檢查目標後方一小段，因為箭可能從目標旁邊飛過。
 */
function friendlyRisk(
  w: AimWorld,
  shooter: UnitState,
  from: Vec3,
  launch: Launch,
  points: readonly Vec3[],
  spread: number,
): { risk: number; allies: number[] } {
  const flat = Math.sqrt(launch.velocity.x ** 2 + launch.velocity.y ** 2);
  const path = [...points, positionAt(from, launch.velocity, launch.time + AIM_RULES.overshoot / flat)];
  const end = path[path.length - 1]!;
  const dx = end.x - from.x;
  const dy = end.y - from.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  let safe = 1;
  const allies: number[] = [];
  for (const a of w.active) {
    if (a.team !== shooter.team || a === shooter) continue;
    const ax = a.pos.x - from.x;
    const ay = a.pos.y - from.y;
    const distance = Math.sqrt(ax * ax + ay * ay);
    // 離手的一小段距離內，箭不會碰到緊鄰的隊友
    if (distance <= PROJECTILE_RULES.neighborDistance) continue;
    const sigma = 0.15 + distance * spread * 0.45;
    const along = (ax * dx + ay * dy) / length;
    const side = Math.abs(ax * dy - ay * dx) / length;
    if (along < 0 || along > length + 1 || side > a.def.radius + sigma * 3) continue;
    const capsule = { foot: bodyPoint(w, a.pos, 0), radius: a.def.radius, height: a.def.bodyHeight };
    let gap = Infinity;
    for (let i = 1; i < path.length && gap > 0; i++) gap = Math.min(gap, segmentCapsuleGap(path[i - 1]!, path[i]!, capsule));
    const chance = Math.exp(-0.5 * (gap / sigma) ** 2);
    if (chance < MIN_SHOWN_RISK) continue;
    safe *= 1 - Math.min(chance, 1);
    allies.push(a.id);
  }
  const own = shooterRisk(w, shooter, path, spread);
  if (own >= MIN_SHOWN_RISK) {
    safe *= 1 - Math.min(own, 1);
    allies.push(shooter.id);
  }
  return { risk: 1 - safe, allies };
}

/**
 * 箭會不會落回射手身上。離手的一小段距離內不會碰到射手，之後就和其他人一樣。
 * 偏差依箭飛到那一點的距離估計：剛離手時很小，高高拋起再落下時就很大。
 */
function shooterRisk(w: AimWorld, shooter: UnitState, path: readonly Vec3[], spread: number): number {
  const capsule = { foot: bodyPoint(w, shooter.pos, 0), radius: shooter.def.radius, height: shooter.def.bodyHeight };
  let travelled = 0;
  let worst = 0;
  for (let i = 1; i < path.length; i++) {
    const b = path[i]!;
    let a = path[i - 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const before = travelled;
    travelled += length;
    if (travelled <= PROJECTILE_RULES.safeDistance) continue;
    // 跨過保護距離的那一段，只檢查保護距離之後的部分
    if (before < PROJECTILE_RULES.safeDistance && length > 0) {
      const t = (PROJECTILE_RULES.safeDistance - before) / length;
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    const sigma = 0.15 + travelled * spread * 0.45;
    worst = Math.max(worst, Math.exp(-0.5 * (segmentCapsuleGap(a, b, capsule) / sigma) ** 2));
  }
  return worst;
}
