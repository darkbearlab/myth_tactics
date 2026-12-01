import type { CommandDock } from './commandDock';
import { button, definitions, el } from './dom';
import type { Minimap } from './minimap';
import { TEXT } from './text';

export type RowId = keyof typeof TEXT.rows;
export type OverlayName = keyof typeof TEXT.overlays;
export type TimeButton = 'pause' | 'slow' | 'camera' | 'leave' | 'benchmark';

export interface HudHandlers {
  onTime(id: TimeButton): void;
  onOverlay(id: OverlayName, on: boolean): void;
}

const TOAST_MS = 2600;
const LOG_LINES = 6;
const LOG_MS = 9000;

/** 戰鬥介面：戰況、說明、畫面選項和數據；部隊和指令在下方面板（dock） */
export class Hud {
  private readonly panel = el('section', 'panel');
  private readonly top = el('header', 'top');
  private readonly status = el('div', 'status');
  private readonly stats = el('details', 'stats-block');
  private readonly values = new Map<RowId, HTMLElement>();
  private readonly timeButtons = new Map<TimeButton, HTMLButtonElement>();
  private readonly banner = el('div', 'banner');
  private readonly toast = el('div', 'toast');
  private readonly log = el('div', 'log');
  private readonly report = el('section', 'report');
  private readonly reportText = el('pre');
  private readonly box = el('div', 'select-box');
  private toastTimer = 0;

  constructor(root: HTMLElement, readonly dock: CommandDock, private readonly minimap: Minimap, handlers: HudHandlers, overlayOn: (id: OverlayName) => boolean) {
    const timeBar = el('div', 'time-bar');
    for (const id of ['pause', 'slow', 'camera', 'leave'] as const) timeBar.append(this.timeButton(id, handlers));
    this.top.append(this.status, timeBar);

    this.panel.append(
      this.helpSection(),
      this.overlaySection(handlers, overlayOn),
      this.statsSection(handlers),
    );
    this.report.append(this.reportText, button('report-close', TEXT.benchmark.close, () => this.setReport(null)));
    for (const e of [this.report, this.banner, this.toast, this.box]) e.hidden = true;
    this.log.setAttribute('aria-live', 'polite');
    root.append(this.top, this.panel, minimap.root, dock.root, this.log, this.banner, this.toast, this.report, this.box);
  }

  private timeButton(id: TimeButton, handlers: HudHandlers): HTMLButtonElement {
    const b = button(id, TEXT.buttons[id], () => handlers.onTime(id));
    this.timeButtons.set(id, b);
    return b;
  }

  private helpSection(): HTMLElement {
    const help = el('details', '', el('summary', '', TEXT.helpTitle));
    help.append(definitions('help', TEXT.help), definitions('help', TEXT.legend));
    return help;
  }

  private overlaySection(handlers: HudHandlers, overlayOn: (id: OverlayName) => boolean): HTMLElement {
    const list = el('div', 'overlays');
    for (const id of Object.keys(TEXT.overlays) as OverlayName[]) {
      const input = el('input');
      input.type = 'checkbox';
      input.dataset.id = `overlay-${id}`;
      input.checked = overlayOn(id);
      input.addEventListener('change', () => {
        input.blur();
        handlers.onOverlay(id, input.checked);
      });
      list.append(el('label', '', input, TEXT.overlays[id]));
    }
    return el('details', '', el('summary', '', TEXT.overlaysTitle), list);
  }

  private statsSection(handlers: HudHandlers): HTMLElement {
    const rows = el('dl', 'stats');
    for (const id of Object.keys(TEXT.rows) as RowId[]) {
      const value = el('dd', '', TEXT.none);
      value.dataset.row = id;
      this.values.set(id, value);
      rows.append(el('dt', '', TEXT.rows[id]), value);
    }
    this.stats.append(el('summary', '', TEXT.statsTitle), rows, this.timeButton('benchmark', handlers));
    return this.stats;
  }

  /** 選單開啟時隱藏戰鬥介面 */
  setVisible(on: boolean): void {
    for (const e of [this.panel, this.top, this.dock.root, this.minimap.root, this.log]) e.hidden = !on;
    if (!on) this.toast.hidden = true;
  }

  setStatus(lines: readonly string[]): void {
    this.status.replaceChildren(...lines.map((line) => el('div', '', line)));
  }

  setRow(id: RowId, text: string): void {
    this.values.get(id)!.textContent = text;
  }

  setTimeButton(id: TimeButton, text: string, disabled = false): void {
    const b = this.timeButtons.get(id)!;
    b.textContent = text;
    b.disabled = disabled;
  }

  toggleStats(): void {
    this.stats.open = !this.stats.open;
  }

  /** 框選範圍（像素）；null 代表隱藏 */
  setBox(box: { x0: number; y0: number; x1: number; y1: number } | null): void {
    this.box.hidden = box === null;
    if (!box) return;
    this.box.style.left = `${box.x0}px`;
    this.box.style.top = `${box.y0}px`;
    this.box.style.width = `${box.x1 - box.x0}px`;
    this.box.style.height = `${box.y1 - box.y0}px`;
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

  /** 戰鬥紀錄；只保留最近幾行，過一段時間會自動消失 */
  addLog(text: string, important = false): void {
    const line = el('div', important ? 'important' : '', text);
    this.log.append(line);
    while (this.log.childElementCount > LOG_LINES) this.log.firstElementChild?.remove();
    window.setTimeout(() => line.remove(), LOG_MS);
  }

  clearLog(): void {
    this.log.replaceChildren();
  }

  setReport(text: string | null): void {
    this.report.hidden = text === null;
    this.reportText.textContent = text ?? '';
  }
}

/** 啟動失敗時，在畫面上說明原因 */
export function showFatal(root: HTMLElement, message: string): void {
  root.replaceChildren(el('div', 'fatal', message));
}
