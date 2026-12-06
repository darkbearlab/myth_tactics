import { CLARITY_RULES } from './data/tags';
import { hasTag } from './tags';
import { canSee, lineClear } from './combat/sight';
import { VISION } from './data/vision';
import type { Team } from './data/units';
import { wrapAngle } from './math';
import type { SpatialIndex } from './spatial';
import type { StateHasher } from './stateHash';
import { distance } from './steering';
import type { TerrainQuery } from './terrain/heightfield';
import type { Foliage, Obstacle } from './terrain/mapData';
import type { Vec2 } from './math';
import type { UnitState } from './unit';

/** 迷霧格子的狀態：沒去過、去過但現在看不到、現在看得到 */
export type FogState = 0 | 1 | 2;

/** 玩家這一方的戰爭迷霧；畫面只讀 */
export interface FogView {
  readonly cols: number;
  readonly rows: number;
  /** 格子大小（公尺） */
  readonly cell: number;
  stateAt(x: number, y: number): FogState;
}

type Viewer = Pick<UnitState, 'pos' | 'facing' | 'def'>;

/** 視距：站得比較高看得比較遠（SPEC §3.6） */
export function sightRange(viewer: Viewer, targetZ: number, terrain: TerrainQuery, base = viewer.def.sight): number {
  const eye = terrain.heightAt(viewer.pos.x, viewer.pos.y) + viewer.def.eyeHeight;
  const bonus = Math.max(-VISION.maxPenalty, Math.min(VISION.maxBonus, (eye - targetZ) * VISION.heightBonus));
  return base * (1 + bonus);
}

/** 兩點之間穿過植被的遮蔽量：每一叢的穿越長度乘上濃密程度，加總起來（SPEC §3.7） */
export function foliageScreen(a: Vec2, b: Vec2, foliage: readonly Foliage[]): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let total = 0;
  for (const f of foliage) {
    // 線段和圓的交點，用參數 t（0～1）表示
    const fx = a.x - f.x;
    const fy = a.y - f.y;
    const p = (fx * dx + fy * dy) / Math.max(len2, 1e-12);
    const q = (fx * fx + fy * fy - f.r * f.r) / Math.max(len2, 1e-12);
    const disc = p * p - q;
    if (disc <= 0) continue;
    const root = Math.sqrt(disc);
    const t0 = Math.max(0, -p - root);
    const t1 = Math.min(1, -p + root);
    if (t1 > t0) total += (t1 - t0) * Math.sqrt(len2) * f.density;
  }
  return total;
}

/** 看向 to：距離加上植被的遮蔽，還在視距內嗎 */
function clearEnough(from: Vec2, to: Vec2, d: number, range: number, foliage: readonly Foliage[]): boolean {
  if (foliage.length === 0) return d <= range;
  const screen = foliageScreen(from, to, foliage);
  return screen <= VISION.foliageMax && d + screen * VISION.foliageCost <= range;
}

/**
 * 對方在不在視野內（不檢查地形和障礙物）：身邊一定察覺得到，澄明的人身邊一圈也是；其他要在面前的扇形內，
 * 而且距離加上植被的遮蔽在視距以內。range 可以指定視距，例如敵方小隊的警戒距離。
 */
export function inView(
  viewer: Viewer,
  target: Pick<UnitState, 'pos' | 'def'>,
  terrain: TerrainQuery,
  range?: number,
  foliage: readonly Foliage[] = [],
): boolean {
  const d = distance(viewer.pos, target.pos);
  if (d - viewer.def.radius - target.def.radius <= VISION.periphery) return true;
  // 澄明：身邊一定範圍內不看方向和遮擋（SPEC §19.7）；只看兵種本身的標籤
  if (viewer.def.tags?.includes('clarity') && d <= CLARITY_RULES.radius) return true;
  const z = terrain.heightAt(target.pos.x, target.pos.y) + target.def.bodyHeight * 0.5;
  const angle = Math.atan2(target.pos.y - viewer.pos.y, target.pos.x - viewer.pos.x);
  if (Math.abs(wrapAngle(angle - viewer.facing)) > VISION.halfCone) return false;
  return clearEnough(viewer.pos, target.pos, d, sightRange(viewer, z, terrain, range), foliage);
}

/**
 * 每個人看到的敵人，以及玩家這一方的戰爭迷霧（SPEC §3.6）。
 * 每拍只計算一部分人，依編號輪流，所以結果固定，不受電腦快慢影響。
 */
export class Vision implements FogView {
  readonly cols: number;
  readonly rows: number;
  readonly cell = VISION.fogCell;
  /** 單位編號 → 他最近一次看到的敵人 */
  private readonly seen = new Map<number, Set<number>>();
  /** 單位編號 → 他最近一次看到的迷霧格子（只有玩家這一方） */
  private readonly cells = new Map<number, number[]>();
  /** 每個格子目前有幾個人看得到，以及是否去過 */
  private readonly watchers: Uint16Array;
  private readonly explored: Uint8Array;

  constructor(
    private readonly terrain: TerrainQuery,
    private readonly obstacles: readonly Obstacle[],
    private readonly foliage: readonly Foliage[],
    /** 共享情報的範圍：同一組、同一支小隊，或整個隊伍 */
    private readonly groupOf: (u: UnitState) => string,
  ) {
    this.cols = Math.ceil(terrain.width / this.cell);
    this.rows = Math.ceil(terrain.height / this.cell);
    this.watchers = new Uint16Array(this.cols * this.rows);
    this.explored = new Uint8Array(this.cols * this.rows);
  }

  stateAt(x: number, y: number): FogState {
    const c = Math.floor(x / this.cell);
    const r = Math.floor(y / this.cell);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 0;
    const i = r * this.cols + c;
    return this.watchers[i]! > 0 ? 2 : this.explored[i]! > 0 ? 1 : 0;
  }

  /** 輪到的人更新看到的敵人和格子；all 是 true 時全部更新（開場時使用） */
  update(tick: number, active: readonly UnitState[], index: SpatialIndex, all = false): void {
    const alive = new Set(active.map((u) => u.id));
    for (const id of [...this.seen.keys()]) if (!alive.has(id)) this.forget(id);
    for (const u of active) {
      if (!all && (tick + u.id) % VISION.updateTicks !== 0) continue;
      this.look(u, index);
      if (u.team === 'player') this.sweep(u);
    }
  }

  private forget(id: number): void {
    this.seen.delete(id);
    for (const i of this.cells.get(id) ?? []) this.watchers[i]!--;
    this.cells.delete(id);
  }

  private look(u: UnitState, index: SpatialIndex): void {
    const found = new Set<number>();
    // 站得再高也不會超過最大加成，所以只找這個範圍內的人
    for (const e of index.near(u.pos.x, u.pos.y, u.def.sight * (1 + VISION.maxBonus) + VISION.periphery)) {
      if (e.team === u.team || e.status !== 'active') continue;
      // 澄明的人身邊一圈連遮擋也看得穿，和迷霧格子一致
      const clear = u.def.tags?.includes('clarity') === true && distance(u.pos, e.pos) <= CLARITY_RULES.radius;
      if (clear || (inView(u, e, this.terrain, undefined, this.foliage) && canSee(u, e, this.terrain, this.obstacles))) found.add(e.id);
    }
    this.seen.set(u.id, found);
  }

  /** 看得到的迷霧格子：在視野扇形內，而且從眼睛到格子中心沒有被擋住 */
  private sweep(u: UnitState): void {
    for (const i of this.cells.get(u.id) ?? []) this.watchers[i]!--;
    const out: number[] = [];
    const ground = this.terrain.heightAt(u.pos.x, u.pos.y);
    const eye = { x: u.pos.x, y: u.pos.y, z: ground + u.def.eyeHeight };
    const far = u.def.sight * (1 + VISION.maxBonus);
    // 澄明：身邊一定範圍內的霧看得穿（SPEC §19.7）
    const clear = hasTag(u, 'clarity');
    const c0 = Math.max(0, Math.floor((u.pos.x - far) / this.cell));
    const c1 = Math.min(this.cols - 1, Math.floor((u.pos.x + far) / this.cell));
    const r0 = Math.max(0, Math.floor((u.pos.y - far) / this.cell));
    const r1 = Math.min(this.rows - 1, Math.floor((u.pos.y + far) / this.cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = (c + 0.5) * this.cell;
        const y = (r + 0.5) * this.cell;
        const z = this.terrain.heightAt(x, y) + VISION.fogSampleHeight;
        const d = Math.hypot(x - u.pos.x, y - u.pos.y);
        const near = d <= VISION.periphery + this.cell || (clear && d <= CLARITY_RULES.radius);
        if (!near) {
          if (Math.abs(wrapAngle(Math.atan2(y - u.pos.y, x - u.pos.x) - u.facing)) > VISION.halfCone) continue;
          if (!clearEnough(u.pos, { x, y }, d, sightRange(u, z, this.terrain), this.foliage)) continue;
          if (!lineClear(eye, { x, y, z }, this.terrain, this.obstacles)) continue;
        }
        const i = r * this.cols + c;
        out.push(i);
        this.watchers[i]!++;
        this.explored[i] = 1;
      }
    }
    this.cells.set(u.id, out);
  }

  /**
   * u 知不知道 e：自己看到的一定知道。
   * 分組只在指揮範圍內共享：隊長和範圍內的隊員互相分享，範圍外的隊員只知道自己看到的（SPEC §3.6）。
   * 沒有分組的人，同一支小隊或同一個隊伍共享。
   */
  knows(u: UnitState, e: UnitState, active: readonly UnitState[]): boolean {
    const own = (a: UnitState): boolean => this.seen.get(a.id)?.has(e.id) === true;
    if (own(u)) return true;
    if (u.band !== null) {
      if (!u.captain && !u.inCommand) return false;
      return active.some((a) => a.team === u.team && a.band === u.band && (a.captain || a.inCommand) && own(a));
    }
    const group = this.groupOf(u);
    return active.some((a) => a.team === u.team && this.groupOf(a) === group && own(a));
  }

  /** 這一方有沒有任何人看到 id */
  teamSees(team: Team, id: number, active: readonly UnitState[]): boolean {
    return active.some((a) => a.team === team && this.seen.get(a.id)?.has(id) === true);
  }

  hashInto(h: StateHasher): void {
    const ids = [...this.seen.keys()].sort((a, b) => a - b);
    h.num(ids.length);
    for (const id of ids) {
      const s = [...this.seen.get(id)!].sort((a, b) => a - b);
      h.num(id).num(s.length);
      for (const e of s) h.num(e);
    }
  }
}
