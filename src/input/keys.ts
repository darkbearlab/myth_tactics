/** 快捷鍵集中在這裡（KeyboardEvent.code） */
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
  attackMove: 'KeyA',
  stop: 'KeyS',
  hold: 'KeyH',
  firePolicy: 'KeyF',
  fireMode: 'KeyG',
  line: 'KeyZ',
  loose: 'KeyX',
  column: 'KeyC',
  cancel: 'Escape',
} as const;

export type KeyAction = keyof typeof KEYS;

/** 編隊按鍵：1～9；按住 Shift 是儲存 */
export function groupSlotOf(code: string): number | null {
  const m = /^Digit([1-9])$/.exec(code);
  return m ? Number(m[1]) : null;
}

/** 滑鼠距離畫面邊緣多近時開始平移（像素） */
export const EDGE_PAN_PIXELS = 14;

/** 左鍵移動超過這個距離才算框選（像素） */
export const BOX_PIXELS = 6;
