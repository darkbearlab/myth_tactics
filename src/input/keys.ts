/**
 * 快捷鍵集中在這裡（KeyboardEvent.code）。
 * 鏡頭用 WASD 移動、Q／E 旋轉（設計師在 2026-12-02 要求）；方向鍵也可以移動鏡頭。
 * 攻擊移動和停止原本用 A、S，和鏡頭衝突，所以取消快捷鍵，只能用下方面板的按鈕；null 代表沒有快捷鍵。
 */
export const KEYS = {
  panUp: 'KeyW',
  panDown: 'KeyS',
  panLeft: 'KeyA',
  panRight: 'KeyD',
  panUpAlt: 'ArrowUp',
  panDownAlt: 'ArrowDown',
  panLeftAlt: 'ArrowLeft',
  panRightAlt: 'ArrowRight',
  rotateLeft: 'KeyQ',
  rotateRight: 'KeyE',
  pause: 'Space',
  slow: 'Tab',
  debug: 'Backquote',
  attackMove: null,
  stop: null,
  /** 姿態：每按一次換下一種（預設 → 堅守 → 主動，設計師在 2026-12-07 要求） */
  stance: 'KeyH',
  /** 游擊沒有快捷鍵，只能按面板的按鈕 */
  skirmish: null,
  /** 排陣型的偏好沒有快捷鍵，只能按面板的按鈕 */
  reachBehind: null,
  shooterPlace: null,
  /** 設計師在 2026-12-05 要求 F 給隊長技能，停火改到 V */
  firePolicy: 'KeyV',
  skill: 'KeyF',
  fireMode: 'KeyG',
  line: 'KeyZ',
  loose: 'KeyX',
  column: 'KeyC',
  cancel: 'Escape',
} as const;

export type KeyAction = keyof typeof KEYS;

/** 按鍵在畫面上的名稱，例如 KeyA 顯示成 A */
export const keyLabel = (action: KeyAction): string => (KEYS[action] ?? '').replace(/^Key/, '');

/** 數字鍵：前幾個選取兵種，其餘是自訂編隊（見 groups.ts） */
/** 數字鍵 1～9 是 1～9；0 是 10，分組試驗用來選取第 3 組 */
export function groupSlotOf(code: string): number | null {
  const m = /^Digit([0-9])$/.exec(code);
  if (!m) return null;
  return m[1] === '0' ? 10 : Number(m[1]);
}

/** 滑鼠距離畫面邊緣多近時開始平移（像素） */
export const EDGE_PAN_PIXELS = 14;

/** 左鍵移動超過這個距離才算框選（像素） */
export const BOX_PIXELS = 6;

/** 右鍵拖曳超過這個距離（像素）才算指定正面；鏡頭拉遠時，手稍微晃動也不會改變陣型 */
export const ORDER_DRAG_PIXELS = 14;

/** 兩次點擊的時間（毫秒）和距離（像素）都在範圍內，才算雙擊 */
export const DOUBLE_CLICK_MS = 350;
export const DOUBLE_CLICK_PIXELS = 8;
