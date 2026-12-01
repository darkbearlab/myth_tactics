import type { Command } from './commands';
import type { SimEvent } from './events';
import { groupGoals, stepStraight } from './movement';
import { Rng } from './rng';
import { StateHasher } from './stateHash';
import type { TerrainQuery } from './terrain/heightfield';
import type { UnitSpawn, UnitState, UnitView } from './unit';
import { createUnit } from './unit';

export interface BattleSetup {
  readonly seed: number;
  readonly terrain: TerrainQuery;
  readonly spawns: readonly UnitSpawn[];
}

/** 畫面和介面只能取得這個唯讀介面 */
export interface BattleView {
  readonly seed: number;
  readonly tick: number;
  readonly terrain: TerrainQuery;
  /** 依編號由小到大排列 */
  readonly units: readonly UnitView[];
  /** 目前的狀態雜湊，不會改變狀態 */
  hash(): string;
}

/** 一場模擬。外部只能用 enqueue 下指令，再用 step 推進一拍。 */
export class Battle implements BattleView {
  readonly seed: number;
  readonly terrain: TerrainQuery;
  private currentTick = 0;
  private readonly rng: Rng;
  private readonly state: UnitState[];
  private readonly byId = new Map<number, UnitState>();
  private queue: Command[] = [];

  constructor(setup: BattleSetup) {
    this.seed = setup.seed;
    this.terrain = setup.terrain;
    this.rng = new Rng(setup.seed);
    this.state = setup.spawns.map(createUnit).sort((a, b) => a.id - b.id);
    for (const u of this.state) {
      if (this.byId.has(u.id)) throw new Error(`duplicate unit id ${u.id}`);
      if (!this.terrain.contains(u.pos.x, u.pos.y)) throw new Error(`unit ${u.id} out of bounds`);
      this.byId.set(u.id, u);
    }
  }

  get tick(): number {
    return this.currentTick;
  }

  get units(): readonly UnitView[] {
    return this.state;
  }

  /** 先複製一份，之後外部再修改原本的物件也不會影響 sim */
  enqueue(cmd: Command): void {
    this.queue.push({ type: cmd.type, unitIds: [...cmd.unitIds], point: { x: cmd.point.x, y: cmd.point.y } });
  }

  /** 推進一拍，回傳這一拍發生的事 */
  step(): readonly SimEvent[] {
    const events: SimEvent[] = [];
    const commands = this.queue;
    this.queue = [];
    for (const c of commands) this.apply(c, events);
    for (const u of this.state) if (stepStraight(u)) events.push({ type: 'arrived', unitId: u.id });
    this.currentTick++;
    return events;
  }

  private apply(cmd: Command, events: SimEvent[]): void {
    const { x, y } = cmd.point;
    // NaN 的比較結果都是 false，所以不合法的數字也會在這裡被擋下
    if (!this.terrain.contains(x, y)) {
      events.push({ type: 'commandRejected', reason: 'outOfBounds' });
      return;
    }
    // 去掉重複和不存在的編號，再依編號排序，結果就不受選取順序影響
    const units = [...new Set(cmd.unitIds)]
      .map((id) => this.byId.get(id))
      .filter((u): u is UnitState => u !== undefined)
      .sort((a, b) => a.id - b.id);
    if (units.length === 0) {
      events.push({ type: 'commandRejected', reason: 'noUnits' });
      return;
    }
    const goals = groupGoals(units, cmd.point, this.terrain);
    units.forEach((u, i) => {
      u.goal = goals[i]!;
      events.push({ type: 'moveStarted', unitId: u.id });
    });
  }

  hash(): string {
    const h = new StateHasher().num(this.seed).num(this.currentTick).num(this.rng.state).num(this.state.length);
    for (const u of this.state) {
      h.num(u.id).num(u.pos.x).num(u.pos.y).num(u.prevPos.x).num(u.prevPos.y).num(u.facing).num(u.prevFacing);
      h.bool(u.goal !== null);
      if (u.goal) h.num(u.goal.x).num(u.goal.y);
    }
    h.num(this.queue.length);
    for (const c of this.queue) {
      h.str(c.type).num(c.point.x).num(c.point.y).num(c.unitIds.length);
      for (const id of c.unitIds) h.num(id);
    }
    return h.digest();
  }
}
