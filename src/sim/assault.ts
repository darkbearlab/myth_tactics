import type { MoveCommand } from './commands';
import { ENGAGE_RULES } from './data/combat';
import type { StateHasher } from './stateHash';
import { distance } from './steering';
import type { UnitState } from './unit';
import { resetTravel, standHere } from './unit';

/** 每隔幾拍檢查一次有沒有接觸敵人 */
const CHECK_INTERVAL = 5;
/** 接戰這麼久都沒有人出手，就先繼續前進（例如敵人在走不到的地方） */
const IDLE_LIMIT = 360;
/** 這種情況下，前進多久後才會再次接戰 */
const PUSH_ON_TICKS = 120;

interface AssaultOrder {
  readonly id: number;
  readonly cmd: MoveCommand;
  fighting: boolean;
  calmTicks: number;
  idleTicks: number;
  ignoreUntil: number;
}

export interface AssaultWorld {
  readonly tick: number;
  readonly active: readonly UnitState[];
  find(id: number): UnitState | undefined;
  /** 讓單位離開目前的行軍隊伍 */
  release(u: UnitState): void;
  /** 用同一個目的地重新出發；不能出發時回傳 false */
  resume(cmd: MoveCommand, units: readonly UnitState[]): boolean;
}

/**
 * 攻擊移動（SPEC §5.1）：前進 → 遇敵接戰 → 附近沒有敵人後繼續前進。
 * 抵達目的地後，這個指令就結束。
 */
export class Assaults {
  private list: AssaultOrder[] = [];
  private nextId = 1;

  begin(cmd: MoveCommand, units: readonly UnitState[]): void {
    const id = this.nextId++;
    this.list.push({ id, cmd, fighting: false, calmTicks: 0, idleTicks: 0, ignoreUntil: 0 });
    for (const u of units) u.assaultId = id;
  }

  update(w: AssaultWorld): void {
    if (w.tick % CHECK_INTERVAL !== 0) return;
    this.list = this.list.filter((order) => {
      const members = w.active.filter((u) => u.assaultId === order.id);
      if (members.length === 0) return false;
      const keep = order.fighting ? this.fight(w, order, members) : this.march(w, order, members);
      if (!keep) {
        for (const u of members) {
          u.assaultId = null;
          u.assaulting = false;
        }
      }
      return keep;
    });
  }

  private contact(w: AssaultWorld, members: readonly UnitState[], extra: number): boolean {
    const onlyArchers = members.every((u) => u.def.ranged);
    const range = (onlyArchers ? ENGAGE_RULES.archerContactRadius : ENGAGE_RULES.contactRadius) + extra;
    return members.some((u) => w.active.some((e) => e.team !== u.team && distance(e.pos, u.pos) <= range));
  }

  private march(w: AssaultWorld, order: AssaultOrder, members: readonly UnitState[]): boolean {
    if (w.tick >= order.ignoreUntil && this.contact(w, members, 0)) {
      for (const u of members) {
        w.release(u);
        standHere(u);
        u.assaulting = true;
        u.anchor = u.pos;
      }
      order.fighting = true;
      order.calmTicks = 0;
      order.idleTicks = 0;
      return true;
    }
    return members.some((u) => u.groupId !== null);
  }

  private fight(w: AssaultWorld, order: AssaultOrder, members: readonly UnitState[]): boolean {
    const acting = members.some((u) => u.action !== null);
    order.idleTicks = acting ? 0 : order.idleTicks + CHECK_INTERVAL;
    // 離開接戰範圍要更遠一點，避免一直切換
    order.calmTicks = acting || this.contact(w, members, 3) ? 0 : order.calmTicks + CHECK_INTERVAL;
    const stalled = order.idleTicks >= IDLE_LIMIT;
    if (order.calmTicks < ENGAGE_RULES.calmTicks && !stalled) return true;
    for (const u of members) {
      u.assaulting = false;
      u.foe = null;
      u.aimFacing = null;
      u.target = null;
      resetTravel(u);
    }
    order.fighting = false;
    order.ignoreUntil = stalled ? w.tick + PUSH_ON_TICKS : 0;
    if (w.resume(order.cmd, members)) return true;
    for (const u of members) standHere(u);
    return false;
  }

  hashInto(h: StateHasher): void {
    h.num(this.nextId).num(this.list.length);
    for (const o of this.list) {
      h.num(o.id).num(o.cmd.point.x).num(o.cmd.point.y).bool(o.fighting).num(o.calmTicks).num(o.idleTicks).num(o.ignoreUntil);
    }
  }
}
