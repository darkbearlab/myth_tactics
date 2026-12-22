import type { FormationId, RankOptions, RankRole } from '../data/formations';
import { FORMATIONS, RANK_ROLE } from '../data/formations';
import type { UnitKind } from '../data/units';
import type { Vec2 } from '../math';
import type { SlotOffset } from './slots';
import { filesFor, formationOffsets, rankSort } from './slots';

interface Ranked {
  readonly id: number;
  readonly pos: Vec2;
  readonly def: { readonly kind: UnitKind };
}

/** 排好的順序和站位；units[i] 站 offsets[i] */
export interface Arrangement<T> {
  readonly units: T[];
  readonly offsets: SlotOffset[];
  /** 照前後排偏好排的；之後重新整隊時，每個站位要給同兵種的人 */
  readonly ranked: boolean;
}

interface Placed<T> {
  readonly unit: T;
  readonly right: number;
}

const EPS = 1e-6;

/** 從中間往兩側；距離相同時左邊先 */
const centerOut = (rights: number[]): number[] => rights.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);

/** 置中排列的 n 個直行 */
const centered = (n: number, sx: number): number[] => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * sx);

/** 後面各排用的直行：和第一排對齊，比第一排寬時往兩側延伸 */
function columns(firstCount: number, wanted: number, sx: number): number[] {
  const all: number[] = [];
  for (let i = -wanted; i < firstCount + wanted; i++) all.push((i - (firstCount - 1) / 2) * sx);
  return centerOut(all).slice(0, Math.max(wanted, 1));
}

/**
 * 排陣型（SPEC §6.1）。沒有偏好、縱隊或只有一個人時，照兵種順序從前排中間往兩側排。
 * 有偏好時：
 * - 前排近戰站第一排；長武器（只有橫隊）站在前排近戰正後方，一人對一人。
 * - 正後方放不下的長武器排到第一排兩側，不往第三排放；拉得比第一排人數寬時，空位也由長武器補上。
 * - 射手照設定排在所有近戰後面、第一排兩端或第一排中間；草藥婦和湖的化身排在最後一排中間。
 * - 沒有其他近戰時，長武器就站第一排。
 */
export function arrangeFormation<T extends Ranked>(
  units: readonly T[],
  formation: FormationId,
  width: number | null,
  ranks?: RankOptions,
): Arrangement<T> {
  const sorted = rankSort(units);
  const plain: Arrangement<T> = { units: sorted, offsets: formationOffsets(formation, sorted.length, width), ranked: false };
  if (!ranks || formation === 'column' || sorted.length < 2) return plain;
  const behindOk = ranks.reachBehind && formation === 'line';
  const role = (u: T): RankRole => {
    const r = RANK_ROLE[u.def.kind];
    return r === 'reach' && !behindOk ? 'front' : r;
  };
  let front = sorted.filter((u) => role(u) === 'front');
  let reach = sorted.filter((u) => role(u) === 'reach');
  const shooters = sorted.filter((u) => role(u) === 'shooter');
  const support = sorted.filter((u) => role(u) === 'support');
  if (front.length === 0) {
    front = reach;
    reach = [];
  }
  if (front.length === 0 || (reach.length === 0 && shooters.length === 0 && support.length === 0)) return plain;

  const f = FORMATIONS[formation];
  const sx = f.spacingX;
  const side = ranks.shooters === 'back' ? [] : shooters;
  const backShooters = ranks.shooters === 'back' ? shooters : [];
  let behind = Math.min(reach.length, front.length);
  const firstCount = front.length + (reach.length - behind) + side.length;
  const files = width !== null ? filesFor(formation, sorted.length, width) : Math.min(firstCount, f.maxFiles);
  // 拉得比第一排人數寬：空位由長武器補上，不留缺口
  if (files > firstCount) behind = Math.max(0, behind - (files - firstCount));
  const reachBack = reach.slice(0, behind);
  const reachFront = reach.slice(behind);
  const priority = ranks.shooters === 'center' ? [...side, ...front, ...reachFront] : [...front, ...reachFront, ...side];
  const first = priority.slice(0, files);
  const firstRights = centerOut(centered(first.length, sx));
  const rows: Placed<T>[][] = [first.map((unit, i) => ({ unit, right: firstRights[i]! }))];

  const rest = [...priority.slice(files), ...backShooters];
  const backFiles = width !== null ? files : Math.min(f.maxFiles, Math.max(first.length, Math.ceil(Math.sqrt(rest.length * f.aspect))));
  const lattice = columns(first.length, backFiles, sx);

  // 第二排：長武器站在前排近戰正後方
  const frontSet = new Set<T>(front);
  const frontRights = rows[0]!.filter((p) => frontSet.has(p.unit)).map((p) => p.right);
  const second: Placed<T>[] = [];
  const melee: T[] = [];
  reachBack.forEach((unit, k) => {
    const right = frontRights[k];
    if (right === undefined) melee.push(unit);
    else second.push({ unit, right });
  });
  melee.push(...priority.slice(files));
  /** 依序填滿各排；start 是已經有人的那一排 */
  const fill = (queue: T[], start: Placed<T>[]): void => {
    let row = start;
    while (queue.length > 0 || row.length > 0) {
      for (const right of lattice) {
        if (queue.length === 0) break;
        if (row.some((p) => Math.abs(p.right - right) < EPS)) continue;
        row.push({ unit: queue.shift()!, right });
      }
      if (row.length > 0) rows.push(row);
      row = [];
    }
  };
  fill(melee, second);
  // 排在後面的射手從新的一排開始，不和長武器站同一排
  fill([...backShooters], []);
  if (support.length > 0) {
    const spots = columns(first.length, Math.max(backFiles, support.length), sx);
    rows.push(support.map((unit, i) => ({ unit, right: spots[i]! })));
  }

  const out: Arrangement<T> = { units: [], offsets: [], ranked: true };
  rows.forEach((r, i) => {
    const shift = f.stagger && i % 2 === 1 ? sx / 2 : 0;
    const forward = ((rows.length - 1) / 2 - i) * f.spacingY;
    for (const p of r) {
      out.units.push(p.unit);
      out.offsets.push({ right: p.right + shift, forward });
    }
  });
  return out;
}
