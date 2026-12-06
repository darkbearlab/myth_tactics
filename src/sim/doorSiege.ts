import { MELEE_RULES } from './data/combat';
import { SCRIPT_RULES } from './data/script';
import type { Combat } from './combat/combat';
import { bearing } from './combat/world';
import type { Vec2 } from './math';
import { wrapAngle } from './math';
import type { NavGrid } from './nav/grid';
import { closestOnBox, standPoint } from './interact';
import type { WorldObjects } from './objects';
import { boxDistance } from './objects';
import type { UnitState } from './unit';
import { canShoot, standHere } from './unit';

/**
 * 敵人打破擋路的門（設計師在 2026-12-07 選了「敵人會打破門」，SPEC §22）。
 * 指揮官發現追的人在門的另一邊時，叫近戰的人去打門；附近有打得到的人時，交戰優先。
 * 回傳 true 代表這一拍在打門或走向門。
 */
export function bashDoor(objects: WorldObjects, grid: NavGrid, combat: Combat, u: UnitState): boolean {
  if (u.bash === null) return false;
  const o = objects.find(u.bash);
  if (!o || o.door?.state !== 'closed' || canShoot(u)) {
    // 門開了或破了：停在原地，等指揮官重新下令
    u.bash = null;
    standHere(u);
    return false;
  }
  u.foe = null;
  const at = closestOnBox(u.pos, o.box);
  if (boxDistance(u.pos, o.box) > u.def.radius + u.def.melee.reach) {
    // 走到門前；站不到時放棄
    const spot = standPoint(grid, o, u.pos, u.def.radius, u.def.melee.reach * 0.5);
    if (!spot) {
      u.bash = null;
      standHere(u);
      return false;
    }
    u.aimFacing = null;
    u.target = spot;
    return true;
  }
  u.target = null;
  u.aimFacing = bearing(u.pos, at);
  if (Math.abs(wrapAngle(u.aimFacing - u.facing)) <= MELEE_RULES.facingAngle) combat.startDoorHit(u, o.def.id, at);
  return true;
}

/**
 * 從 from 走不到 to 時，找一扇擋在中間的關著的門：門的一側在 from 所在的區域。
 * 另一側通到 to 所在區域的門優先，其次是離兩邊加起來最近的門。找不到時回傳 null。
 */
export function doorToward(objects: WorldObjects, grid: NavGrid, from: Vec2, to: Vec2): string | null {
  const mine = grid.componentAt(from.x, from.y);
  const theirs = grid.componentAt(to.x, to.y);
  if (mine < 0 || mine === theirs) return null;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const o of objects.closedDoors) {
    const c = o.def.pos;
    const d = Math.hypot(c.x - from.x, c.y - from.y);
    if (d > SCRIPT_RULES.doorSearch) continue;
    // 門板兩側往外 1.2 m 的點
    const across = o.def.w >= o.def.h ? { x: 0, y: o.def.h / 2 + 1.2 } : { x: o.def.w / 2 + 1.2, y: 0 };
    const sides = [grid.componentAt(c.x + across.x, c.y + across.y), grid.componentAt(c.x - across.x, c.y - across.y)];
    // 門的一側要是自己這邊，而且兩側真的被門隔開
    if (!sides.includes(mine) || sides[0] === sides[1]) continue;
    const score = d + Math.hypot(c.x - to.x, c.y - to.y) - (sides.includes(theirs) ? 1000 : 0);
    if (score < bestScore) {
      best = o.def.id;
      bestScore = score;
    }
  }
  return best;
}
