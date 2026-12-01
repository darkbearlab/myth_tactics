import { CollisionSolver } from './collision';
import type { Command } from './commands';
import { cloneCommand } from './commands';
import { BODY_RULES, MARCH } from './data/movement';
import type { HaltReason, RejectReason, SimEvent } from './events';
import type { GroupView } from './formation/group';
import { groupOwner, MoveGroup } from './formation/group';
import type { PlannedSlot, SlotOffset } from './formation/slots';
import { formationOffsets, placeSlots, rankSort } from './formation/slots';
import type { Vec2 } from './math';
import { CELL_STEEP, NavGrid } from './nav/grid';
import type { PathStats } from './nav/pathService';
import { PathService } from './nav/pathService';
import { Rng } from './rng';
import { SpatialIndex } from './spatial';
import { StateHasher } from './stateHash';
import { distance, Steering } from './steering';
import type { TerrainQuery } from './terrain/heightfield';
import type { Obstacle } from './terrain/mapData';
import type { UnitSpawn, UnitState, UnitView } from './unit';
import { createUnit, hashUnit, resetTravel, standHere, unitOwner } from './unit';

export interface BattleSetup {
  readonly seed: number;
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  readonly spawns: readonly UnitSpawn[];
}

/** 移動或變換陣型的結果預覽 */
export type MovePreview =
  | { readonly ok: true; readonly facing: number; readonly slots: readonly PlannedSlot[]; readonly excluded: readonly number[] }
  | { readonly ok: false; readonly reason: RejectReason };

/** 除錯用的尋路格資料；不能修改 */
export interface NavView {
  readonly cols: number;
  readonly rows: number;
  center(i: number): Vec2;
  stateAt(i: number): number;
}

/** 畫面、輸入和介面只能取得這個唯讀介面 */
export interface BattleView {
  readonly seed: number;
  readonly tick: number;
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  /** 依編號由小到大排列 */
  readonly units: readonly UnitView[];
  readonly groups: readonly GroupView[];
  readonly nav: NavView;
  readonly pathStats: Readonly<PathStats>;
  readonly pathsPending: number;
  unit(id: number): UnitView | undefined;
  /** 預覽指令的站位。只查詢，不會改變狀態。 */
  preview(cmd: Command): MovePreview;
  /** 目前的狀態雜湊，不會改變狀態 */
  hash(): string;
}

type Plan =
  | {
      readonly ok: true;
      readonly units: readonly UnitState[];
      readonly excluded: readonly { readonly unit: UnitState; readonly reason: HaltReason }[];
      readonly center: Vec2;
      readonly facing: number;
      readonly offsets: readonly SlotOffset[];
      readonly slots: readonly PlannedSlot[];
    }
  | { readonly ok: false; readonly reason: RejectReason };

/** 行軍時目標會慢慢移動；差距在這個範圍內，仍可使用原本找到的路（公尺） */
const MAX_GOAL_DRIFT = 3;

/** 一場模擬。外部只能用 enqueue 下指令，再用 step 推進一拍。 */
export class Battle implements BattleView {
  readonly seed: number;
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  readonly nav: NavView;
  private currentTick = 0;
  private nextGroupId = 1;
  private readonly rng: Rng;
  private readonly grid: NavGrid;
  private readonly paths: PathService;
  private readonly index = new SpatialIndex();
  private readonly steering: Steering;
  private readonly state: UnitState[];
  private readonly byId = new Map<number, UnitState>();
  private moveGroups: MoveGroup[] = [];
  private queue: Command[] = [];

  constructor(setup: BattleSetup) {
    this.seed = setup.seed;
    this.terrain = setup.terrain;
    this.obstacles = setup.obstacles;
    this.rng = new Rng(setup.seed);
    this.state = setup.spawns.map(createUnit).sort((a, b) => a.id - b.id);
    // 目前所有單位的身體大小相同；之後若不同，就用最大的半徑
    const radius = this.state.reduce((r, u) => Math.max(r, u.def.radius), 0);
    const grid = new NavGrid(setup.terrain, setup.obstacles, radius);
    this.grid = grid;
    this.nav = { cols: grid.cols, rows: grid.rows, center: (i) => grid.center(i), stateAt: (i) => grid.state[i]! };
    this.paths = new PathService(grid);
    this.steering = new Steering(grid, new CollisionSolver(grid, this.index), this.paths, this.index);
    this.checkSpawns();
  }

  private checkSpawns(): void {
    this.state.forEach((u, i) => {
      if (this.byId.has(u.id)) throw new Error(`duplicate unit id ${u.id}`);
      if (!this.grid.isWalkable(u.pos.x, u.pos.y)) throw new Error(`unit ${u.id} cannot stand at its spawn`);
      const clash = this.state.slice(0, i).find((o) => distance(o.pos, u.pos) < o.def.radius + u.def.radius);
      if (clash) throw new Error(`units ${clash.id} and ${u.id} overlap`);
      this.byId.set(u.id, u);
    });
  }

  get tick(): number {
    return this.currentTick;
  }

  get units(): readonly UnitView[] {
    return this.state;
  }

  get groups(): readonly GroupView[] {
    return this.moveGroups;
  }

  get pathStats(): Readonly<PathStats> {
    return this.paths.stats;
  }

  get pathsPending(): number {
    return this.paths.pending;
  }

  unit(id: number): UnitView | undefined {
    return this.byId.get(id);
  }

  enqueue(cmd: Command): void {
    this.queue.push(cloneCommand(cmd));
  }

  /** 推進一拍，回傳這一拍發生的事 */
  step(): readonly SimEvent[] {
    const events: SimEvent[] = [];
    const commands = this.queue;
    this.queue = [];
    for (const u of this.state) {
      u.prevPos = u.pos;
      u.prevFacing = u.facing;
      u.yielded = 0;
    }
    for (const c of commands) this.apply(c, events);
    for (const g of this.moveGroups) g.update(events);
    this.moveGroups = this.moveGroups.filter((g) => g.phase !== 'done');
    this.updateIdle(events);
    this.deliverPaths(events);
    this.index.rebuild(this.state);
    for (const u of this.state) this.steering.step(u, this.currentTick);
    this.currentTick++;
    return events;
  }

  // ───────────── 指令 ─────────────

  private ownUnits(cmd: Command): UnitState[] {
    // 去掉重複、不存在和其他隊伍的編號，再依編號排序，結果就不受選取順序影響
    return [...new Set(cmd.unitIds)]
      .map((id) => this.byId.get(id))
      .filter((u): u is UnitState => u !== undefined && u.team === cmd.team)
      .sort((a, b) => a.id - b.id);
  }

  private apply(cmd: Command, events: SimEvent[]): void {
    const units = this.ownUnits(cmd);
    if (cmd.type === 'stop' || cmd.type === 'hold') {
      if (units.length === 0) {
        events.push({ type: 'commandRejected', reason: 'noUnits' });
        return;
      }
      for (const u of units) {
        // 已經在站位上的人不用重新站穩
        const keepPost = u.groupId === null && u.target === null && distance(u.pos, u.post) <= BODY_RULES.arriveDistance;
        this.release(u);
        if (!keepPost) standHere(u);
        u.holding = cmd.type === 'hold';
      }
      return;
    }
    const plan = this.plan(cmd, units);
    if (!plan.ok) {
      events.push({ type: 'commandRejected', reason: plan.reason });
      return;
    }
    for (const e of plan.excluded) {
      this.release(e.unit);
      standHere(e.unit);
      events.push({ type: 'unitHalted', unitId: e.unit.id, reason: e.reason });
    }
    for (const u of plan.units) this.release(u);
    this.startGroup(cmd, plan, events);
  }

  /** 離開目前的隊伍，並取消個人的尋路 */
  private release(u: UnitState): void {
    if (u.groupId !== null) {
      const g = this.moveGroups.find((m) => m.id === u.groupId);
      g?.remove(u.id);
      if (g?.phase === 'done') this.paths.cancel(groupOwner(g.id));
    }
    this.moveGroups = this.moveGroups.filter((g) => g.phase !== 'done');
    u.groupId = null;
    this.paths.cancel(unitOwner(u.id));
  }

  private startGroup(cmd: Command, plan: Extract<Plan, { ok: true }>, events: SimEvent[]): void {
    const start = nearestTo(plan.units, centroid(plan.units)).pos;
    const direct =
      cmd.type === 'setFormation' ||
      (distance(start, plan.center) <= MARCH.directDistance && this.grid.lineWalkable(start, plan.center));
    const id = this.nextGroupId++;
    const group = new MoveGroup(id, plan.units, plan.slots, plan.offsets, plan.facing, !direct, start, this.grid);
    this.moveGroups.push(group);
    events.push({ type: 'moveStarted', unitIds: plan.units.map((u) => u.id) });
    if (direct) return;
    const request = { owner: groupOwner(id), start, goal: plan.center, reason: 'order' } as const;
    if (!this.paths.request(request, this.currentTick)) group.setPath(null, events);
  }

  /** 計算站位。下令和預覽都使用這一段，所以兩者的站位規則相同。 */
  private plan(cmd: Extract<Command, { type: 'move' | 'setFormation' }>, units: readonly UnitState[]): Plan {
    if (units.length === 0) return { ok: false, reason: 'noUnits' };
    if (!isOptionalNumber(cmd.facing) || !isOptionalNumber(cmd.width) || (cmd.width !== null && cmd.width < 0)) {
      return { ok: false, reason: 'invalid' };
    }
    const from = centroid(units);
    let center: Vec2;
    if (cmd.type === 'move') {
      center = cmd.point;
      // NaN 的比較結果都是 false，所以不合法的數字也會在這裡被擋下
      if (!this.terrain.contains(center.x, center.y)) return { ok: false, reason: 'outOfBounds' };
      if (!this.grid.isWalkable(center.x, center.y)) {
        const steep = this.grid.state[this.grid.indexAt(center.x, center.y)] === CELL_STEEP;
        return { ok: false, reason: steep ? 'tooSteep' : 'blockedGround' };
      }
    } else {
      // 隊伍中心可能剛好在障礙物裡，這時改用離中心最近的人
      center = this.grid.isWalkable(from.x, from.y) ? from : nearestTo(units, from).pos;
    }

    const component = this.grid.componentAt(center.x, center.y);
    const reachable = units.filter((u) => this.grid.componentAt(u.pos.x, u.pos.y) === component);
    if (reachable.length === 0) return { ok: false, reason: 'unreachable' };

    const facing = cmd.facing ?? this.defaultFacing(cmd, reachable, from, center);
    const ranked = rankSort(reachable);
    const offsets = formationOffsets(cmd.formation, ranked.length, cmd.width);
    const moving = new Set(reachable);
    // 沒有收到指令的人，使用他們應該站的位置；正在移動的人也不會被搶走站位
    const others = this.state.filter((u) => !moving.has(u)).map((u) => u.post);
    const slots = placeSlots(this.grid, ranked.map((u) => u.def.kind), offsets, center, facing, others);
    const placed = ranked.slice(0, slots.length);
    if (placed.length === 0) return { ok: false, reason: 'blockedGround' };
    return {
      ok: true,
      units: placed,
      excluded: [
        ...units.filter((u) => !moving.has(u)).map((unit) => ({ unit, reason: 'unreachable' as const })),
        ...ranked.slice(slots.length).map((unit) => ({ unit, reason: 'noSlot' as const })),
      ],
      center,
      facing,
      offsets: offsets.slice(0, placed.length),
      slots,
    };
  }

  /** 移動時面向前進方向；原地變換陣型或距離很短時，維持多數人的面向 */
  private defaultFacing(cmd: Command, units: readonly UnitState[], from: Vec2, to: Vec2): number {
    if (cmd.type === 'move' && distance(from, to) > 0.5) return Math.atan2(to.y - from.y, to.x - from.x);
    let x = 0;
    let y = 0;
    for (const u of units) {
      x += Math.cos(u.postFacing);
      y += Math.sin(u.postFacing);
    }
    return x * x + y * y > 1e-6 ? Math.atan2(y, x) : units[0]!.postFacing;
  }

  preview(cmd: Command): MovePreview {
    if (cmd.type !== 'move' && cmd.type !== 'setFormation') return { ok: false, reason: 'invalid' };
    const plan = this.plan(cmd, this.ownUnits(cmd));
    return plan.ok ? { ok: true, facing: plan.facing, slots: plan.slots, excluded: plan.excluded.map((e) => e.unit.id) } : plan;
  }

  // ───────────── 待命與尋路 ─────────────

  /** 待命的人被請開後，稍等一下再走回站位 */
  private updateIdle(events: SimEvent[]): void {
    for (const u of this.state) {
      if (u.groupId !== null) continue;
      const d = distance(u.pos, u.post);
      if (u.returning) {
        if (d <= BODY_RULES.arriveDistance) {
          u.returning = false;
          u.target = null;
          resetTravel(u);
        } else if (u.stuckLevel >= BODY_RULES.stuckGiveUp) {
          this.paths.cancel(unitOwner(u.id));
          standHere(u);
          if (d > BODY_RULES.settleDistance) events.push({ type: 'unitHalted', unitId: u.id, reason: 'blocked' });
        }
        continue;
      }
      if (d <= BODY_RULES.arriveDistance) {
        u.returnDelay = 0;
        continue;
      }
      u.returnDelay++;
      // 只偏離一點點時，直接把目前位置當成站位，不用來回移動
      if (u.returnDelay < BODY_RULES.returnDelayTicks) continue;
      u.returnDelay = 0;
      if (d <= BODY_RULES.returnDistance) u.post = u.pos;
      else {
        u.returning = true;
        u.target = u.post;
        resetTravel(u);
      }
    }
  }

  private deliverPaths(events: SimEvent[]): void {
    for (const r of this.paths.update(this.currentTick, () => this.occupiedCells())) {
      const g = this.moveGroups.find((m) => groupOwner(m.id) === r.owner);
      if (g) {
        g.setPath(r.path, events);
        continue;
      }
      const u = this.state.find((s) => unitOwner(s.id) === r.owner);
      // 等待期間已經停下，或找不到路時，維持原本的移動方式
      if (!u || !u.target || !r.path) continue;
      // 等待期間目標已經換到別處（例如交換站位），這條路就不能用了
      if (distance(r.goal, u.target) > MAX_GOAL_DRIFT) continue;
      u.route = r.path;
      u.routeIndex = 1;
      u.routeAvoidsUnits = u.stuckLevel >= BODY_RULES.stuckRepath;
    }
    this.moveGroups = this.moveGroups.filter((m) => m.phase !== 'done');
  }

  /** 站穩的人所在的格子；路徑會盡量繞開，但真的沒有別條路時仍可經過 */
  private occupiedCells(): Uint8Array {
    const out = new Uint8Array(this.grid.cols * this.grid.rows);
    for (const u of this.state) if (u.braced) this.grid.markDisc(out, u.pos.x, u.pos.y, u.def.radius * 2);
    return out;
  }

  hash(): string {
    const h = new StateHasher().num(this.seed).num(this.currentTick).num(this.rng.state).num(this.nextGroupId);
    h.num(this.state.length);
    for (const u of this.state) hashUnit(h, u);
    h.num(this.moveGroups.length);
    for (const g of this.moveGroups) g.hashInto(h);
    this.paths.hashInto(h);
    h.num(this.queue.length);
    for (const c of this.queue) {
      h.str(c.type).str(c.team).num(c.unitIds.length);
      for (const id of c.unitIds) h.num(id);
      if (c.type === 'move') h.num(c.point.x).num(c.point.y);
      if (c.type === 'move' || c.type === 'setFormation') h.str(c.formation).num(c.facing ?? -1e9).num(c.width ?? -1e9);
    }
    return h.digest();
  }
}

function isOptionalNumber(v: number | null): boolean {
  return v === null || Number.isFinite(v);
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

/** 距離相同時，使用編號較小的人 */
function nearestTo(units: readonly UnitState[], p: Vec2): UnitState {
  return units.reduce((best, u) => (distance(u.pos, p) < distance(best.pos, p) ? u : best));
}
