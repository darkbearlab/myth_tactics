import { TEXT } from './text';

export type RowId = keyof typeof TEXT.rows;
const BUTTON_IDS = ['pause', 'slow', 'patrol', 'restart', 'camera', 'benchmark'] as const;
export type ButtonId = (typeof BUTTON_IDS)[number];

const TOAST_MS = 1800;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/** P1 的簡單介面：說明、按鈕、數據和測試結果 */
export class Hud {
  private readonly stats = el('dl', 'stats');
  private readonly values = new Map<RowId, HTMLElement>();
  private readonly buttons = new Map<ButtonId, HTMLButtonElement>();
  private readonly banner = el('div', 'banner');
  private readonly toast = el('div', 'toast');
  private readonly report = el('pre', 'report');
  private toastTimer = 0;

  constructor(root: HTMLElement, onButton: (id: ButtonId) => void) {
    const panel = el('section', 'panel');
    panel.append(el('h1', '', TEXT.title), el('p', 'subtitle', TEXT.subtitle));

    for (const id of Object.keys(TEXT.rows) as RowId[]) {
      const value = el('dd', '', TEXT.none);
      value.dataset.row = id;
      this.values.set(id, value);
      this.stats.append(el('dt', '', TEXT.rows[id]), value);
    }

    const bar = el('div', 'buttons');
    for (const id of BUTTON_IDS) {
      const b = el('button');
      b.type = 'button';
      b.dataset.id = id;
      b.addEventListener('click', () => {
        // 放開焦點，避免之後按空白鍵時又觸發同一個按鈕
        b.blur();
        onButton(id);
      });
      this.buttons.set(id, b);
      bar.append(b);
    }

    const help = el('dl', 'help');
    for (const [key, text] of TEXT.help) help.append(el('dt', '', key), el('dd', '', text));

    panel.append(bar, this.stats, help);
    this.report.hidden = true;
    this.banner.hidden = true;
    this.toast.hidden = true;
    root.append(panel, this.banner, this.toast, this.report);
  }

  setRow(id: RowId, text: string): void {
    this.values.get(id)!.textContent = text;
  }

  setButton(id: ButtonId, text: string, disabled = false): void {
    const b = this.buttons.get(id)!;
    b.textContent = text;
    b.disabled = disabled;
  }

  toggleStats(): void {
    this.stats.hidden = !this.stats.hidden;
  }

  /** 畫面上方持續顯示的訊息；null 代表隱藏 */
  setBanner(text: string | null): void {
    this.banner.hidden = text === null;
    this.banner.textContent = text ?? '';
  }

  showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.hidden = false;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast.hidden = true), TOAST_MS);
  }

  setReport(text: string | null): void {
    this.report.hidden = text === null;
    this.report.textContent = text ?? '';
  }
}

/** 啟動失敗時，在畫面上說明原因 */
export function showFatal(root: HTMLElement, message: string): void {
  root.replaceChildren(el('div', 'fatal', message));
}
