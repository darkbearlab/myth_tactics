import { PATHING } from '../data/pathing';
import type { Vec2 } from '../math';
import type { StateHasher } from '../stateHash';
import type { NavGrid } from './grid';
import { PathSearch } from './pathSearch';

/** 為什麼要尋路：新指令、直線走不通、卡住 */
export type PathReason = 'order' | 'detour' | 'stuck';

export interface PathRequest {
  readonly owner: string;
  readonly start: Vec2;
  readonly goal: Vec2;
  readonly reason: PathReason;
}

export interface PathResult {
  readonly owner: string;
  readonly goal: Vec2;
  /** null 代表找不到路 */
  readonly path: Vec2[] | null;
}

/** 除錯和效能報告用的累計數字；不影響結果 */
export interface PathStats {
  requested: number;
  completed: number;
  failed: number;
  cancelled: number;
  rejectedByCooldown: number;
  /** 上一拍搜尋的格數，以及到目前為止單拍最多搜尋幾格 */
  nodesLastTick: number;
  nodesMaxTick: number;
  readonly reasons: Record<PathReason, number>;
}

/** 尋路佇列：先來先處理，並限制每拍的請求數和搜尋格數（SPEC §6.4） */
export class PathService {
  readonly stats: PathStats = {
    requested: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    rejectedByCooldown: 0,
    nodesLastTick: 0,
    nodesMaxTick: 0,
    reasons: { order: 0, detour: 0, stuck: 0 },
  };
  private readonly search: PathSearch;
  private readonly queue: PathRequest[] = [];
  private active: PathRequest | null = null;
  /** 失敗的路 → 可以再試的時間（拍） */
  private readonly cooldown = new Map<string, number>();

  constructor(private readonly grid: NavGrid) {
    this.search = new PathSearch(grid);
  }

  get pending(): number {
    return this.queue.length + (this.active ? 1 : 0);
  }

  isPending(owner: string): boolean {
    return this.active?.owner === owner || this.queue.some((r) => r.owner === owner);
  }

  /** 起點所在的區域或目的地改變時，會視為不同的路，所以可以提早重試 */
  private key(r: PathRequest): string {
    return `${r.owner}:${this.grid.componentAt(r.start.x, r.start.y)}:${this.grid.indexAt(r.goal.x, r.goal.y)}`;
  }

  /**
   * 加入佇列。每個 owner 同時只保留最新的請求。
   * 同一條路剛失敗、還在等待時，回傳 false。
   */
  request(r: PathRequest, tick: number): boolean {
    const until = this.cooldown.get(this.key(r));
    if (until !== undefined && tick < until) {
      this.stats.rejectedByCooldown++;
      return false;
    }
    this.cancel(r.owner);
    this.queue.push(r);
    this.stats.requested++;
    this.stats.reasons[r.reason]++;
    return true;
  }

  /** 地形改變（門打開或關上）後，之前失敗的路可以馬上再試 */
  clearCooldown(): void {
    this.cooldown.clear();
  }

  cancel(owner: string): void {
    if (this.active?.owner === owner) {
      this.active = null;
      this.stats.cancelled++;
    }
    const i = this.queue.findIndex((r) => r.owner === owner);
    if (i < 0) return;
    this.queue.splice(i, 1);
    this.stats.cancelled++;
  }

  /** 處理一拍。occupied 只在開始新的搜尋時呼叫，搜尋途中不會改變。 */
  update(tick: number, occupied: () => Uint8Array): PathResult[] {
    for (const [k, until] of this.cooldown) if (tick >= until) this.cooldown.delete(k);
    const out: PathResult[] = [];
    let budget = PATHING.maxNodesPerTick;
    while (out.length < PATHING.maxRequestsPerTick && budget > 0) {
      if (!this.active) {
        const next = this.queue.shift();
        if (!next) break;
        this.active = next;
        this.search.begin(next.start, next.goal, occupied());
      }
      budget -= this.search.advance(budget);
      if (this.search.status === 'running') break;
      const r = this.active;
      this.active = null;
      if (this.search.status === 'found') {
        this.stats.completed++;
        out.push({ owner: r.owner, goal: r.goal, path: this.search.result() });
      } else {
        this.stats.failed++;
        this.cooldown.set(this.key(r), tick + PATHING.retryCooldownTicks);
        out.push({ owner: r.owner, goal: r.goal, path: null });
      }
    }
    this.stats.nodesLastTick = PATHING.maxNodesPerTick - budget;
    this.stats.nodesMaxTick = Math.max(this.stats.nodesMaxTick, this.stats.nodesLastTick);
    return out;
  }

  hashInto(h: StateHasher): void {
    const add = (r: PathRequest): void => {
      h.str(r.owner).str(r.reason).num(r.start.x).num(r.start.y).num(r.goal.x).num(r.goal.y);
    };
    h.bool(this.active !== null);
    if (this.active) {
      add(this.active);
      h.num(this.search.expanded).num(this.search.open);
    }
    h.num(this.queue.length);
    for (const r of this.queue) add(r);
    h.num(this.cooldown.size);
    for (const [k, until] of this.cooldown) h.str(k).num(until);
  }
}
