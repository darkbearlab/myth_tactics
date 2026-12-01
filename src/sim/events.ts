/** 指令無法執行的原因 */
export type RejectReason = 'noUnits' | 'invalid' | 'outOfBounds' | 'tooSteep' | 'blockedGround' | 'unreachable';

/** 單位停下來的原因：沒有空的站位、走不到、被擋住 */
export type HaltReason = 'noSlot' | 'unreachable' | 'blocked';

/** sim 回報的事。只帶代碼和數值，文字由介面決定。 */
export type SimEvent =
  | { readonly type: 'moveStarted'; readonly unitIds: readonly number[] }
  | { readonly type: 'moveFinished'; readonly unitIds: readonly number[] }
  | { readonly type: 'unitHalted'; readonly unitId: number; readonly reason: HaltReason }
  | { readonly type: 'commandRejected'; readonly reason: RejectReason };
