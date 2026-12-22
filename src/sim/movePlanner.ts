import type { FormationCommand } from './commands';
import type { HaltReason, RejectReason } from './events';
import type { PlannedSlot, SlotOffset } from './formation/slots';
import type { RankOptions } from './data/formations';
import { SHOOTER_PLACES } from './data/formations';
import type { UnitKind } from './data/units';
import { arrangeFormation } from './formation/ranks';
import { placeSlots } from './formation/slots';
import type { Vec2 } from './math';
import type { NavGrid } from './nav/grid';
import { CELL_STEEP } from './nav/grid';
import { distance } from './steering';
import type { TerrainQuery } from './terrain/heightfield';
import type { UnitState } from './unit';

export type MovePlan =
  | {
      readonly ok: true;
      readonly units: readonly UnitState[];
      readonly excluded: readonly { readonly unit: UnitState; readonly reason: HaltReason }[];
      readonly center: Vec2;
      readonly facing: number;
      readonly offsets: readonly SlotOffset[];
      /** 照前後排偏好排時，每個站位是哪個兵種的；重新整隊時照這個分配。照兵種順序排時是 null */
      readonly offsetKinds: readonly UnitKind[] | null;
      readonly slots: readonly PlannedSlot[];
    }
  | { readonly ok: false; readonly reason: RejectReason };

export function centroid(units: readonly UnitState[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const u of units) {
    x += u.pos.x;
    y += u.pos.y;
  }
  return { x: x / units.length, y: y / units.length };
}

/** 距離相同時，使用編號較小的人 */
export function nearestTo(units: readonly UnitState[], p: Vec2): UnitState {
  return units.reduce((best, u) => (distance(u.pos, p) < distance(best.pos, p) ? u : best));
}

function validRanks(r: RankOptions | undefined): boolean {
  return r === undefined || (typeof r === 'object' && r !== null && typeof r.reachBehind === 'boolean' && SHOOTER_PLACES.includes(r.shooters));
}

function isOptionalNumber(v: number | null): boolean {
  return v === null || Number.isFinite(v);
}

/** 移動時面向前進方向；原地變換陣型或距離很短時，維持多數人的面向 */
function defaultFacing(moving: boolean, units: readonly UnitState[], from: Vec2, to: Vec2): number {
  if (moving && distance(from, to) > 0.5) return Math.atan2(to.y - from.y, to.x - from.x);
  let x = 0;
  let y = 0;
  for (const u of units) {
    x += Math.cos(u.postFacing);
    y += Math.sin(u.postFacing);
  }
  return x * x + y * y > 1e-6 ? Math.atan2(y, x) : units[0]!.postFacing;
}

/**
 * 計算移動或變換陣型的站位。下令和預覽都使用這一段，所以兩者的站位規則相同。
 * units 是收到指令的人，active 是所有在場的人。
 */
export function planMove(
  grid: NavGrid,
  terrain: TerrainQuery,
  active: readonly UnitState[],
  cmd: FormationCommand,
  units: readonly UnitState[],
): MovePlan {
  if (units.length === 0) return { ok: false, reason: 'noUnits' };
  if (!isOptionalNumber(cmd.facing) || !isOptionalNumber(cmd.width) || (cmd.width !== null && cmd.width < 0) || !validRanks(cmd.ranks)) {
    return { ok: false, reason: 'invalid' };
  }
  const from = centroid(units);
  const moving = cmd.type !== 'setFormation';
  let center: Vec2;
  if (moving) {
    center = cmd.point;
    // NaN 的比較結果都是 false，所以不合法的數字也會在這裡被擋下
    if (!terrain.contains(center.x, center.y)) return { ok: false, reason: 'outOfBounds' };
    if (!grid.isWalkable(center.x, center.y)) {
      const steep = grid.state[grid.indexAt(center.x, center.y)] === CELL_STEEP;
      return { ok: false, reason: steep ? 'tooSteep' : 'blockedGround' };
    }
  } else {
    // 隊伍中心可能剛好在障礙物裡，這時改用離中心最近的人
    center = grid.isWalkable(from.x, from.y) ? from : nearestTo(units, from).pos;
  }

  const component = grid.componentAt(center.x, center.y);
  const reachable = units.filter((u) => grid.componentAt(u.pos.x, u.pos.y) === component);
  if (reachable.length === 0) return { ok: false, reason: 'unreachable' };

  const facing = cmd.facing ?? defaultFacing(moving, reachable, from, center);
  const arranged = arrangeFormation(reachable, cmd.formation, cmd.width, cmd.ranks);
  const ranked = arranged.units;
  const offsets = arranged.offsets;
  const ordered = new Set(reachable);
  // 沒有收到指令的人，使用他們應該站的位置；正在移動的人也不會被搶走站位
  const others = active.filter((u) => !ordered.has(u)).map((u) => u.post);
  const slots = placeSlots(grid, ranked.map((u) => u.def.kind), offsets, center, facing, others);
  const placed = ranked.slice(0, slots.length);
  if (placed.length === 0) return { ok: false, reason: 'blockedGround' };
  return {
    ok: true,
    units: placed,
    excluded: [
      ...units.filter((u) => !ordered.has(u)).map((unit) => ({ unit, reason: 'unreachable' as const })),
      ...ranked.slice(slots.length).map((unit) => ({ unit, reason: 'noSlot' as const })),
    ],
    center,
    facing,
    offsets: offsets.slice(0, placed.length),
    offsetKinds: arranged.ranked ? placed.map((u) => u.def.kind) : null,
    slots,
  };
}
