/** 尋路的工作量上限（SPEC §6.4）。只能用次數和格數限制，不能看實際耗時。【暫定】 */
export const PATHING = {
  /** 尋路格大小（公尺） */
  cell: 0.5,
  /** 每拍最多完成幾個請求 */
  maxRequestsPerTick: 4,
  /** 每拍最多搜尋幾格；沒算完就留到下一拍 */
  maxNodesPerTick: 2500,
  /** 同一條路失敗後，隔多久才能再試（拍） */
  retryCooldownTicks: 60,
  /**
   * 經過站穩的隊友或不動的敵人時，每公尺增加的成本。
   * 他們不會讓路，所以要高到寧可繞遠路；只有完全沒有別條路時才會經過。
   */
  occupiedCostPerMeter: 80,
  /** 平滑路徑時，最多往前看幾個點，以限制工作量 */
  smoothLookahead: 24,
} as const;
