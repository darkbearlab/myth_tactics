import type { Command } from '../commands';
import { TICK_RATE } from '../constants';
import type { SquadSetup } from '../data/squads';
import { COMMANDER } from '../data/squads';
import type { Vec2 } from '../math';
import type { NavGrid } from '../nav/grid';
import type { StateHasher } from '../stateHash';
import { distance } from '../steering';
import type { UnitState } from '../unit';

/** 指揮官只能讀取目前的戰況，看不到還沒執行的指令 */
export interface CommanderWorld {
  readonly tick: number;
  readonly active: readonly UnitState[];
  readonly grid: NavGrid;
  find(id: number): UnitState | undefined;
}

interface SquadMind {
  readonly squad: SquadSetup;
  /** 上次下令前往的位置 */
  goal: Vec2 | null;
  routeIndex: number;
  /** 繞行或等待已經結束，開始進攻 */
  released: boolean;
  damageSeen: number;
  provokedUntil: number;
  /** 進場時間（拍）；等待時間從這時開始計算 */
  arrivedAt: number;
}

function centroid(units: readonly UnitState[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const u of units) {
    x += u.pos.x;
    y += u.pos.y;
  }
  return { x: x / units.length, y: y / units.length };
}

function nearest(units: readonly UnitState[], p: Vec2): UnitState | undefined {
  let best: UnitState | undefined;
  for (const u of units) if (!best || distance(u.pos, p) < distance(best.pos, p)) best = u;
  return best;
}

/** 依任務指揮各小隊（SPEC §8.1）。只產生一般指令，不直接改變戰況。 */
export class Commander {
  private readonly minds: SquadMind[];

  constructor(squads: readonly SquadSetup[]) {
    this.minds = squads.map((squad) => ({
      squad,
      goal: null,
      routeIndex: 0,
      released: false,
      damageSeen: 0,
      provokedUntil: 0,
      arrivedAt: -1,
    }));
  }

  update(w: CommanderWorld): Command[] {
    const out: Command[] = [];
    this.minds.forEach((m, i) => {
      if ((w.tick + i * 11) % COMMANDER.interval !== 0) return;
      const members = this.members(w, m.squad);
      if (members.length === 0) return;
      if (m.arrivedAt < 0) m.arrivedAt = w.tick;
      this.notice(w, m, members);
      const cmd = this.decide(w, m, members);
      if (cmd) out.push(cmd);
    });
    return out;
  }

  private members(w: CommanderWorld, squad: SquadSetup): UnitState[] {
    return squad.unitIds.map((id) => w.find(id)).filter((u): u is UnitState => u !== undefined);
  }

  /** 生命減少就代表受到攻擊；用在場成員計算，有人陣亡也算 */
  private notice(w: CommanderWorld, m: SquadMind, members: readonly UnitState[]): void {
    const lost = m.squad.unitIds.length * 1000 - members.reduce((s, u) => s + 1000 - u.record.damageTaken, 0);
    if (lost > m.damageSeen) m.provokedUntil = w.tick + COMMANDER.provokedTicks;
    m.damageSeen = lost;
  }

  private decide(w: CommanderWorld, m: SquadMind, members: readonly UnitState[]): Command | null {
    const enemies = w.active.filter((u) => u.team !== m.squad.team);
    if (enemies.length === 0) return null;
    const center = centroid(members);
    const provoked = w.tick < m.provokedUntil;
    const { mission } = m.squad;
    switch (mission.type) {
      case 'defend':
        return this.defend(w, m, members, enemies, center, provoked ? COMMANDER.provokedRadius : mission.radius);
      case 'attack':
        m.released ||= this.ready(w, m, enemies, center, mission.delay, provoked);
        return m.released ? this.hunt(w, m, members, enemies, center) : null;
      case 'flank': {
        if (!m.released) {
          if (!this.ready(w, m, enemies, center, mission.delay, provoked) && m.routeIndex === 0 && !m.goal) return null;
          const next = this.followRoute(w, m, members, enemies, center, mission.route);
          if (next !== 'done') return next;
          m.released = true;
          m.goal = null;
        }
        const archers = enemies.filter((e) => e.def.kind === 'archer');
        return this.hunt(w, m, members, archers.length > 0 ? archers : enemies, center);
      }
      case 'support': {
        const partner = this.minds.find((o) => o.squad.id === mission.squad);
        const friends = partner ? this.members(w, partner.squad) : [];
        m.released ||= friends.length === 0 || provoked;
        if (m.released) return this.hunt(w, m, members, enemies, center);
        const fighting = w.tick < (partner?.provokedUntil ?? 0) || friends.some((f) => f.foe !== null);
        return fighting ? this.advance(w, m, members, 'attackMove', nearest(enemies, centroid(friends))!.pos) : null;
      }
    }
  }

  private ready(w: CommanderWorld, m: SquadMind, enemies: readonly UnitState[], center: Vec2, delay: number, provoked: boolean): boolean {
    return (
      provoked ||
      w.tick - m.arrivedAt >= delay * TICK_RATE ||
      distance(nearest(enemies, center)!.pos, center) <= COMMANDER.alertRadius
    );
  }

  /** 守住出發位置；附近沒有敵人時回去 */
  private defend(
    w: CommanderWorld,
    m: SquadMind,
    members: readonly UnitState[],
    enemies: readonly UnitState[],
    center: Vec2,
    radius: number,
  ): Command | null {
    const home = m.squad.center;
    const threat = nearest(enemies, home)!;
    if (distance(threat.pos, home) <= radius) return this.advance(w, m, members, 'attackMove', threat.pos);
    if (this.busy(members) || distance(center, home) <= COMMANDER.returnDistance) return null;
    if (members.some((u) => u.groupId !== null) && m.goal && distance(m.goal, home) < 1) return null;
    return this.order(w, m, members, 'move', home, m.squad.facing);
  }

  private hunt(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], enemies: readonly UnitState[], center: Vec2): Command | null {
    return this.advance(w, m, members, 'attackMove', nearest(enemies, center)!.pos);
  }

  private followRoute(
    w: CommanderWorld,
    m: SquadMind,
    members: readonly UnitState[],
    enemies: readonly UnitState[],
    center: Vec2,
    route: readonly Vec2[],
  ): Command | null | 'done' {
    if (members.some((u) => distance(nearest(enemies, u.pos)!.pos, u.pos) <= COMMANDER.flankContact)) return 'done';
    while (m.routeIndex < route.length && distance(center, route[m.routeIndex]!) <= COMMANDER.waypointReached) m.routeIndex++;
    const next = route[m.routeIndex];
    if (!next) return 'done';
    return this.advance(w, m, members, 'move', next);
  }

  private busy(members: readonly UnitState[]): boolean {
    return members.some((u) => u.assaulting || u.foe !== null || u.action !== null);
  }

  /** 已經在前往附近，或正在交戰時，不重複下令 */
  private advance(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], type: 'move' | 'attackMove', to: Vec2): Command | null {
    if (type === 'attackMove' && members.some((u) => u.assaulting)) return null;
    const travelling = members.some((u) => u.groupId !== null);
    if (travelling && m.goal && distance(m.goal, to) <= COMMANDER.retargetDistance) return null;
    return this.order(w, m, members, type, to, null);
  }

  private order(
    w: CommanderWorld,
    m: SquadMind,
    members: readonly UnitState[],
    type: 'move' | 'attackMove',
    to: Vec2,
    facing: number | null,
  ): Command | null {
    const at = members[0]!.pos;
    const point = w.grid.nearestOpen(to, w.grid.componentAt(at.x, at.y), 8);
    if (!point) return null;
    m.goal = to;
    return {
      type,
      team: m.squad.team,
      unitIds: members.map((u) => u.id),
      point,
      facing,
      formation: m.squad.formation,
      width: m.squad.width,
    };
  }

  hashInto(h: StateHasher): void {
    h.num(this.minds.length);
    for (const m of this.minds) {
      h.str(m.squad.id).bool(m.goal !== null).num(m.goal?.x ?? 0).num(m.goal?.y ?? 0);
      h.num(m.routeIndex).bool(m.released).num(m.damageSeen).num(m.provokedUntil).num(m.arrivedAt);
    }
  }
}
