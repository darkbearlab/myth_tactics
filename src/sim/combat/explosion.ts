import { BLAST_RULES } from '../data/combat';
import type { BlastDef } from '../data/units';
import type { Vec3 } from '../math';
import { clamp } from '../math';
import type { UnitState } from '../unit';
import { lineClear } from './sight';
import type { CombatWorld } from './world';
import { bodyPoint } from './world';

type BlastWorld = Pick<CombatWorld, 'terrain' | 'obstacles'>;

/** 爆炸中心：從碰撞表面稍微退開並抬高，避免一開始就被同一個表面擋住 */
export function blastCenter(w: BlastWorld, point: Vec3, velocity: Vec3 | null): Vec3 {
  const speed = velocity ? Math.sqrt(velocity.x ** 2 + velocity.y ** 2 + velocity.z ** 2) : 0;
  const k = velocity && speed > 0 ? BLAST_RULES.pullBack / speed : 0;
  const x = point.x - (velocity?.x ?? 0) * k;
  const y = point.y - (velocity?.y ?? 0) * k;
  const z = point.z - (velocity?.z ?? 0) * k;
  return { x, y, z: Math.max(z, w.terrain.heightAt(x, y) + BLAST_RULES.lift) };
}

/**
 * 單位會受到多少比例的傷害：中心是 1，邊緣是 blast.edge，範圍外是 0。
 * 身體的取樣點全都被地形或障礙物擋住時，不會受傷；其他單位不會擋住爆炸。
 */
export function blastShare(w: BlastWorld, center: Vec3, blast: BlastDef, u: UnitState): number {
  const foot = bodyPoint(w, u.pos, 0);
  const low = foot.z + u.def.radius;
  const high = Math.max(low, foot.z + u.def.bodyHeight - u.def.radius);
  const dz = center.z - clamp(center.z, low, high);
  const d = Math.sqrt((center.x - foot.x) ** 2 + (center.y - foot.y) ** 2 + dz * dz);
  const gap = Math.max(0, d - u.def.radius);
  if (gap > blast.radius) return 0;
  const exposed = BLAST_RULES.bodySamples.some((s) =>
    lineClear(center, { x: foot.x, y: foot.y, z: foot.z + u.def.bodyHeight * s }, w.terrain, w.obstacles),
  );
  return exposed ? 1 - (1 - blast.edge) * (gap / blast.radius) : 0;
}
