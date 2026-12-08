import { DoubleClick } from './doubleClick';
import type { KeyAction } from './keys';
import { BOX_PIXELS, EDGE_PAN_PIXELS, groupSlotOf, KEYS } from './keys';

/** 畫面上的位置，從左上角計算（像素） */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface ScreenBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface ControlHandlers {
  /** double：這一下和上一下算雙擊；rush：按住 Alt，攻擊移動時全速（SPEC §6.3） */
  onClick(p: ScreenPoint, shift: boolean, double: boolean, rush: boolean): void;
  onBox(box: ScreenBox, shift: boolean): void;
  /** 右鍵按下、放開和取消；拖曳時的位置用 pointer 取得 */
  onOrderStart(p: ScreenPoint): void;
  /** rush：放開右鍵時按住 Alt，全速前往（SPEC §6.3） */
  onOrderEnd(p: ScreenPoint, rush: boolean): void;
  onOrderCancel(): void;
  onZoom(steps: number): void;
  onAction(action: KeyAction): void;
  onGroup(slot: number, shift: boolean): void;
}

/** 這一刻的鏡頭輸入；每項是 -1～1 */
export interface CameraInput {
  readonly right: number;
  readonly forward: number;
  readonly rotate: number;
}

const ACTIONS = new Map<string, KeyAction>(
  (Object.keys(KEYS) as KeyAction[]).flatMap((a) => {
    const code = KEYS[a];
    return code === null ? [] : [[code, a] as const];
  }),
);
const LEFT = 0;
const RIGHT = 2;

export function boxBetween(a: ScreenPoint, b: ScreenPoint): ScreenBox {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/** 收集滑鼠和鍵盤輸入。只回報操作，不直接改變戰鬥或畫面。 */
export class Controls {
  private active = true;
  private readonly held = new Set<string>();
  /** 滑鼠在畫面上的位置；不在畫面上時是 null */
  pointer: ScreenPoint | null = null;
  /** 滑鼠在視窗裡的位置，在面板上也會更新；只用來判斷是否移到畫面邊緣 */
  private edge: ScreenPoint | null = null;
  private selectFrom: ScreenPoint | null = null;
  private readonly clicks = new DoubleClick();
  private ordering = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: ControlHandlers,
  ) {
    canvas.addEventListener('pointermove', (e) => {
      // 觸控沒有停在邊緣的游標，所以不處理
      if (e.pointerType === 'mouse') this.pointer = this.local(e);
    });
    // 拖曳到面板上時仍要繼續更新，否則框選範圍會消失
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.edge = this.local(e);
      if (this.dragging) this.pointer = this.edge;
    });
    document.documentElement.addEventListener('pointerleave', () => (this.edge = null));
    canvas.addEventListener('pointerleave', () => {
      if (!this.dragging) this.pointer = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // 同時按左右鍵時，瀏覽器不會再送出 pointerdown，所以改用滑鼠事件
    canvas.addEventListener('mousedown', (e) => this.onDown(e));
    // 在面板上放開滑鼠也要收到，所以監聽整個視窗
    window.addEventListener('mouseup', (e) => this.onUp(e));
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.active && e.deltaY !== 0) handlers.onZoom(Math.sign(e.deltaY));
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      // Alt 用來全速下令；放開時不要讓瀏覽器把焦點移到選單
      if (e.key === 'Alt' && this.active) e.preventDefault();
    });
    // 切換視窗時收不到放開按鍵的事件，所以全部清掉，避免鏡頭一直移動
    window.addEventListener('blur', () => {
      this.held.clear();
      this.pointer = null;
      this.edge = null;
      this.clicks.clear();
      this.cancelDrag();
    });
  }

  /** 效能測試時關閉，避免操作影響結果 */
  set enabled(v: boolean) {
    this.active = v;
    if (!v) this.cancelDrag();
  }

  get enabled(): boolean {
    return this.active;
  }

  private get dragging(): boolean {
    return this.selectFrom !== null || this.ordering;
  }

  /** 目前的框選範圍；還不算框選時是 null */
  get selectionBox(): ScreenBox | null {
    const a = this.selectFrom;
    const b = this.pointer;
    if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < BOX_PIXELS) return null;
    return boxBetween(a, b);
  }

  private onDown(e: MouseEvent): void {
    if (!this.active) return;
    const p = this.local(e);
    this.pointer = p;
    if (e.button === LEFT) {
      // 拖曳下令時按左鍵就取消，不會同時改變選取
      if (this.ordering) this.cancelDrag();
      else this.selectFrom = p;
    } else if (e.button === RIGHT) {
      this.selectFrom = null;
      this.clicks.clear();
      this.ordering = true;
      this.handlers.onOrderStart(p);
    }
  }

  private onUp(e: MouseEvent): void {
    const p = this.local(e);
    if (e.button === LEFT && this.selectFrom) {
      const from = this.selectFrom;
      this.selectFrom = null;
      if (Math.hypot(from.x - p.x, from.y - p.y) >= BOX_PIXELS) {
        this.clicks.clear();
        this.handlers.onBox(boxBetween(from, p), e.shiftKey);
      } else this.handlers.onClick(from, e.shiftKey, this.clicks.hit(from, e.timeStamp), e.altKey);
    } else if (e.button === RIGHT && this.ordering) {
      this.ordering = false;
      this.handlers.onOrderEnd(p, e.altKey);
    }
    // 在面板上放開時，游標已經不在戰場上
    if (e.target !== this.canvas && !this.dragging) this.pointer = null;
  }

  private cancelDrag(): void {
    this.selectFrom = null;
    if (!this.ordering) return;
    this.ordering = false;
    this.handlers.onOrderCancel();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Alt' && this.active) e.preventDefault();
    // 保留瀏覽器本身的快捷鍵，例如 Ctrl+S、Alt+方向鍵
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const slot = groupSlotOf(e.code);
    const action = ACTIONS.get(e.code);
    if (slot === null && !action) return;
    e.preventDefault();
    this.held.add(e.code);
    if (e.repeat || !this.active) return;
    if (slot !== null) this.handlers.onGroup(slot, e.shiftKey);
    else if (action === 'cancel' && (this.selectFrom || this.ordering)) this.cancelDrag();
    else if (action) this.handlers.onAction(action);
  }

  private local(e: MouseEvent): ScreenPoint {
    const r = this.canvas.getBoundingClientRect();
    // 舞台被等比例縮放時（SPEC §10），換算回畫布本身的像素
    const kx = r.width > 0 ? this.canvas.clientWidth / r.width : 1;
    const ky = r.height > 0 ? this.canvas.clientHeight / r.height : 1;
    return { x: (e.clientX - r.left) * kx, y: (e.clientY - r.top) * ky };
  }

  cameraInput(): CameraInput {
    if (!this.active) return { right: 0, forward: 0, rotate: 0 };
    const axis = (plus: string, minus: string): number => Number(this.held.has(plus)) - Number(this.held.has(minus));
    let right = axis(KEYS.panRight, KEYS.panLeft) + axis(KEYS.panRightAlt, KEYS.panLeftAlt);
    let forward = axis(KEYS.panUp, KEYS.panDown) + axis(KEYS.panUpAlt, KEYS.panDownAlt);
    const p = this.edge;
    // 框選或拖曳下令時不移動鏡頭，以免範圍跟著跑
    if (p && !this.dragging) {
      if (p.x < EDGE_PAN_PIXELS) right -= 1;
      else if (p.x > this.canvas.clientWidth - EDGE_PAN_PIXELS) right += 1;
      if (p.y < EDGE_PAN_PIXELS) forward += 1;
      else if (p.y > this.canvas.clientHeight - EDGE_PAN_PIXELS) forward -= 1;
    }
    const unit = (v: number): number => Math.max(-1, Math.min(1, v));
    return { right: unit(right), forward: unit(forward), rotate: axis(KEYS.rotateRight, KEYS.rotateLeft) };
  }
}
