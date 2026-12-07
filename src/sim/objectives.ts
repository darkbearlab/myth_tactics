import { TICK_RATE } from './constants';
import type { ObjectiveDef, Zone } from './data/objectives';
import type { SquadSetup } from './data/squads';
import type { SimEvent } from './events';
import type { StateHasher } from './stateHash';
import { distance } from './steering';
import type { UnitState } from './unit';

/** 外部可讀的目標進度 */
export interface ObjectiveView {
  readonly def: ObjectiveDef;
  readonly done: boolean;
  /** 占領：各區域的進度（0～1）；1 代表已經占領 */
  readonly zones: readonly number[];
  /** 打倒：還活著的目標單位，包括還沒進場的增援 */
  readonly targets: readonly number[];
  /** 撤離：目前在區域內的我方人數，以及出口附近的敵人數 */
  readonly inside: number;
  readonly blockers: number;
  /** 護送、保護：還活著的被護送（保護）者人數 */
  readonly escorted: number;
}

interface ObjectiveState extends ObjectiveView {
  done: boolean;
  /** 各區域累計占領的拍數 */
  readonly held: number[];
  zones: number[];
  targets: number[];
  inside: number;
  blockers: number;
  escorted: number;
  /** 護送：曾經同時在場的被護送者最多幾人 */
  seen: number;
}

export interface ObjectiveWorld {
  /** 在場的單位 */
  readonly active: readonly UnitState[];
  readonly squads: readonly SquadSetup[];
  /** 還沒陣亡，包括還沒進場的增援 */
  isAlive(id: number): boolean;
  emit(e: SimEvent): void;
}

const inZone = (u: UnitState, z: Zone): boolean => distance(u.pos, z.center) <= z.radius;

/** 關卡目標的進度和勝敗條件。只有玩家需要完成目標。 */
export class Objectives {
  private readonly list: ObjectiveState[];
  /** 腳本已經完成的腳本目標 */
  private readonly scripted = new Set<string>();

  constructor(defs: readonly ObjectiveDef[]) {
    this.list = defs.map((def) => {
      const count = def.type === 'capture' ? def.zones.length : 0;
      return { def, done: false, held: new Array<number>(count).fill(0), zones: new Array<number>(count).fill(0), targets: [], inside: 0, blockers: 0, escorted: 0, seen: 0 };
    });
  }

  get all(): readonly ObjectiveView[] {
    return this.list;
  }

  /** 腳本完成腳本目標；下一次 update 時標成完成 */
  markScript(id: string): void {
    this.scripted.add(id);
  }

  /** 保護不會完成，也不擋住勝利 */
  get complete(): boolean {
    return this.list.every((o) => o.done || o.def.type === 'protect');
  }

  /** 生還人數已經不夠撤離，或被護送的人已經不夠 */
  failed(active: readonly UnitState[]): boolean {
    const alive = active.filter((u) => u.team === 'player').length;
    return this.list.some((o) => {
      if (o.done) return false;
      if (o.def.type === 'escape') return alive < o.def.minimum;
      if (o.def.type === 'escort') return o.seen >= o.def.need && o.escorted < o.def.need;
      if (o.def.type === 'protect') return o.seen > 0 && o.escorted < (o.def.need ?? o.seen);
      return false;
    });
  }

  /** 更新不會累計的資料；開場時也要先算一次，暫停中才看得到 */
  refresh(w: Omit<ObjectiveWorld, 'emit'>): void {
    const mine = w.active.filter((u) => u.team === 'player');
    for (const o of this.list) {
      const { def } = o;
      if (o.done) continue;
      if (def.type === 'defeat') {
        o.targets = w.squads.filter((s) => def.squads.includes(s.id)).flatMap((s) => s.unitIds.filter((id) => w.isAlive(id)));
      } else if (def.type === 'escape') {
        o.inside = mine.filter((u) => inZone(u, def.zone)).length;
        o.blockers = w.active.filter((u) => u.team === 'enemy' && distance(u.pos, def.zone.center) <= def.clear).length;
      } else if (def.type === 'escort') {
        const escorted = mine.filter((u) => u.label === def.label);
        o.escorted = escorted.length;
        o.seen = Math.max(o.seen, escorted.length);
        o.inside = escorted.filter((u) => inZone(u, def.zone)).length;
      } else if (def.type === 'protect') {
        o.escorted = mine.filter((u) => u.label !== null && def.labels.includes(u.label)).length;
        o.seen = Math.max(o.seen, o.escorted);
      }
    }
  }

  update(w: ObjectiveWorld): void {
    this.refresh(w);
    this.list.forEach((o, index) => {
      // 完成後就不再改變
      if (o.done) return;
      o.done = this.check(w, o, index);
      if (o.done) w.emit({ type: 'objectiveDone', index });
    });
  }

  private check(w: ObjectiveWorld, o: ObjectiveState, index: number): boolean {
    const { def } = o;
    const mine = w.active.filter((u) => u.team === 'player');
    switch (def.type) {
      case 'capture': {
        const full = Math.max(1, Math.round(def.holdSeconds * TICK_RATE));
        def.zones.forEach((zone, i) => {
          if (o.held[i]! >= full) return;
          if (!mine.some((u) => inZone(u, zone))) o.held[i] = 0;
          // 區域內還有敵人時暫停，不會歸零
          else if (!w.active.some((u) => u.team === 'enemy' && inZone(u, zone))) o.held[i]!++;
          if (o.held[i]! >= full) w.emit({ type: 'zoneTaken', index, zone: i });
        });
        o.zones = o.held.map((h) => h / full);
        return o.held.filter((h) => h >= full).length >= def.need;
      }
      case 'defeat':
        return o.targets.length === 0;
      case 'escape':
        return (
          this.list.every((other) => other === o || other.done) &&
          o.blockers === 0 &&
          o.inside === mine.length &&
          o.inside >= def.minimum
        );
      case 'escort':
        return o.inside >= def.need;
      case 'protect':
        return false;
      case 'script':
        return this.scripted.has(def.id);
    }
  }

  hashInto(h: StateHasher): void {
    h.num(this.list.length);
    for (const o of this.list) {
      h.str(o.def.type).bool(o.done).num(o.inside).num(o.blockers).num(o.targets.length).num(o.escorted).num(o.seen);
      for (const t of o.held) h.num(t);
    }
    for (const id of this.scripted) h.str(id);
  }
}
