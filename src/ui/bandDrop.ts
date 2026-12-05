/**
 * 單位卡列的拖曳規則（SPEC §17.2），不碰畫面，方便測試：
 * 卡片由左到右排成一列，每名隊長右邊直到下一名隊長之前，都是他帶的人。
 */

/** 卡片列上的一組；cards 是由左到右的單位編號，隊長在最前面 */
export interface StripBand {
  readonly id: number;
  readonly cards: readonly number[];
}

export type StripDrop =
  /** 隊員換到另一組 */
  | { readonly type: 'assign'; readonly bandId: number }
  /** 整組移到 before 這一組前面；before 是 null 代表移到最後 */
  | { readonly type: 'reorder'; readonly before: number | null };

export interface DropResult {
  /** 放開後要做的事；放回原處時是 null */
  readonly drop: StripDrop | null;
  /** 插入標記畫在第幾張卡片前面（等於卡片總數時畫在最後） */
  readonly slot: number;
}

/**
 * slot 是滑鼠所在的插入位置：0 是最前面，等於卡片總數時是最後面。
 * 拖隊長時整組一起移動，所以只能放在兩組之間；拖隊員時，他會加入放下位置左邊最近的隊長。
 */
export function dropAt(bands: readonly StripBand[], dragged: { readonly id: number; readonly captain: boolean }, slot: number): DropResult {
  const total = bands.reduce((n, b) => n + b.cards.length, 0);
  const at = Math.max(0, Math.min(total, slot));
  const own = bands.findIndex((b) => b.cards.includes(dragged.id));
  if (dragged.captain) {
    // 各組的起點，加上最後面
    const starts: number[] = [];
    let n = 0;
    for (const b of bands) {
      starts.push(n);
      n += b.cards.length;
    }
    starts.push(total);
    let best = 0;
    for (let i = 1; i < starts.length; i++) if (Math.abs(starts[i]! - at) < Math.abs(starts[best]! - at)) best = i;
    // 放在自己前面或自己後面，都等於沒有移動
    const moved = own < 0 || (best !== own && best !== own + 1);
    return { drop: moved ? { type: 'reorder', before: bands[best]?.id ?? null } : null, slot: starts[best]! };
  }
  // 最前面沒有隊長，算成第一組
  let n = 0;
  let target = bands[0];
  for (const b of bands) {
    if (n < at || (n === 0 && at === 0)) target = b;
    n += b.cards.length;
  }
  const fixed = Math.max(at, 1);
  if (!target || bands[own]?.id === target.id) return { drop: null, slot: fixed };
  return { drop: { type: 'assign', bandId: target.id }, slot: fixed };
}

/** 把 id 這一組移到 before 前面；before 是 null 代表移到最後 */
export function moveBand(order: readonly number[], id: number, before: number | null): number[] {
  const rest = order.filter((b) => b !== id);
  const at = before === null ? rest.length : rest.indexOf(before);
  rest.splice(at < 0 ? rest.length : at, 0, id);
  return rest;
}
