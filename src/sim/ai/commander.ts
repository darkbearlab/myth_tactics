import type { Command } from '../commands';
import { TICK_RATE } from '../constants';
import type { Awareness, Mission, SquadSetup } from '../data/squads';
import { COMMANDER } from '../data/squads';
import type { Vec2 } from '../math';
import type { SimEvent } from '../events';
import type { NavGrid } from '../nav/grid';
import type { StateHasher } from '../stateHash';
import { distance } from '../steering';
import type { UnitState } from '../unit';
import { canShoot, usesFirePolicy } from '../unit';

/** 指揮官只能讀取目前的戰況，看不到還沒執行的指令 */
export interface CommanderWorld {
  readonly tick: number;
  readonly active: readonly UnitState[];
  readonly grid: NavGrid;
  find(id: number): UnitState | undefined;
  /** 兩個單位之間有沒有視線 */
  /** a 看不看得到 b；range 是這支小隊的發現距離 */
  sees(a: UnitState, b: UnitState, range: number): boolean;
  emit(e: SimEvent): void;
  /** 從 from 走不到 to 時，擋在中間、可以打破的門（SPEC §22）；沒有時是 null */
  doorToward(from: Vec2, to: Vec2): string | null;
}

/** 外部可讀的警戒狀態 */
export interface AwarenessView {
  readonly sight: number;
  readonly alerted: boolean;
}

type WatchMission = Extract<Mission, { awareness: Awareness }>;

interface SquadMind {
  readonly squad: SquadSetup;
  /** 上次下令前往的位置 */
  goal: Vec2 | null;
  routeIndex: number;
  /** 等待已經結束，開始進攻 */
  released: boolean;
  damageSeen: number;
  provokedUntil: number;
  /** 進場時間（拍）；等待時間從這時開始計算 */
  arrivedAt: number;
  /** 最後知道的敵人位置，以及要記住到什麼時候 */
  known: Vec2 | null;
  knownUntil: number;
  /** 警戒起點，用來限制追擊距離 */
  anchor: Vec2;
  /** 目前能不能自由射擊；null 代表還沒下過命令 */
  weaponsFree: boolean | null;
  /** 每個人開場時離小隊中心的位置；散開行動時使用 */
  readonly spread: Map<number, Vec2>;
}

const isAlerted = (m: SquadMind, tick: number): boolean => m.known !== null && tick < m.knownUntil;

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
  private readonly mindOf = new Map<number, SquadMind>();

  constructor(squads: readonly SquadSetup[]) {
    this.minds = squads.map((squad) => ({
      squad,
      goal: null,
      routeIndex: 0,
      released: false,
      damageSeen: 0,
      provokedUntil: 0,
      arrivedAt: -1,
      known: null,
      knownUntil: 0,
      anchor: squad.center,
      weaponsFree: null,
      spread: new Map(),
    }));
    for (const m of this.minds) for (const id of m.squad.unitIds) this.mindOf.set(id, m);
  }

  /** 沒有警戒行為的單位（例如我方）回傳 null */
  awareness(unitId: number, tick: number): AwarenessView | null {
    const m = this.mindOf.get(unitId);
    if (!m || !('awareness' in m.squad.mission)) return null;
    return { sight: m.squad.mission.awareness.sight, alerted: isAlerted(m, tick) };
  }

  update(w: CommanderWorld): Command[] {
    const out: Command[] = [];
    this.minds.forEach((m, i) => {
      if ((w.tick + i * 11) % COMMANDER.interval !== 0) return;
      const members = this.members(w, m.squad);
      if (members.length === 0) return;
      if (m.arrivedAt < 0) {
        m.arrivedAt = w.tick;
        for (const u of members) m.spread.set(u.id, { x: u.pos.x - m.squad.center.x, y: u.pos.y - m.squad.center.y });
      }
      const hurt = this.notice(w, m, members);
      const { mission } = m.squad;
      if ('awareness' in mission) out.push(...this.watch(w, m, members, mission, hurt));
      else {
        const cmd = this.decide(w, m, members, mission);
        if (cmd) out.push(cmd);
      }
    });
    return out;
  }

  private members(w: CommanderWorld, squad: SquadSetup): UnitState[] {
    return squad.unitIds.map((id) => w.find(id)).filter((u): u is UnitState => u !== undefined);
  }

  /** 生命減少就代表受到攻擊；用在場成員計算，有人陣亡也算。回傳這次有沒有受到新的攻擊。 */
  private notice(w: CommanderWorld, m: SquadMind, members: readonly UnitState[]): boolean {
    const lost = m.squad.unitIds.length * 1000 - members.reduce((s, u) => s + 1000 - u.record.damageTaken, 0);
    const hurt = lost > m.damageSeen;
    if (hurt) m.provokedUntil = w.tick + COMMANDER.provokedTicks;
    m.damageSeen = lost;
    return hurt;
  }

  // ───────────── 駐守和巡邏 ─────────────

  /**
   * 發現敵人、通知附近的隊伍，並在警戒範圍內追擊；平常則停火並駐守或巡邏。
   * 只知道親眼看到、受到攻擊或收到通知時的位置，不會直接知道玩家在哪裡。
   */
  private watch(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], mission: WatchMission, hurt: boolean): Command[] {
    const { call } = mission.awareness;
    const sight = mission.awareness.sight * (isAlerted(m, w.tick) ? COMMANDER.alertedSight : 1);
    const enemies = w.active.filter((u) => u.team !== m.squad.team);
    const center = centroid(members);
    let found = this.spot(w, members, enemies, center, sight);
    if (!found && hurt) {
      // 受到攻擊時大致知道攻擊者的位置，不需要視線
      const threat = nearest(enemies, center);
      if (threat && distance(threat.pos, center) <= COMMANDER.provokedRadius) found = threat;
    }
    if (found && this.alert(w, m, mission, center, found.pos, false)) {
      for (const other of this.minds) {
        const { mission: theirs, team } = other.squad;
        if (other === m || team !== m.squad.team || !('awareness' in theirs) || isAlerted(other, w.tick)) continue;
        const friends = this.members(w, other.squad);
        if (friends.length === 0) continue;
        const at = centroid(friends);
        if (distance(at, center) <= call) this.alert(w, other, theirs, at, found.pos, true);
      }
    }
    if (isAlerted(m, w.tick)) {
      const weapons = this.setWeapons(m, members, true);
      const breach = this.breach(w, m, members, m.known!);
      if (breach) return this.join(weapons, ...breach);
      return this.join(weapons, ...this.scatter(w, m, members, 'attackMove', m.known!, false));
    }
    m.known = null;
    // 先停火；遠程單位還在射擊，也不能一直留在原地
    const cease = this.setWeapons(m, members, false);
    // 還在近戰時先不回去
    if (this.busy(members.filter((u) => !canShoot(u)))) return this.join(cease);
    const moves = mission.type === 'camp' ? this.campHome(w, m, members) : this.wander(w, m, members, center, mission.route);
    return this.join(cease, ...moves);
  }

  /** 記住敵人位置；超過追擊範圍就不理會，回傳 false */
  private alert(w: CommanderWorld, m: SquadMind, mission: WatchMission, center: Vec2, pos: Vec2, called: boolean): boolean {
    const fresh = !isAlerted(m, w.tick);
    const anchor = !fresh ? m.anchor : mission.type === 'camp' ? m.squad.center : center;
    if (distance(pos, anchor) > mission.awareness.leash) return false;
    m.anchor = anchor;
    m.known = { x: pos.x, y: pos.y };
    m.knownUntil = w.tick + COMMANDER.memoryTicks;
    if (fresh) w.emit({ type: 'alerted', team: m.squad.team, squadId: m.squad.id, called });
    return true;
  }

  /** 由近到遠檢查；每名敵人只由離他最近的成員檢查視線 */
  private spot(
    w: CommanderWorld,
    members: readonly UnitState[],
    enemies: readonly UnitState[],
    center: Vec2,
    sight: number,
  ): UnitState | undefined {
    return enemies
      .map((e) => ({ e, by: nearest(members, e.pos)! }))
      .filter(({ e, by }) => distance(e.pos, by.pos) <= sight)
      .sort((a, b) => distance(a.e.pos, center) - distance(b.e.pos, center) || a.e.id - b.e.id)
      .slice(0, COMMANDER.sightChecks)
      .find(({ e, by }) => w.sees(by, e, sight))?.e;
  }

  /** 平常停火，警戒時才自由射擊；近戰自衛不受影響 */
  private setWeapons(m: SquadMind, members: readonly UnitState[], free: boolean): Command | null {
    if (m.weaponsFree === free) return null;
    m.weaponsFree = free;
    const unitIds = members.filter(usesFirePolicy).map((u) => u.id);
    if (unitIds.length === 0) return null;
    return { type: 'setFirePolicy', team: m.squad.team, unitIds, policy: free ? 'free' : 'cease' };
  }

  private join(...list: readonly (Command | null)[]): Command[] {
    return list.filter((c): c is Command => c !== null);
  }

  /** 巡邏：鬆散地一起前往下一點，不排陣型 */
  private wander(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], center: Vec2, route: readonly Vec2[]): Command[] {
    if (route.length === 0) return [];
    if (distance(center, route[m.routeIndex]!) <= COMMANDER.waypointReached) m.routeIndex = (m.routeIndex + 1) % route.length;
    return this.scatter(w, m, members, 'move', route[m.routeIndex]!, false);
  }

  /** 駐軍：每個人走回自己開場時的位置 */
  private campHome(w: CommanderWorld, m: SquadMind, members: readonly UnitState[]): Command[] {
    return this.scatter(w, m, members, 'move', m.squad.center, true);
  }

  /**
   * 每個人各自前往目的地附近，保持開場時的相對位置，不排成陣型。
   * 已經在路上、目的地也沒什麼改變時，不重複下令；home 是 true 時，只叫離自己位置太遠的人回去。
   */
  private scatter(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], type: 'move' | 'attackMove', to: Vec2, home: boolean): Command[] {
    if (type === 'attackMove' && members.some((u) => u.assaulting)) return [];
    const travelling = members.some((u) => u.groupId !== null);
    if (!home && travelling && m.goal && distance(m.goal, to) <= COMMANDER.retargetDistance) return [];
    m.goal = to;
    return members.flatMap((u) => {
      const off = m.spread.get(u.id) ?? { x: 0, y: 0 };
      const spot = { x: to.x + off.x, y: to.y + off.y };
      if (home && (u.groupId !== null || distance(u.pos, spot) <= COMMANDER.scatterReturn)) return [];
      const point = w.grid.nearestOpen(spot, w.grid.componentAt(u.pos.x, u.pos.y), 8);
      if (!point) return [];
      const cmd: Command = { type, team: m.squad.team, unitIds: [u.id], point, facing: null, formation: 'loose', width: null, rush: true };
      return [cmd];
    });
  }

  private goHome(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], center: Vec2): Command | null {
    const home = m.squad.center;
    if (distance(center, home) <= COMMANDER.returnDistance) return null;
    if (members.some((u) => u.groupId !== null) && m.goal && distance(m.goal, home) < 1) return null;
    return this.order(w, m, members, 'move', home, m.squad.facing);
  }

  // ───────────── 防守和進攻 ─────────────

  private decide(
    w: CommanderWorld,
    m: SquadMind,
    members: readonly UnitState[],
    mission: Exclude<Mission, WatchMission>,
  ): Command | null {
    const enemies = w.active.filter((u) => u.team !== m.squad.team);
    if (enemies.length === 0) return null;
    const center = centroid(members);
    const provoked = w.tick < m.provokedUntil;
    switch (mission.type) {
      case 'defend':
        return this.defend(w, m, members, enemies, center, provoked ? COMMANDER.provokedRadius : mission.radius);
      case 'attack':
        m.released ||= this.ready(w, m, enemies, center, mission.delay, provoked);
        return m.released ? this.hunt(w, m, members, enemies, center) : null;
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
    return this.busy(members) ? null : this.goHome(w, m, members, center);
  }

  private hunt(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], enemies: readonly UnitState[], center: Vec2): Command | null {
    const to = nearest(enemies, center)!.pos;
    const breach = this.breach(w, m, members, to);
    if (breach) return breach[0] ?? null;
    return this.advance(w, m, members, 'attackMove', to);
  }

  /**
   * 追的人在關著的門後面、走不過去時（SPEC §22）：近戰的人去打門，遠程的人走到門附近等。
   * 不用打門時回傳 null；已經在打同一扇門時回傳空陣列，不重複下令。
   */
  private breach(w: CommanderWorld, m: SquadMind, members: readonly UnitState[], to: Vec2): Command[] | null {
    const door = w.doorToward(members[0]!.pos, to);
    if (door === null) return null;
    const melee = members.filter((u) => !canShoot(u));
    if (melee.length === 0) return null;
    if (melee.every((u) => u.bash === door)) return [];
    m.goal = null;
    return [{ type: 'breakDoor', team: m.squad.team, unitIds: melee.map((u) => u.id), object: door }];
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
      // 敵方維持原本的行為：每個人用自己的速度前進
      rush: true,
    };
  }

  hashInto(h: StateHasher): void {
    h.num(this.minds.length);
    for (const m of this.minds) {
      h.str(m.squad.id).bool(m.goal !== null).num(m.goal?.x ?? 0).num(m.goal?.y ?? 0);
      h.num(m.routeIndex).bool(m.released).num(m.damageSeen).num(m.provokedUntil).num(m.arrivedAt);
      h.bool(m.known !== null).num(m.known?.x ?? 0).num(m.known?.y ?? 0).num(m.knownUntil);
      h.num(m.anchor.x).num(m.anchor.y).str(String(m.weaponsFree)).num(m.spread.size);
      for (const [id, o] of m.spread) h.num(id).num(o.x).num(o.y);
    }
  }
}
