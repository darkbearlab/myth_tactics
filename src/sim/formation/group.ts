import { DT } from '../constants';
import { BODY_RULES, MARCH } from '../data/movement';
import type { UnitKind } from '../data/units';
import { PATHING } from '../data/pathing';
import type { SimEvent } from '../events';
import type { Vec2 } from '../math';
import { turnToward } from '../math';
import type { NavGrid } from '../nav/grid';
import { slopeFactor } from '../nav/grid';
import type { StateHasher } from '../stateHash';
import { distance } from '../steering';
import type { UnitState } from '../unit';
import { resetTravel, standHere } from '../unit';
import { RouteLine } from './route';
import type { PlannedSlot, SlotOffset } from './slots';
import { assignSlots, rankSort, toWorld } from './slots';

export type GroupPhase = 'waiting' | 'marching' | 'forming' | 'done';

export interface GroupView {
  readonly id: number;
  readonly phase: GroupPhase;
  /** 目前是否暫時改用縱隊 */
  readonly inColumn: boolean;
  readonly path: readonly Vec2[] | null;
  readonly slots: readonly PlannedSlot[];
}

export const groupOwner = (id: number): string => `g${id}`;

/**
 * 一個移動指令中的部隊（SPEC §6.3）。
 * 距離很近時，所有人同時直接走去站位，並調整速度讓大家差不多一起到達。
 * 較遠時：等待路徑 → 整隊沿共用路徑推進 → 各自走到站位。
 * 推進時沿用部隊原本的朝向，邊走邊轉；快到終點時轉向最後的方向；只有路真的太窄才改成縱隊。
 * 這裡只決定每個人的目標，實際移動和碰撞由 Steering 處理。
 */
export class MoveGroup implements GroupView {
  phase: GroupPhase;
  inColumn = false;
  private members: UnitState[];
  private route: RouteLine | null = null;
  /** 隊伍沿路徑走了多遠 */
  private s = 0;
  private heading = 0;
  /** 已檢查到路徑的哪裡，以及最後一處太窄的位置 */
  private checkedTo = 0;
  private narrowUntil = -1;
  /** 單位編號 → 行軍時在陣型中的位置 */
  private marchOffsets = new Map<number, SlotOffset>();
  /** 臨時縱隊的順序，以及每個人要等隊伍走到哪裡才出發 */
  private columnOrder: number[] = [];
  private readonly columnStart = new Map<number, number>();
  /** 單位編號 → 最後的站位；行軍途中只有直接走去站位的人會有 */
  private readonly finalSlot = new Map<number, number>();
  /** 離主要部隊太遠，各自走到站位的人 */
  private readonly independent = new Set<number>();
  private bestLag = Infinity;
  private waitTicks = 0;
  private formTicks = 0;

  constructor(
    readonly id: number,
    members: readonly UnitState[],
    readonly slots: readonly PlannedSlot[],
    private readonly offsets: readonly SlotOffset[],
    /** 每個站位是哪個兵種的（照前後排偏好排時）；null 代表照兵種順序 */
    private readonly offsetKinds: readonly UnitKind[] | null,
    readonly facing: number,
    needsPath: boolean,
    private readonly start: Vec2,
    private readonly grid: NavGrid,
    /**
     * 直接走去站位時的速度：arrive 放慢近的人，讓整隊一起到達（短距離）；
     * slowest 每個人都用最慢的人的速度，整隊一起移動（較遠時，SPEC §6.3）；free 各用自己的速度
     */
    pacing: 'arrive' | 'slowest' | 'free' = 'arrive',
  ) {
    this.members = rankSort(members);
    this.phase = needsPath ? 'waiting' : 'forming';
    for (const u of this.members) {
      u.groupId = id;
      u.target = null;
      u.kiting = false;
      u.braced = false;
      u.stillTicks = 0;
      u.returning = false;
      u.postFacing = facing;
      resetTravel(u);
    }
    if (!needsPath) {
      this.beginForming();
      if (pacing === 'arrive') this.matchPace();
      else if (pacing === 'slowest') this.slowestPace();
      return;
    }
    // 離得很遠的人跟著隊形走會繞路，所以各自前往站位
    const all = assignSlots(this.members, this.slots);
    for (const u of this.members) {
      const slot = all.get(u.id);
      if (slot === undefined) continue;
      // 先登記預定的站位，其他部隊才不會占用；抵達時會依當時的位置重新分配
      u.post = this.slots[slot]!.pos;
      if (distance(u.pos, start) <= MARCH.stragglerDistance) continue;
      this.independent.add(u.id);
      this.sendToSlot(u, slot);
    }
  }

  get path(): readonly Vec2[] | null {
    return this.route?.points ?? null;
  }

  get unitIds(): number[] {
    return this.members.map((u) => u.id);
  }

  /** 收到新指令的人離開這一隊，其他人照常行動 */
  remove(unitId: number): void {
    const leaving = this.members.find((u) => u.id === unitId);
    if (leaving) leaving.pace = null;
    this.members = this.members.filter((u) => u.id !== unitId);
    this.finalSlot.delete(unitId);
    this.independent.delete(unitId);
    this.columnOrder = this.columnOrder.filter((id) => id !== unitId);
    if (this.members.length === 0) this.phase = 'done';
  }

  setPath(points: Vec2[] | null, events: SimEvent[]): void {
    if (this.phase !== 'waiting') return;
    if (!points) {
      for (const u of this.members) this.halt(u, 'unreachable', events);
      this.finish([]);
      return;
    }
    this.route = new RouteLine(points);
    // 沿用部隊目前的朝向出發，邊走邊轉，不在原地重新排隊
    this.heading = this.currentFacing() ?? this.route.headingAt(0);
    this.phase = 'marching';
    this.scanAhead(MARCH.lookahead);
    if (this.narrowUntil >= 0) this.enterColumn();
    else this.enterFormation();
  }

  update(events: SimEvent[]): void {
    if (this.phase === 'marching') this.march();
    if (this.phase === 'forming') this.form(events);
  }

  /** 大家原本面對的平均方向；朝向太分散時是 null */
  private currentFacing(): number | null {
    let x = 0;
    let y = 0;
    for (const u of this.members) {
      x += Math.cos(u.facing);
      y += Math.sin(u.facing);
    }
    return Math.hypot(x, y) > this.members.length * 0.5 ? Math.atan2(y, x) : null;
  }

  /** 跟著隊形走的人 */
  private marchers(): UnitState[] {
    return this.members.filter((u) => !this.independent.has(u.id));
  }

  private sendToSlot(u: UnitState, slot: number): void {
    this.finalSlot.set(u.id, slot);
    u.post = this.slots[slot]!.pos;
    u.postFacing = this.facing;
    u.target = u.post;
  }

  // ───────────── 行軍 ─────────────

  /** 路徑上的某處放不放得下陣型；少數站位碰到岩石或陡坡時，那幾個人會走在旁邊，不必整隊改成縱隊 */
  private fits(s: number): boolean {
    const route = this.route!;
    const center = route.pointAt(s);
    const heading = route.headingAt(s);
    const blocked = this.offsets.filter((o) => !this.grid.lineWalkable(center, toWorld(center, heading, o))).length;
    return blocked <= this.offsets.length * MARCH.blockedSlots;
  }

  /** 檢查前方，記下最後一處太窄的位置 */
  private scanAhead(to: number): void {
    const end = Math.min(to, this.route!.length);
    while (this.checkedTo <= end) {
      if (!this.fits(this.checkedTo)) this.narrowUntil = this.checkedTo;
      this.checkedTo += PATHING.cell;
    }
  }

  private enterFormation(): void {
    this.inColumn = false;
    this.columnStart.clear();
    const center = this.route!.pointAt(this.s);
    const units = this.marchers();
    const picked = this.pickOffsets(units);
    const slots = picked.map((o) => ({ pos: toWorld(center, this.heading, this.offsets[o.index]!), kind: o.kind }));
    this.marchOffsets = new Map([...assignSlots(units, slots)].map(([id, i]) => [id, this.offsets[picked[i]!.index]!]));
    this.resetWaiting();
  }

  /**
   * 這些人要用哪些站位。照兵種順序排時，依序用前面的站位；
   * 照前後排偏好排時，每個兵種只用原本給這個兵種的站位，所以前後排不會亂掉
   */
  private pickOffsets(units: readonly UnitState[]): { index: number; kind: UnitKind }[] {
    const kinds = this.offsetKinds;
    if (!kinds) return rankSort(units).map((u, index) => ({ index, kind: u.def.kind }));
    const need = new Map<UnitKind, number>();
    for (const u of units) need.set(u.def.kind, (need.get(u.def.kind) ?? 0) + 1);
    const out: { index: number; kind: UnitKind }[] = [];
    kinds.forEach((kind, index) => {
      const left = need.get(kind) ?? 0;
      if (left <= 0 || index >= this.offsets.length) return;
      need.set(kind, left - 1);
      out.push({ index, kind });
    });
    return out;
  }

  private enterColumn(): void {
    this.inColumn = true;
    const route = this.route!;
    const progress = new Map(this.marchers().map((u) => [u.id, route.project(u.pos)]));
    // 走在前面的人先過；位置相同時看離路徑多遠，再看編號
    this.columnOrder = this.marchers()
      .map((u) => ({ id: u.id, at: progress.get(u.id)!, off: distance(u.pos, route.pointAt(progress.get(u.id)!)) }))
      .sort((a, b) => b.at - a.at || a.off - b.off || a.id - b.id)
      .map((e) => e.id);
    this.columnStart.clear();
    for (const [id, at] of progress) this.columnStart.set(id, at);
    this.resetWaiting();
  }

  private resetWaiting(): void {
    this.bestLag = Infinity;
    this.waitTicks = 0;
  }

  private columnLength(): number {
    return Math.max(0, this.columnOrder.length - 1) * MARCH.columnSpacing;
  }

  private march(): void {
    const route = this.route!;
    const units = this.marchers();
    if (units.length === 0) {
      this.beginForming();
      return;
    }
    const lag = this.worstLag(units);
    this.s += this.groupSpeed(units, lag) * DT;
    this.scanAhead(this.s + MARCH.lookahead);
    // 快到終點時，先轉向最後要面對的方向
    const want = this.s >= route.length - MARCH.finalTurn ? this.facing : route.headingAt(this.s + 0.5);
    this.heading = turnToward(this.heading, want, MARCH.turnRate * DT);

    if (!this.inColumn && this.narrowUntil > this.s) this.enterColumn();
    else if (this.inColumn && this.s < route.length && this.s > this.narrowUntil + this.columnLength()) {
      // 最後一個人也通過後，恢復原本的陣型
      this.enterFormation();
    }

    if (!this.inColumn) {
      if (this.s >= route.length) {
        this.beginForming();
        return;
      }
      const center = route.pointAt(this.s);
      for (const u of units) {
        const o = this.marchOffsets.get(u.id);
        u.target = o ? this.grid.clampToward(center, toWorld(center, this.heading, o)) : center;
      }
      return;
    }
    this.marchInColumn(units);
  }

  private marchInColumn(units: readonly UnitState[]): void {
    const route = this.route!;
    // 隊伍抵達後，通過窄路的人就先走去站位，不用等最後一個人
    const arriving = this.s >= route.length;
    if (arriving && this.finalSlot.size < this.members.length) this.assignRemaining();
    let allLeaving = true;
    this.columnOrder.forEach((id, k) => {
      const u = units.find((m) => m.id === id);
      if (!u) return;
      const at = this.s - k * MARCH.columnSpacing;
      const slot = this.finalSlot.get(id);
      if (arriving && slot !== undefined && route.project(u.pos) > this.narrowUntil + 0.5) {
        this.sendToSlot(u, slot);
        return;
      }
      allLeaving = false;
      // 還沒輪到的人留在原地，不會往回走去排隊
      if (at < this.columnStart.get(id)!) {
        u.target = null;
        return;
      }
      u.target = this.columnPoint(Math.min(at, route.length), k);
    });
    if (arriving && (allLeaving || this.s >= route.length + this.columnLength() + MARCH.lookahead)) this.beginForming();
  }

  /** 縱隊左右交錯；路越窄，左右距離就越小 */
  private columnPoint(at: number, k: number): Vec2 {
    const route = this.route!;
    const p = route.pointAt(at);
    const room = Math.max(0, this.grid.clearanceAt(p.x, p.y) - PATHING.cell);
    const side = Math.min(MARCH.columnLateral, room) * (k % 2 === 0 ? 1 : -1);
    return this.grid.clampToward(p, toWorld(p, route.headingAt(at), { right: side, forward: 0 }));
  }

  /** 落後最多的人離目標多遠；還沒輪到出發的人不算 */
  private worstLag(units: readonly UnitState[]): number {
    let worst = 0;
    for (const u of units) if (u.target && !this.finalSlot.has(u.id)) worst = Math.max(worst, distance(u.pos, u.target));
    return worst;
  }

  /** 配合最慢的人；有人落後就放慢或等待，但不會一直等下去 */
  private groupSpeed(units: readonly UnitState[], lag: number): number {
    const route = this.route!;
    const p = route.pointAt(this.s);
    const a = route.headingAt(this.s);
    let slowest = Infinity;
    for (const u of units) slowest = Math.min(slowest, u.def.speed);
    const speed = slowest * MARCH.speedRatio * slopeFactor(this.grid.slopeAlong(p.x, p.y, Math.cos(a), Math.sin(a)));
    if (lag <= MARCH.lagSlow) {
      this.resetWaiting();
      return speed;
    }
    if (lag < this.bestLag - 0.2) {
      this.bestLag = lag;
      this.waitTicks = 0;
    } else this.waitTicks++;
    if (this.waitTicks >= MARCH.maxWaitTicks || lag <= MARCH.lagStop) return speed * 0.5;
    return 0;
  }

  // ───────────── 就位 ─────────────

  /** 替還沒有站位的人分配剩下的站位；已經有站位的人不變 */
  private assignRemaining(): void {
    const used = new Set(this.finalSlot.values());
    const index = this.slots.map((_, i) => i).filter((i) => !used.has(i));
    const rest = this.members.filter((u) => !this.finalSlot.has(u.id));
    const result = assignSlots(rest, index.map((i) => this.slots[i]!));
    for (const [id, k] of result) this.finalSlot.set(id, index[k]!);
  }

  private beginForming(): void {
    this.phase = 'forming';
    this.inColumn = false;
    this.formTicks = 0;
    // 各自前往的人可能還在路上，所以保留他們的站位；其他人依目前位置分配
    for (const u of this.members) if (!this.independent.has(u.id)) this.finalSlot.delete(u.id);
    this.assignRemaining();
    for (const u of this.members) {
      const slot = this.finalSlot.get(u.id);
      if (slot !== undefined) this.sendToSlot(u, slot);
      if (!this.independent.has(u.id)) resetTravel(u);
    }
  }

  /**
   * 直接走去站位時，依距離分配速度：最遠的人用最慢的人的速度，其他人走慢一點，
   * 讓整隊大致一起到達，也保持原本的相對位置。
   */
  private matchPace(): void {
    let slowest = Infinity;
    let farthest = 0;
    for (const u of this.members) {
      slowest = Math.min(slowest, u.def.speed);
      farthest = Math.max(farthest, distance(u.pos, u.post));
    }
    if (farthest < 1) return;
    for (const u of this.members) u.pace = slowest * Math.max(MARCH.paceFloor, distance(u.pos, u.post) / farthest);
  }

  /** 每個人都用最慢的人的速度；近的人先到，但快的人不會跑到前面 */
  private slowestPace(): void {
    const slowest = Math.min(...this.members.map((u) => u.def.speed));
    for (const u of this.members) u.pace = slowest;
  }

  private form(events: SimEvent[]): void {
    this.formTicks++;
    if (this.formTicks % MARCH.swapInterval === 0) this.swapSlots();
    const halted: number[] = [];
    let waiting = false;
    for (const u of this.members) {
      const left = distance(u.pos, u.post);
      if (left <= BODY_RULES.arriveDistance) continue;
      // 只差一點卻擠不進去時，就站在目前的位置，不讓整隊一直等
      if (u.stuckLevel >= BODY_RULES.stuckGiveUp && left <= BODY_RULES.settleDistance) {
        u.post = u.pos;
        u.target = null;
        resetTravel(u);
        continue;
      }
      if (u.stuckLevel >= BODY_RULES.stuckGiveUp || this.formTicks >= MARCH.formTimeoutTicks) halted.push(u.id);
      else waiting = true;
    }
    if (waiting) return;
    for (const u of this.members) if (halted.includes(u.id)) this.halt(u, 'blocked', events);
    const arrived = this.unitIds.filter((id) => !halted.includes(id));
    this.finish(arrived);
    if (arrived.length > 0) events.push({ type: 'moveFinished', unitIds: arrived });
  }

  /**
   * 交換站位能縮短總距離時就交換，避免先到的人擋住後面的人。
   * 平常只和同兵種交換，維持前後排順序；有人卡住時，才允許不同兵種交換。
   */
  private swapSlots(): void {
    const m = this.members;
    const d2 = (p: Vec2, q: Vec2): number => (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    for (let i = 0; i < m.length; i++) {
      for (let j = i + 1; j < m.length; j++) {
        const a = m[i]!;
        const b = m[j]!;
        // 正在繞路而且還在前進的人，不要讓他重來
        if ((a.route && a.stuckLevel === 0) || (b.route && b.stuckLevel === 0)) continue;
        const stuck = Math.max(a.stuckLevel, b.stuckLevel) >= BODY_RULES.stuckSwap;
        // 站位間距依體型決定，所以體型不同的人不能交換
        if (a.def.radius !== b.def.radius || (a.def.kind !== b.def.kind && !stuck)) continue;
        const gain = d2(a.pos, a.post) + d2(b.pos, b.post) - d2(a.pos, b.post) - d2(b.pos, a.post);
        if (gain < MARCH.swapGain) continue;
        const sa = this.finalSlot.get(a.id);
        const sb = this.finalSlot.get(b.id);
        if (sa === undefined || sb === undefined) continue;
        this.sendToSlot(a, sb);
        this.sendToSlot(b, sa);
        // 舊路線通往原本的站位，所以要丟掉；保留卡住紀錄，仍然走不動的人才會重新找路
        a.route = null;
        b.route = null;
      }
    }
  }

  private halt(u: UnitState, reason: 'unreachable' | 'blocked', events: SimEvent[]): void {
    u.pace = null;
    standHere(u);
    events.push({ type: 'unitHalted', unitId: u.id, reason });
  }

  private finish(arrived: readonly number[]): void {
    for (const u of this.members) {
      u.groupId = null;
      u.target = null;
      u.pace = null;
      u.returning = false;
      if (arrived.includes(u.id)) resetTravel(u);
    }
    this.phase = 'done';
  }

  hashInto(h: StateHasher): void {
    h.num(this.id).str(this.phase).bool(this.inColumn).num(this.s).num(this.heading).num(this.facing);
    h.num(this.start.x).num(this.start.y).num(this.checkedTo).num(this.narrowUntil);
    h.num(this.bestLag).num(this.waitTicks).num(this.formTicks);
    for (const list of [this.unitIds, this.columnOrder, [...this.independent]]) {
      h.num(list.length);
      for (const id of list) h.num(id);
    }
    for (const map of [this.columnStart, this.finalSlot]) {
      h.num(map.size);
      for (const [id, v] of map) h.num(id).num(v);
    }
    h.num(this.marchOffsets.size);
    for (const [id, o] of this.marchOffsets) h.num(id).num(o.right).num(o.forward);
    h.num(this.slots.length);
    for (const slot of this.slots) h.num(slot.pos.x).num(slot.pos.y).str(slot.kind);
    h.num(this.route ? this.route.points.length : -1);
    for (const p of this.route?.points ?? []) h.num(p.x).num(p.y);
  }
}
