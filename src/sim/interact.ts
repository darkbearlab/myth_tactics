import { TICK_RATE } from './constants';
import { SCRIPT_RULES } from './data/script';
import type { RejectReason, SimEvent } from './events';
import type { Vec2 } from './math';
import type { NavGrid } from './nav/grid';
import type { ObjectView, WorldObjects } from './objects';
import { boxDistance } from './objects';
import type { UnitState } from './unit';
import { standHere } from './unit';

/** 一個人正在做的互動：先走過去，到了才開始計時 */
export interface InteractTask {
  readonly object: string;
  /** 還要幾拍；null 代表還在走過去 */
  ticksLeft: number | null;
  /** 互動總共要幾拍 */
  readonly total: number;
  /** 開始計時時的生命；受傷就中斷 */
  hpAtStart: number;
}

export interface InteractWorld {
  readonly active: readonly UnitState[];
  readonly grid: NavGrid;
  readonly objects: WorldObjects;
  emit(e: SimEvent): void;
  /** 讓一個人自己走到某處；走不到時回傳 false */
  moveAlone(u: UnitState, point: Vec2): boolean;
  /** 離開目前的移動 */
  release(u: UnitState): void;
  /** 互動完成 */
  done(u: UnitState, o: ObjectView): void;
}

/** 物件朝外的方向：門只有兩面（看門板較長的方向），其他物件朝向這個人 */
function outward(o: ObjectView, from: Vec2): Vec2 {
  const c = o.def.pos;
  if (o.door) {
    if (o.def.w >= o.def.h) return { x: 0, y: from.y >= c.y ? 1 : -1 };
    return { x: from.x >= c.x ? 1 : -1, y: 0 };
  }
  const dx = from.x - c.x;
  const dy = from.y - c.y;
  const d = Math.hypot(dx, dy);
  return d > 1e-6 ? { x: dx / d, y: dy / d } : { x: 0, y: -1 };
}

/** 方塊上離 p 最近的點 */
export function closestOnBox(p: Vec2, o: { x: number; y: number; w: number; h: number }): Vec2 {
  return { x: Math.min(Math.max(p.x, o.x), o.x + o.w), y: Math.min(Math.max(p.y, o.y), o.y + o.h) };
}

/** 從 from 這一側靠近物件要站的位置；站不到時回傳 null */
export function standPoint(grid: NavGrid, o: ObjectView, from: Vec2, radius: number, gap: number): Vec2 | null {
  const n = outward(o, from);
  const b = o.box;
  const out = radius + gap;
  let p: Vec2;
  if (o.door) {
    // 門：站在門板這一面的前方，沿著門板找離自己最近的位置
    const c = closestOnBox(from, b);
    p = n.y !== 0 ? { x: c.x, y: (n.y > 0 ? b.y + b.h : b.y) + n.y * out } : { x: (n.x > 0 ? b.x + b.w : b.x) + n.x * out, y: c.y };
  } else {
    const d = Math.max(o.def.w, o.def.h) / 2 + out;
    p = { x: o.def.pos.x + n.x * d, y: o.def.pos.y + n.y * d };
  }
  return grid.nearestOpen(p, grid.componentAt(from.x, from.y), SCRIPT_RULES.standSearch);
}

/** 身體邊緣碰得到物件 */
export const canTouch = (u: UnitState, o: ObjectView, reach = SCRIPT_RULES.reach): boolean => boxDistance(u.pos, o.box) <= u.def.radius + reach;

/**
 * 和物件互動（SPEC §22）：玩家右鍵點物件，選到的人裡最近的一個走過去，花幾秒完成。
 * 被打、受傷、另外下令、潰散或被撲倒都會中斷。
 */
export class Interactions {
  /** 下令互動；回傳不能互動的原因，可以時回傳 null */
  order(w: InteractWorld, units: readonly UnitState[], objectId: string): RejectReason | null {
    const o = w.objects.find(objectId);
    if (!o) return 'badObject';
    if (o.door?.locked) return 'locked';
    if (!w.objects.usable(o)) return 'badObject';
    // 選到的人裡離物件最近的一個；同樣近時編號小的優先
    const ranked = [...units].sort((a, b) => boxDistance(a.pos, o.box) - boxDistance(b.pos, o.box) || a.id - b.id);
    for (const u of ranked) {
      if (canTouch(u, o)) {
        this.begin(w, u, o.def.id);
        return null;
      }
      const spot = standPoint(w.grid, o, u.pos, u.def.radius, SCRIPT_RULES.standGap);
      if (!spot || !w.moveAlone(u, spot)) continue;
      u.task = { object: o.def.id, ticksLeft: null, total: Math.max(1, Math.round(o.def.seconds * TICK_RATE)), hpAtStart: u.hp };
      return null;
    }
    return 'unreachable';
  }

  private begin(w: InteractWorld, u: UnitState, objectId: string): void {
    const o = w.objects.find(objectId)!;
    w.release(u);
    standHere(u);
    const ticks = Math.max(1, Math.round(o.def.seconds * TICK_RATE));
    u.task = { object: objectId, ticksLeft: ticks, total: ticks, hpAtStart: u.hp };
    w.emit({ type: 'interactStarted', unitId: u.id, object: objectId, ticks });
  }

  private stop(w: InteractWorld, u: UnitState): void {
    const t = u.task!;
    u.task = null;
    // 還在走過去時取消，不算開始過，不用提示
    if (t.ticksLeft !== null) w.emit({ type: 'interactStopped', unitId: u.id, object: t.object });
  }

  /** 每拍推進；在交戰行為之後呼叫，被打或開始交戰的人會中斷 */
  update(w: InteractWorld): void {
    for (const u of w.active) {
      const t = u.task;
      if (!t) continue;
      const o = w.objects.find(t.object);
      if (!o || !w.objects.usable(o) || u.routed || u.pinnedBy !== null || u.action !== null || u.foe !== null || u.flee !== null) {
        this.stop(w, u);
        continue;
      }
      if (t.ticksLeft === null) {
        if (canTouch(u, o)) this.begin(w, u, t.object);
        // 走到了卻碰不到，或走不到
        else if (u.groupId === null) this.stop(w, u);
        continue;
      }
      if (u.hp < t.hpAtStart) {
        this.stop(w, u);
        continue;
      }
      const c = closestOnBox(u.pos, o.box);
      u.aimFacing = Math.atan2(c.y - u.pos.y, c.x - u.pos.x);
      if (--t.ticksLeft > 0) continue;
      u.task = null;
      u.aimFacing = null;
      w.done(u, o);
    }
  }
}
