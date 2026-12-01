/** 快捷鍵集中在這裡（KeyboardEvent.code）。P1 只有鏡頭和時間控制；其他按鍵在 P2 加入。 */
export const KEYS = {
  panUp: 'ArrowUp',
  panDown: 'ArrowDown',
  panLeft: 'ArrowLeft',
  panRight: 'ArrowRight',
  rotateLeft: 'KeyQ',
  rotateRight: 'KeyE',
  pause: 'Space',
  slow: 'Tab',
  debug: 'Backquote',
} as const;

/** 滑鼠距離畫面邊緣多近時開始平移（像素） */
export const EDGE_PAN_PIXELS = 14;
