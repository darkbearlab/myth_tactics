/**
 * 最佳分配（匈牙利演算法）：cost[i][j] 是第 i 人使用第 j 個位置的成本。
 * 人數不能超過位置數。回傳每個人使用的位置，讓總成本最小。
 * 處理順序固定，所以成本相同時，結果也固定。
 */
export function assignMinCost(cost: readonly (readonly number[])[]): number[] {
  const n = cost.length;
  if (n === 0) return [];
  const m = cost[0]!.length;
  if (m < n) throw new RangeError('not enough slots');
  // 使用從 1 開始的索引；0 是暫時的起點
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const owner = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    owner[0] = i;
    let j0 = 0;
    const minV = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const row = owner[j0]!;
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[row - 1]![j - 1]! - u[row]! - v[j]!;
        if (cur < minV[j]!) {
          minV[j] = cur;
          way[j] = j0;
        }
        if (minV[j]! < delta) {
          delta = minV[j]!;
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[owner[j]!]! += delta;
          v[j]! -= delta;
        } else minV[j]! -= delta;
      }
      j0 = j1;
    } while (owner[j0] !== 0);
    do {
      const j1 = way[j0]!;
      owner[j0] = owner[j1]!;
      j0 = j1;
    } while (j0 !== 0);
  }
  const out = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) if (owner[j]! > 0) out[owner[j]! - 1] = j - 1;
  return out;
}
