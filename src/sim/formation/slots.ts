import type { FormationId } from '../data/formations';
import { FORMATIONS } from '../data/formations';
import { SLOT_RULES } from '../data/movement';
import { PATHING } from '../data/pathing';
import type { UnitKind } from '../data/units';
import { RANK_ORDER, UNIT_DEFS } from '../data/units';
import type { Vec2 } from '../math';
import type { NavGrid } from '../nav/grid';
import { assignMinCost } from './assignment';

/** 相對於陣型中心的位置：right 往右、forward 往前 */
export interface SlotOffset {
  readonly right: number;
  readonly forward: number;
}

export interface PlannedSlot {
  readonly pos: Vec2;
  /** 陣型原本要放的位置 */
  readonly wanted: Vec2;
  readonly kind: UnitKind;
  /** 原本的位置不能站，所以改到附近 */
  readonly moved: boolean;
}

interface Ranked {
  readonly id: number;
  readonly pos: Vec2;
  readonly def: { readonly kind: UnitKind };
}

/** 由前排到後排，再依編號排序；結果不受選取順序影響 */
export function rankSort<T extends Ranked>(units: readonly T[]): T[] {
  return [...units].sort((a, b) => RANK_ORDER.indexOf(a.def.kind) - RANK_ORDER.indexOf(b.def.kind) || a.id - b.id);
}

/** 每排人數；width 是從最左邊到最右邊的距離（公尺） */
export function filesFor(formation: FormationId, count: number, width: number | null): number {
  const f = FORMATIONS[formation];
  const wanted = width !== null ? Math.floor(width / f.spacingX + 1e-9) + 1 : (f.fixedFiles ?? Math.ceil(Math.sqrt(count * f.aspect)));
  return Math.max(1, Math.min(wanted, f.maxFiles, count));
}

/**
 * 產生陣型站位。前排優先，同一排從中間往兩側排列；
 * 最後一排人數不足時置中。整個陣型的中心在原點。
 */
export function formationOffsets(formation: FormationId, count: number, width: number | null): SlotOffset[] {
  if (count === 1) return [{ right: 0, forward: 0 }];
  const f = FORMATIONS[formation];
  const files = filesFor(formation, count, width);
  const rows = Math.ceil(count / files);
  const out: SlotOffset[] = [];
  for (let row = 0; row < rows; row++) {
    const inRow = Math.min(files, count - row * files);
    const shift = f.stagger && row % 2 === 1 ? f.spacingX / 2 : 0;
    const line: SlotOffset[] = [];
    for (let i = 0; i < inRow; i++) {
      line.push({ right: (i - (inRow - 1) / 2) * f.spacingX + shift, forward: ((rows - 1) / 2 - row) * f.spacingY });
    }
    line.sort((a, b) => Math.abs(a.right - shift) - Math.abs(b.right - shift) || a.right - b.right);
    out.push(...line);
  }
  return out;
}

/** 陣型內的位置換成地圖座標；facing 是陣型面向的角度 */
export function toWorld(center: Vec2, facing: number, o: SlotOffset): Vec2 {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  return { x: center.x + cos * o.forward + sin * o.right, y: center.y + sin * o.forward - cos * o.right };
}

/**
 * 把陣型放到地圖上。
 * 先保留能用的位置，再替不能用的位置找最近的替代點，所以不會有人共用位置。
 * 站位和陣型中心之間不能隔著牆；附近真的沒有空間時，才會使用需要繞路的位置。
 * kinds 要先由前排到後排排好；真的放不下時，從最後面的人開始沒有站位。
 */
export function placeSlots(
  grid: NavGrid,
  kinds: readonly UnitKind[],
  offsets: readonly SlotOffset[],
  center: Vec2,
  facing: number,
  others: readonly Vec2[],
): PlannedSlot[] {
  const component = grid.componentAt(center.x, center.y);
  const taken: { readonly pos: Vec2; readonly radius: number }[] = [];
  const radiusOf = (i: number): number => {
    const kind = kinds[i];
    return kind ? UNIT_DEFS[kind].radius : 0;
  };
  const apart = (list: readonly Vec2[], p: Vec2, gap: number): boolean =>
    list.every((t) => (t.x - p.x) ** 2 + (t.y - p.y) ** 2 >= gap ** 2);
  const free = (p: Vec2, radius: number): boolean =>
    component >= 0 &&
    grid.componentAt(p.x, p.y) === component &&
    taken.every((t) => {
      const gap = Math.max(SLOT_RULES.minGap, t.radius + radius + SLOT_RULES.bodyGap);
      return (t.pos.x - p.x) ** 2 + (t.pos.y - p.y) ** 2 >= gap ** 2;
    }) &&
    apart(others, p, SLOT_RULES.otherGap);
  const sameSide = (p: Vec2, radius: number): boolean => free(p, radius) && grid.lineWalkable(center, p);

  const wanted = offsets.map((o) => toWorld(center, facing, o));
  const placed: (Vec2 | null)[] = wanted.map((p, i) => {
    if (!sameSide(p, radiusOf(i))) return null;
    taken.push({ pos: p, radius: radiusOf(i) });
    return p;
  });
  for (let i = 0; i < placed.length; i++) {
    if (placed[i]) continue;
    const radius = radiusOf(i);
    const near = (from: Vec2, ok: typeof free): Vec2 | null => nearestFree(grid, from, (q) => ok(q, radius));
    const p = near(wanted[i]!, sameSide) ?? near(center, sameSide) ?? near(wanted[i]!, free);
    if (!p) continue;
    placed[i] = p;
    taken.push({ pos: p, radius });
  }

  // 體型都相同時，空位不夠就從最後面的人開始沒有站位。
  // 體型不同時，每個位置是依那個人的體型檢查的，不能改給別人。
  const sameSize = kinds.every((_, i) => radiusOf(i) === radiusOf(0));
  const out: PlannedSlot[] = [];
  placed.forEach((p, i) => {
    const kind = kinds[sameSize ? out.length : i];
    if (p && kind) out.push({ pos: p, wanted: wanted[i]!, kind, moved: p !== wanted[i] });
  });
  return out;
}

function nearestFree(grid: NavGrid, from: Vec2, free: (p: Vec2) => boolean): Vec2 | null {
  const cell = PATHING.cell;
  const cx = Math.floor(from.x / cell);
  const cy = Math.floor(from.y / cell);
  const maxRing = Math.ceil(SLOT_RULES.searchRadius / cell);
  let best: Vec2 | null = null;
  let bestD = SLOT_RULES.searchRadius ** 2;
  for (let ring = 0; ring <= maxRing; ring++) {
    // 外圈的格子最近也有這麼遠；已經找到更近的就可以停止
    if (best && ((ring - 1) * cell) ** 2 > bestD) break;
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring || !grid.isOpenCell(cx + dx, cy + dy)) continue;
        const p = { x: (cx + dx + 0.5) * cell, y: (cy + dy + 0.5) * cell };
        const d = (p.x - from.x) ** 2 + (p.y - from.y) ** 2;
        if (d < bestD && free(p)) {
          best = p;
          bestD = d;
        }
      }
    }
  }
  return best;
}

/**
 * 每個兵種各自分配站位，讓移動距離平方的總和最小，也能減少路線交叉。
 * 回傳「單位編號 → 第幾個站位」；沒有站位的單位不會出現在結果裡。
 */
export function assignSlots(units: readonly Ranked[], slots: readonly { readonly pos: Vec2; readonly kind: UnitKind }[]): Map<number, number> {
  const out = new Map<number, number>();
  const sorted = rankSort(units);
  for (const kind of RANK_ORDER) {
    const index = slots.map((s, i) => (s.kind === kind ? i : -1)).filter((i) => i >= 0);
    const members = sorted.filter((u) => u.def.kind === kind).slice(0, index.length);
    const cost = members.map((u) => index.map((i) => (slots[i]!.pos.x - u.pos.x) ** 2 + (slots[i]!.pos.y - u.pos.y) ** 2));
    assignMinCost(cost).forEach((k, i) => out.set(members[i]!.id, index[k]!));
  }
  return out;
}
