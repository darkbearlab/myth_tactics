import { COMMAND_RULES, ROUT_RULES } from './data/bands';
import type { RoutTendency } from './data/bands';
import { KNIGHT_RULES } from './data/tags';
import { hasTag } from './tags';
import type { Team } from './data/units';
import type { SimEvent } from './events';
import type { Vec2 } from './math';
import type { NavGrid } from './nav/grid';
import { distance } from './steering';
import type { StateHasher } from './stateHash';
import type { UnitState } from './unit';

/** 一個分組；隊長陣亡後仍保留，但已經沒有人 */
export interface BandView {
  readonly id: number;
  readonly team: Team;
  readonly captainId: number;
  /** 獨立的同行者（SPEC §19.2）：只有自己一人，不收隊員，也不算隊長 */
  readonly solo: boolean;
}

/** 分組需要的戰場資料和動作；移動一律交給 battle 處理 */
export interface BandWorld {
  readonly tick: number;
  readonly active: readonly UnitState[];
  readonly grid: NavGrid;
  sees(a: UnitState, b: UnitState): boolean;
  emit(e: SimEvent): void;
  /** 讓一個人自己走到某處；走不到時回傳 false */
  moveAlone(u: UnitState, point: Vec2): boolean;
  /** 停下來，在目前位置待命 */
  settle(u: UnitState): void;
}

/** 亂逃時依序嘗試的方向：正背離敵人，再往左右偏 */
const TURNS = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8] as const;

/**
 * 分組、隊長和潰散（SPEC §17）。
 * 隊長陣亡時，同組的人潰散，依各自的傾向逃跑；投靠其他隊長後恢復可以下令。
 */
export class Bands {
  private readonly bands: BandView[];

  constructor(
    units: readonly UnitState[],
    /** 開場的進入點；回入口的人往這裡跑。沒有設定時改成亂逃 */
    private readonly entry: Vec2 | null,
  ) {
    // 腳本之後才叫出來的英雄（SPEC §22），進場時才加入
    this.bands = units
      .filter((u) => u.captain && u.band !== null && u.status !== 'pending')
      .map((u) => ({ id: u.band!, team: u.team, captainId: u.id, solo: u.solo }))
      .sort((a, b) => a.id - b.id);
  }

  get list(): readonly BandView[] {
    return this.bands;
  }

  /** 腳本叫出來的隊長進場，帶來新的一組（SPEC §22） */
  arrive(u: UnitState): void {
    if (!u.captain || u.band === null || this.bands.some((b) => b.id === u.band)) return;
    this.bands.push({ id: u.band, team: u.team, captainId: u.id, solo: u.solo });
    this.bands.sort((a, b) => a.id - b.id);
  }

  /** 腳本把人加入某一組（SPEC §22）：組的隊長要還活著；同行者不收隊員。回傳加入的人 */
  enlist(units: readonly UnitState[], bandId: number, active: readonly UnitState[], rout: RoutTendency = 'join'): UnitState[] {
    const band = this.bands.find((b) => b.id === bandId);
    if (!band || band.solo || !active.some((u) => u.id === band.captainId)) return [];
    const joined = units.filter((u) => u.team === band.team && !u.captain);
    for (const u of joined) {
      u.band = bandId;
      u.routed = false;
      u.rout ??= u.def.rout ?? rout;
    }
    return joined;
  }

  /** 這一方有分組，而且所有隊長都陣亡了 */
  leaderless(team: Team, active: readonly UnitState[]): boolean {
    const captains = new Set(this.list.filter((b) => b.team === team && !b.solo).map((b) => b.captainId));
    return captains.size > 0 && !active.some((u) => captains.has(u.id));
  }

  /** 隊長陣亡：同組還在場的人全部潰散。回傳潰散的人，由 battle 讓他們停下 */
  rout(captain: UnitState, active: readonly UnitState[]): UnitState[] {
    const band = captain.band;
    if (!captain.captain || band === null) return [];
    const members = active.filter((u) => u.band === band && u.team === captain.team && u !== captain);
    const others = active.filter((c) => c !== captain && c.captain && !c.solo && c.team === captain.team && c.band !== null);
    // 見證者還活著時，潰散的人都改成投靠（SPEC §19.8）
    const witnessed = others.some((c) => hasTag(c, 'witness'));
    const routed: UnitState[] = [];
    for (const u of members) {
      // 守誓中的人不潰散，直接加入最近的隊長
      const near = hasTag(u, 'sworn') ? others.slice().sort((a, b) => distance(a.pos, u.pos) - distance(b.pos, u.pos) || a.id - b.id)[0] : undefined;
      if (near) {
        u.band = near.band;
        continue;
      }
      u.band = null;
      u.routed = true;
      if (witnessed) u.rout = 'join';
      routed.push(u);
    }
    return routed;
  }

  /** 換組：只能換到隊長還活著的分組；隊長和潰散的人不能換。回傳換了幾個人 */
  assign(units: readonly UnitState[], bandId: number, active: readonly UnitState[]): number {
    const band = this.list.find((b) => b.id === bandId);
    if (!band || band.solo || !active.some((u) => u.id === band.captainId)) return 0;
    const movable = units.filter((u) => u.team === band.team && !u.captain && !u.routed && u.band !== null);
    for (const u of movable) u.band = bandId;
    return movable.length;
  }

  /** 隊員是否在自己隊長的指揮範圍內；隊長本人和沒有分組的人不算 */
  updateCommand(active: readonly UnitState[]): void {
    const captains = new Map<number, UnitState>();
    for (const u of active) if (u.captain && u.band !== null) captains.set(u.band, u);
    for (const u of active) {
      const c = u.band === null || u.captain ? undefined : captains.get(u.band);
      // 號令：指揮範圍較大（SPEC §19.8）
      const radius = c && hasTag(c, 'herald') ? COMMAND_RULES.radius * KNIGHT_RULES.heraldRadius : COMMAND_RULES.radius;
      u.inCommand = c !== undefined && distance(c.pos, u.pos) <= radius;
    }
  }

  /** 集結：範圍內潰散的我方立刻加入這名隊長的組；回傳加入的人 */
  rally(captain: UnitState, radius: number, active: readonly UnitState[]): UnitState[] {
    if (!captain.captain || captain.solo || captain.band === null) return [];
    const joined = active.filter((u) => u.team === captain.team && u.routed && distance(u.pos, captain.pos) <= radius);
    for (const u of joined) {
      u.routed = false;
      u.band = captain.band;
    }
    return joined;
  }

  /** 每拍讓潰散的人逃跑；投靠的人走到隊長身邊就加入 */
  update(w: BandWorld): void {
    for (const u of w.active) {
      if (!u.routed) continue;
      if (u.rout === 'join' && this.tryJoin(u, w)) continue;
      if ((w.tick + u.id) % ROUT_RULES.rethinkTicks !== 0) continue;
      if (u.rout === 'home' && this.entry) this.goHome(u, this.entry, w);
      else if (u.rout === 'join') this.seekCaptain(u, w);
      else this.runAway(u, w);
    }
  }

  private captainsOf(u: UnitState, w: BandWorld): UnitState[] {
    return w.active.filter((c) => c.captain && !c.solo && c.team === u.team && c.band !== null);
  }

  /** 已經走到隊長身邊就加入那一組 */
  private tryJoin(u: UnitState, w: BandWorld): boolean {
    const near = this.captainsOf(u, w)
      .filter((c) => distance(c.pos, u.pos) <= ROUT_RULES.joinDistance)
      .sort((a, b) => distance(a.pos, u.pos) - distance(b.pos, u.pos) || a.id - b.id)[0];
    if (!near) return false;
    u.routed = false;
    u.band = near.band;
    w.settle(u);
    w.emit({ type: 'joinedBand', unitId: u.id, bandId: near.band! });
    return true;
  }

  /** 跑向看得到的最近隊長；看不到時先亂逃 */
  private seekCaptain(u: UnitState, w: BandWorld): void {
    const captain = this.captainsOf(u, w)
      .filter((c) => distance(c.pos, u.pos) <= ROUT_RULES.joinSight)
      .sort((a, b) => distance(a.pos, u.pos) - distance(b.pos, u.pos) || a.id - b.id)
      .find((c) => w.sees(u, c));
    if (captain) w.moveAlone(u, captain.pos);
    else this.runAway(u, w);
  }

  private goHome(u: UnitState, entry: Vec2, w: BandWorld): void {
    if (distance(u.pos, entry) <= ROUT_RULES.homeArrive || u.groupId !== null) return;
    w.moveAlone(u, entry);
  }

  /** 往背離最近敵人的方向跑；附近沒有敵人時停下來 */
  private runAway(u: UnitState, w: BandWorld): void {
    let foe: UnitState | null = null;
    let best: number = ROUT_RULES.calmDistance;
    for (const e of w.active) {
      if (e.team === u.team) continue;
      const d = distance(e.pos, u.pos);
      if (d < best || (d === best && foe !== null && e.id < foe.id)) {
        best = d;
        foe = e;
      }
    }
    if (!foe) return;
    const away = Math.atan2(u.pos.y - foe.pos.y, u.pos.x - foe.pos.x);
    for (const turn of TURNS) {
      const a = away + turn;
      const p = { x: u.pos.x + Math.cos(a) * ROUT_RULES.runDistance, y: u.pos.y + Math.sin(a) * ROUT_RULES.runDistance };
      if (!w.grid.isWalkable(p.x, p.y) || !w.grid.lineWalkable(u.pos, p)) continue;
      if (w.moveAlone(u, p)) return;
    }
  }

  hashInto(h: StateHasher): void {
    h.num(this.list.length);
    for (const b of this.list) h.num(b.id).str(b.team).num(b.captainId).bool(b.solo);
  }
}
