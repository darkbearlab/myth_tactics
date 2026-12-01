export type RejectReason = 'noUnits' | 'outOfBounds';

/** sim 回報的事。只帶代碼和數值，文字由介面決定。 */
export type SimEvent =
  | { readonly type: 'moveStarted'; readonly unitId: number }
  | { readonly type: 'arrived'; readonly unitId: number }
  | { readonly type: 'commandRejected'; readonly reason: RejectReason };
