import type { FormationId } from '../sim/data/formations';
import type { FireMode, FirePolicy } from '../sim/unit';
import { button, definitions, el } from './dom';
import { TEXT } from './text';

export type RowId = keyof typeof TEXT.rows;
export type OverlayName = keyof typeof TEXT.overlays;
export type TimeButton = 'pause' | 'slow' | 'camera' | 'leave' | 'benchmark';
export type OrderButton = 'attackMove' | 'stop' | 'hold' | 'firePolicy' | 'fireMode';

export interface HudHandlers {
  onTime(id: TimeButton): void;
  onOrder(id: OrderButton): void;
  onFormation(id: FormationId): void;
  onOverlay(id: OverlayName, on: boolean): void;
}

/** 弓手目前的射擊設定；設定不一致時是 mixed，沒有選取弓手時是 null */
export interface FireState {
  readonly policy: FirePolicy | 'mixed';
  readonly mode: FireMode | 'mixed';
}

const TOAST_MS = 2600;
const LOG_LINES = 6;
const LOG_MS = 9000;

/** 戰鬥介面：戰況、選取、指令、畫面選項和數據 */
export class Hud {
  private readonly panel = el('section', 'panel');
  private readonly top = el('header', 'top');
  private readonly status = el('div', 'status');
  private readonly selection = el('div', 'selection');
  private readonly stats = el('details', 'stats-block');
  private readonly values = new Map<RowId, HTMLElement>();
  private readonly timeButtons = new Map<TimeButton, HTMLButtonElement>();
  private readonly orderButtons = new Map<OrderButton, HTMLButtonElement>();
  private readonly formations = new Map<FormationId, HTMLButtonElement>();
  private readonly banner = el('div', 'banner');
  private readonly toast = el('div', 'toast');
  private readonly log = el('div', 'log');
  private readonly report = el('section', 'report');
  private readonly reportText = el('pre');
  private readonly box = el('div', 'select-box');
  private toastTimer = 0;

  constructor(root: HTMLElement, handlers: HudHandlers, overlayOn: (id: OverlayName) => boolean) {
    const timeBar = el('div', 'time-bar');
    for (const id of ['pause', 'slow', 'camera', 'leave'] as const) timeBar.append(this.timeButton(id, handlers));
    this.top.append(this.status, timeBar);

    const formationBar = el('div', 'buttons three');
    for (const id of Object.keys(TEXT.formations) as FormationId[]) {
      const b = button(`formation-${id}`, TEXT.formations[id], () => handlers.onFormation(id));
      this.formations.set(id, b);
      formationBar.append(b);
    }
    const orderBar = el('div', 'buttons three');
    for (const id of ['attackMove', 'stop', 'hold'] as const) orderBar.append(this.orderButton(id, TEXT.buttons[id], handlers));
    const fireBar = el('div', 'buttons');
    for (const id of ['firePolicy', 'fireMode'] as const) fireBar.append(this.orderButton(id, '', handlers));

    this.panel.append(
      this.selection,
      orderBar,
      formationBar,
      fireBar,
      this.helpSection(),
      this.overlaySection(handlers, overlayOn),
      this.statsSection(handlers),
    );
    this.report.append(this.reportText, button('report-close', TEXT.benchmark.close, () => this.setReport(null)));
    for (const e of [this.report, this.banner, this.toast, this.box]) e.hidden = true;
    this.log.setAttribute('aria-live', 'polite');
    root.append(this.top, this.panel, this.log, this.banner, this.toast, this.report, this.box);
  }

  private timeButton(id: TimeButton, handlers: HudHandlers): HTMLButtonElement {
    const b = button(id, TEXT.buttons[id], () => handlers.onTime(id));
    this.timeButtons.set(id, b);
    return b;
  }

  private orderButton(id: OrderButton, text: string, handlers: HudHandlers): HTMLButtonElement {
    const b = button(`order-${id}`, text, () => handlers.onOrder(id));
    this.orderButtons.set(id, b);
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
    for (const e of [this.panel, this.top, this.log]) e.hidden = !on;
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

  setFormation(current: FormationId): void {
    for (const [id, b] of this.formations) b.setAttribute('aria-pressed', String(id === current));
  }

  setAttackMove(armed: boolean): void {
    this.orderButtons.get('attackMove')!.setAttribute('aria-pressed', String(armed));
  }

  setFire(state: FireState | null): void {
    const policy = this.orderButtons.get('firePolicy')!;
    const mode = this.orderButtons.get('fireMode')!;
    policy.disabled = state === null;
    mode.disabled = state === null;
    policy.setAttribute('aria-pressed', String(state?.policy === 'cease'));
    policy.textContent = !state ? TEXT.firePolicy.free : state.policy === 'mixed' ? `${TEXT.mixed} (F)` : TEXT.firePolicy[state.policy];
    mode.textContent = !state ? TEXT.fireMode.auto : state.mode === 'mixed' ? `${TEXT.mixed} (G)` : TEXT.fireMode[state.mode];
  }

  setSelection(lines: readonly string[]): void {
    this.selection.replaceChildren(...lines.map((line) => el('div', '', line)));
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
