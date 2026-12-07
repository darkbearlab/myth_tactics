import { TICK_RATE } from './constants';
import type { TalkDef, TalkLine } from './data/script';
import { SCRIPT_RULES } from './data/script';
import type { SimEvent } from './events';
import type { Vec2 } from './math';
import type { NavGrid } from './nav/grid';
import type { StateHasher } from './stateHash';
import { distance } from './steering';
import { standHere } from './unit';
import type { UnitState } from './unit';

/** 外部可讀的對話狀態 */
export interface TalkView {
  readonly id: string;
  readonly index: number;
  readonly line: TalkLine;
  /** 說話的人；旁白是 null */
  readonly speakerId: number | null;
  /** 這段對話的演員：說話或走動的人（還在場的） */
  readonly actorIds: readonly number[];
}

export interface TalkWorld {
  readonly active: readonly UnitState[];
  readonly grid: NavGrid;
  /** 讓演員離開原本的移動群組 */
  release(u: UnitState): void;
  emit(e: SimEvent): void;
}

interface Walk {
  readonly unit: UnitState;
  readonly to: Vec2;
}

/**
 * 對話（SPEC §22.10）：進行中世界暫停，只有演員照台詞走動；玩家用 talk 指令換下一句或跳過。
 * 同時觸發的對話依序排隊。只看指令和固定的走路規則，不用亂數。
 */
export class Talks {
  private readonly defs: ReadonlyMap<string, TalkDef>;
  private queue: string[] = [];
  private current: { def: TalkDef; index: number } | null = null;
  private walks: Walk[] = [];
  private readonly done = new Set<string>();

  constructor(talks: readonly TalkDef[]) {
    this.defs = new Map(talks.map((t) => [t.id, t]));
  }

  get active(): boolean {
    return this.current !== null;
  }

  finished(id: string): boolean {
    return this.done.has(id);
  }

  /** 排進對話；沒有在進行的對話時馬上開始 */
  start(id: string, w: TalkWorld): void {
    if (!this.defs.has(id) || this.done.has(id) || this.queue.includes(id) || this.current?.def.id === id) return;
    this.queue.push(id);
    if (!this.current) this.next(w);
  }

  view(active: readonly UnitState[]): TalkView | null {
    const c = this.current;
    if (!c) return null;
    const line = c.def.lines[c.index]!;
    return { id: c.def.id, index: c.index, line, speakerId: this.speaker(line, active)?.id ?? null, actorIds: this.actors(c.def, active).map((u) => u.id) };
  }

  private speaker(line: TalkLine, active: readonly UnitState[]): UnitState | null {
    return line.speaker ? this.byLabel(line.speaker, active) : null;
  }

  /** 腳本名稱對到的人；沒有時找這個兵種的我方士兵（沒潰散的）。同樣符合時取編號最小的 */
  private byLabel(label: string, active: readonly UnitState[]): UnitState | null {
    const first = (list: UnitState[]): UnitState | null => list.sort((a, b) => a.id - b.id)[0] ?? null;
    return first(active.filter((u) => u.label === label)) ?? first(active.filter((u) => u.team === 'player' && !u.routed && u.def.kind === label));
  }

  private actors(def: TalkDef, active: readonly UnitState[]): UnitState[] {
    const labels = new Set(def.lines.flatMap((l) => [...(l.speaker ? [l.speaker] : []), ...(l.moves ?? []).map((m) => m.actor)]));
    return [...labels].map((l) => this.byLabel(l, active)).filter((u): u is UnitState => u !== null);
  }

  /** 換下一句；skip 時整段結束 */
  advance(skip: boolean, w: TalkWorld): void {
    const c = this.current;
    if (!c) return;
    if (skip || c.index + 1 >= c.def.lines.length) {
      this.end(skip, w);
      return;
    }
    c.index++;
    this.showLine(w);
  }

  private next(w: TalkWorld): void {
    const id = this.queue.shift();
    if (id === undefined) return;
    this.current = { def: this.defs.get(id)!, index: 0 };
    w.emit({ type: 'talkStarted', talk: id });
    this.showLine(w);
  }

  private showLine(w: TalkWorld): void {
    const c = this.current!;
    const line = c.def.lines[c.index]!;
    for (const m of line.moves ?? []) {
      const u = this.byLabel(m.actor, w.active);
      if (!u) continue;
      w.release(u);
      standHere(u);
      this.walks = this.walks.filter((x) => x.unit !== u);
      this.walks.push({ unit: u, to: m.to });
    }
    w.emit({ type: 'talkLine', talk: c.def.id, index: c.index, line: line.line, speakerId: this.speaker(line, w.active)?.id ?? null });
  }

  private end(skipped: boolean, w: TalkWorld): void {
    const c = this.current!;
    // 跳過或結束時，還在走的人直接放到終點附近能站的地方
    for (const walk of this.walks) this.finishWalk(walk, w.grid);
    this.walks = [];
    this.done.add(c.def.id);
    this.current = null;
    w.emit({ type: 'talkEnded', talk: c.def.id, skipped });
    this.next(w);
  }

  private finishWalk(walk: Walk, grid: NavGrid): void {
    const u = walk.unit;
    if (u.status !== 'active') return;
    const comp = grid.componentAt(u.pos.x, u.pos.y);
    const spot = grid.nearestOpen(walk.to, comp, 3);
    if (spot && grid.lineWalkable(u.pos, spot)) {
      u.pos = spot;
      u.prevPos = spot;
    }
    standHere(u);
  }

  /** 對話中的每一拍：演員直線走向終點，被擋住就停下 */
  update(w: TalkWorld): void {
    this.walks = this.walks.filter((walk) => {
      const u = walk.unit;
      if (u.status !== 'active') return false;
      const d = distance(u.pos, walk.to);
      const step = (u.def.speed * SCRIPT_RULES.talkWalk) / TICK_RATE;
      if (d <= step) {
        if (w.grid.isWalkable(walk.to.x, walk.to.y)) u.pos = { ...walk.to };
        standHere(u);
        return false;
      }
      const dir = { x: (walk.to.x - u.pos.x) / d, y: (walk.to.y - u.pos.y) / d };
      const next = { x: u.pos.x + dir.x * step, y: u.pos.y + dir.y * step };
      u.facing = Math.atan2(dir.y, dir.x);
      if (!w.grid.isWalkable(next.x, next.y)) {
        standHere(u);
        return false;
      }
      u.pos = next;
      u.post = next;
      return true;
    });
  }

  hashInto(h: StateHasher): void {
    h.str(this.current?.def.id ?? '').num(this.current?.index ?? -1).num(this.queue.length).num(this.done.size);
    for (const id of this.queue) h.str(id);
    for (const id of this.done) h.str(id);
    for (const w of this.walks) h.num(w.unit.id).num(w.to.x).num(w.to.y);
  }
}
