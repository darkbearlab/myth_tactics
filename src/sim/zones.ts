import { TICK_RATE } from './constants';
import type { ZoneKind } from './data/zones';
import { ZONE_DEFS } from './data/zones';
import type { Team } from './data/units';
import type { Vec2 } from './math';
import type { StateHasher } from './stateHash';

/** 一塊暫時的地面效果（SPEC §20） */
export interface ZoneView {
  readonly id: number;
  readonly kind: ZoneKind;
  readonly center: Vec2;
  readonly radius: number;
  /** 放出效果的人和他的隊伍 */
  readonly ownerId: number;
  readonly team: Team;
  /** 到哪一拍結束（不含） */
  readonly until: number;
}

/** 戰場上所有的暫時地面效果；依建立順序處理 */
export class Zones {
  private nextId = 1;
  list: ZoneView[] = [];

  add(kind: ZoneKind, center: Vec2, radius: number, ownerId: number, team: Team, tick: number): ZoneView {
    const zone = { id: this.nextId++, kind, center: { x: center.x, y: center.y }, radius, ownerId, team, until: tick + Math.round(ZONE_DEFS[kind].duration * TICK_RATE) };
    this.list.push(zone);
    return zone;
  }

  /** 移除到期的效果 */
  expire(tick: number): void {
    if (this.list.some((z) => z.until <= tick)) this.list = this.list.filter((z) => z.until > tick);
  }

  /** 這個人站在哪些會影響他的效果裡 */
  affecting(pos: Vec2, team: Team): ZoneView[] {
    return this.list.filter((z) => {
      if (ZONE_DEFS[z.kind].affects === 'foes' && z.team === team) return false;
      return (pos.x - z.center.x) ** 2 + (pos.y - z.center.y) ** 2 <= z.radius * z.radius;
    });
  }

  hashInto(h: StateHasher): void {
    h.num(this.nextId).num(this.list.length);
    for (const z of this.list) h.num(z.id).str(z.kind).num(z.center.x).num(z.center.y).num(z.radius).num(z.ownerId).str(z.team).num(z.until);
  }
}
