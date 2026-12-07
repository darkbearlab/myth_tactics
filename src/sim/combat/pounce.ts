import { DT } from '../constants';
import type { PounceDef } from '../data/units';
import type { SimEvent } from '../events';
import type { Vec2 } from '../math';
import { distance } from '../steering';
import type { UnitState } from '../unit';
import { canShoot, disengage, standHere } from '../unit';
import type { CombatWorld } from './world';
import { bearing } from './world';

/** 撲倒的狀態：蓄力、衝鋒、壓制、冷卻（SPEC §4.4） */
export interface PounceState {
  readonly phase: 'windup' | 'leap' | 'pin' | 'cooldown';
  readonly targetId: number;
  /** 衝鋒方向（單位向量）；蓄力結束時決定 */
  readonly dir: Vec2;
  /** 蓄力或冷卻還剩幾拍 */
  readonly ticks: number;
  /** 已經衝了多遠 */
  readonly travelled: number;
}

/** 落單：這個距離內沒有隊友（公尺）【暫定】 */
const ALONE_RADIUS = 3;
/** 拖行時每一小步的長度（公尺），每一步都檢查能不能站 */
const DRAG_STEP = 0.25;
/** 判定撞到人時多留的空隙（公尺） */
const HIT_SLACK = 0.1;

const ticksOf = (seconds: number): number => Math.max(1, Math.round(seconds / DT));

export interface PounceWorld extends CombatWorld {
  /** 離開移動隊伍並取消尋路 */
  release(u: UnitState): void;
}

/**
 * 撲倒者的行為（SPEC §4.4）：在範圍內蓄力，沿固定方向衝鋒；撞到第一名敵人就把他撲倒、
 * 一起往前滑，接著壓著他打，直到自己受傷才放開，再冷卻一段時間。
 */
export class Pounces {
  constructor(private readonly world: PounceWorld) {}

  /** 撲倒者每拍先呼叫；回傳 true 代表這一拍由撲倒處理，不走一般的交戰 */
  update(u: UnitState): boolean {
    const def = u.def.pounce;
    if (!def) return false;
    const s = u.pounce;
    if (!s) return this.tryStart(u, def);
    if (s.phase === 'cooldown') {
      u.pounce = s.ticks <= 1 ? null : { ...s, ticks: s.ticks - 1 };
      return false;
    }
    const target = this.world.find(s.targetId);
    if (s.phase === 'windup') {
      if (!target) {
        u.pounce = null;
        return false;
      }
      u.aimFacing = bearing(u.pos, target.pos);
      if (s.ticks > 1) {
        u.pounce = { ...s, ticks: s.ticks - 1 };
        return true;
      }
      // 方向在出發時決定，之後不再追蹤，所以可以閃開
      const d = Math.max(distance(u.pos, target.pos), 1e-6);
      u.pounce = { ...s, phase: 'leap', ticks: 0, dir: { x: (target.pos.x - u.pos.x) / d, y: (target.pos.y - u.pos.y) / d } };
      return true;
    }
    if (s.phase === 'leap') return true;
    // 壓制中：目標倒下就放開；否則用一般近戰持續攻擊他
    if (!target || target.pinnedBy !== u.id) {
      this.free(u, def, false);
      return false;
    }
    u.orderTarget = target.id;
    return false;
  }

  /** 範圍內知道的敵人中，選最適合撲的：落單、背對自己、會射箭的優先 */
  private tryStart(u: UnitState, def: PounceDef): boolean {
    if (u.mired || u.action || u.stance === 'hold') return false;
    const w = this.world;
    let best: UnitState | null = null;
    let bestScore = Infinity;
    for (const e of w.active) {
      if (e.team === u.team || e.pinnedBy !== null || !w.knows(u, e)) continue;
      const d = distance(u.pos, e.pos);
      if (d > def.range || d < def.minRange || !w.grid.lineWalkable(u.pos, e.pos)) continue;
      const alone = !w.active.some((a) => a !== e && a.team === e.team && distance(a.pos, e.pos) <= ALONE_RADIUS);
      const back = Math.cos(e.facing - bearing(e.pos, u.pos)) < 0;
      const score = d - (alone ? 4 : 0) - (back ? 2 : 0) - (canShoot(e) ? 3 : 0);
      if (score < bestScore || (score === bestScore && best !== null && e.id < best.id)) {
        best = e;
        bestScore = score;
      }
    }
    if (!best) return false;
    w.release(u);
    disengage(u);
    standHere(u);
    u.pounce = { phase: 'windup', targetId: best.id, dir: { x: 0, y: 0 }, ticks: ticksOf(def.windup), travelled: 0 };
    u.aimFacing = bearing(u.pos, best.pos);
    w.emit({ type: 'pounceStarted', unitId: u.id, targetId: best.id });
    return true;
  }

  /** 移動衝鋒中的撲倒者；在所有人移動之後呼叫 */
  move(active: readonly UnitState[]): void {
    for (const u of active) {
      const s = u.pounce;
      const def = u.def.pounce;
      if (!s || !def || s.phase !== 'leap') continue;
      const step = Math.min(def.speed * DT, def.maxDistance - s.travelled);
      const next = { x: u.pos.x + s.dir.x * step, y: u.pos.y + s.dir.y * step };
      const hit = this.firstHit(u, next);
      if (hit) {
        this.pin(u, hit, def);
        continue;
      }
      if (step <= 0 || !this.canStand(u, next, [u])) {
        this.free(u, def, false);
        continue;
      }
      u.pos = next;
      u.facing = Math.atan2(s.dir.y, s.dir.x);
      u.pounce = { ...s, travelled: s.travelled + step };
    }
  }

  /** 衝到 next 時最先碰到的敵人；距離相同時看編號 */
  private firstHit(u: UnitState, next: Vec2): UnitState | null {
    let best: UnitState | null = null;
    let bestD = Infinity;
    for (const e of this.world.index.near(next.x, next.y, u.def.radius + 1)) {
      if (e.team === u.team || e.status !== 'active' || e.pinnedBy !== null) continue;
      const d = distance(next, e.pos);
      if (d > u.def.radius + e.def.radius + HIT_SLACK) continue;
      if (d < bestD || (d === bestD && best !== null && e.id < best.id)) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  /** 這一點能不能站：可以走，也不會和其他人重疊（ignore 裡的人除外） */
  private canStand(u: UnitState, p: Vec2, ignore: readonly UnitState[]): boolean {
    if (!this.world.grid.isWalkable(p.x, p.y)) return false;
    return !this.world.index
      .near(p.x, p.y, u.def.radius + 1)
      .some((o) => !ignore.includes(o) && o.status === 'active' && distance(o.pos, p) < o.def.radius + u.def.radius - 1e-9);
  }

  /** 撲倒：兩人一起沿衝鋒方向往前滑，然後壓住目標 */
  private pin(u: UnitState, e: UnitState, def: PounceDef): void {
    const s = u.pounce!;
    this.world.release(e);
    disengage(e);
    e.action = null;
    e.braced = false;
    e.pinnedBy = u.id;
    const both = [u, e];
    for (let moved = 0; moved + DRAG_STEP <= def.drag + 1e-9; moved += DRAG_STEP) {
      const to = { x: e.pos.x + s.dir.x * DRAG_STEP, y: e.pos.y + s.dir.y * DRAG_STEP };
      if (!this.canStand(e, to, both)) break;
      e.pos = to;
    }
    // 撲倒者趴在目標身上，緊貼在衝來的方向那一側
    const gap = u.def.radius + e.def.radius;
    const on = { x: e.pos.x - s.dir.x * gap, y: e.pos.y - s.dir.y * gap };
    if (this.canStand(u, on, both)) u.pos = on;
    u.facing = Math.atan2(s.dir.y, s.dir.x);
    standHere(e);
    standHere(u);
    u.pounce = { ...s, phase: 'pin', targetId: e.id };
    u.orderTarget = e.id;
    this.world.emit({ type: 'pinned', unitId: u.id, targetId: e.id });
  }

  /** 結束撲倒或壓制，進入冷卻；hurt 是 true 時先往後退一步 */
  private free(u: UnitState, def: PounceDef, hurt: boolean): void {
    const s = u.pounce;
    const target = s ? this.world.find(s.targetId) : undefined;
    if (target && target.pinnedBy === u.id) {
      target.pinnedBy = null;
      this.world.emit({ type: 'released', unitId: u.id, targetId: target.id });
    }
    if (hurt && s) {
      const back = { x: u.pos.x - s.dir.x * def.backoff, y: u.pos.y - s.dir.y * def.backoff };
      if (this.canStand(u, back, [u])) u.pos = back;
    }
    u.orderTarget = null;
    u.foe = null;
    u.aimFacing = null;
    standHere(u);
    u.pounce = { phase: 'cooldown', targetId: s?.targetId ?? -1, dir: s?.dir ?? { x: 0, y: 0 }, ticks: ticksOf(def.cooldown), travelled: 0 };
  }

  /** 壓制中的撲倒者只要受到傷害就放開目標 */
  afterDamage(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'damage') continue;
      const u = this.world.find(e.targetId);
      if (u?.pounce?.phase === 'pin' && u.def.pounce) this.free(u, u.def.pounce, true);
    }
  }

  /** 有人陣亡：撲倒者死了就放開目標；被壓住的人死了，撲倒者在下一拍會放開 */
  onDeath(dead: UnitState, active: readonly UnitState[]): void {
    if (dead.pounce?.phase === 'pin') {
      const target = active.find((t) => t.id === dead.pounce!.targetId);
      if (target && target.pinnedBy === dead.id) target.pinnedBy = null;
    }
    dead.pounce = null;
  }
}
