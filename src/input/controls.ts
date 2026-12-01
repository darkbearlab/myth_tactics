import { EDGE_PAN_PIXELS, KEYS } from './keys';

export interface ControlHandlers {
  /** 在地面按右鍵；座標是畫面上的 -1～1 */
  onGroundClick(ndcX: number, ndcY: number): void;
  onZoom(steps: number): void;
  onPause(): void;
  onSlow(): void;
  onDebug(): void;
}

/** 這一刻的鏡頭輸入；每項是 -1～1 */
export interface CameraInput {
  readonly right: number;
  readonly forward: number;
  readonly rotate: number;
}

const HANDLED = new Set<string>(Object.values(KEYS));

/** 收集滑鼠和鍵盤輸入。只回報操作，不直接改變戰鬥或畫面。 */
export class Controls {
  /** 效能測試時關閉，避免操作影響結果 */
  enabled = true;
  private readonly held = new Set<string>();
  private pointer: { x: number; y: number } | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, handlers: ControlHandlers) {
    canvas.addEventListener('pointermove', (e) => {
      // 觸控沒有停在邊緣的游標，所以不處理
      if (e.pointerType === 'mouse') this.pointer = this.local(e);
    });
    canvas.addEventListener('pointerleave', () => (this.pointer = null));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.button !== 2) return;
      const p = this.toNdc(this.local(e));
      handlers.onGroundClick(p.x, p.y);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.enabled && e.deltaY !== 0) handlers.onZoom(Math.sign(e.deltaY));
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      // 保留瀏覽器本身的快捷鍵，例如 Ctrl+E、Alt+方向鍵
      if (!HANDLED.has(e.code) || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      this.held.add(e.code);
      if (e.repeat || !this.enabled) return;
      if (e.code === KEYS.pause) handlers.onPause();
      else if (e.code === KEYS.slow) handlers.onSlow();
      else if (e.code === KEYS.debug) handlers.onDebug();
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    // 切換視窗時收不到放開按鍵的事件，所以全部清掉，避免鏡頭一直移動
    window.addEventListener('blur', () => {
      this.held.clear();
      this.pointer = null;
    });
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private toNdc(p: { x: number; y: number }): { x: number; y: number } {
    return { x: (p.x / this.canvas.clientWidth) * 2 - 1, y: 1 - (p.y / this.canvas.clientHeight) * 2 };
  }

  /** 滑鼠在畫面上的位置（-1～1）；滑鼠不在畫面上時是 null */
  get hoverNdc(): { x: number; y: number } | null {
    return this.enabled && this.pointer ? this.toNdc(this.pointer) : null;
  }

  cameraInput(): CameraInput {
    if (!this.enabled) return { right: 0, forward: 0, rotate: 0 };
    const axis = (plus: string, minus: string): number => Number(this.held.has(plus)) - Number(this.held.has(minus));
    let right = axis(KEYS.panRight, KEYS.panLeft);
    let forward = axis(KEYS.panUp, KEYS.panDown);
    const p = this.pointer;
    if (p) {
      if (p.x < EDGE_PAN_PIXELS) right -= 1;
      else if (p.x > this.canvas.clientWidth - EDGE_PAN_PIXELS) right += 1;
      if (p.y < EDGE_PAN_PIXELS) forward += 1;
      else if (p.y > this.canvas.clientHeight - EDGE_PAN_PIXELS) forward -= 1;
    }
    const unit = (v: number): number => Math.max(-1, Math.min(1, v));
    return { right: unit(right), forward: unit(forward), rotate: axis(KEYS.rotateRight, KEYS.rotateLeft) };
  }
}
