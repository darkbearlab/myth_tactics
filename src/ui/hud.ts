import type { FormationId } from '../sim/data/formations';
import { TEXT } from './text';

export type ScenarioName = 'practice' | 'stress';
export type RowId = keyof typeof TEXT.rows;
export type OverlayName = keyof typeof TEXT.overlays;

const BUTTON_IDS = ['pause', 'slow', 'restart', 'camera', 'benchmark'] as const;
export type ButtonId = (typeof BUTTON_IDS)[number];

export interface HudHandlers {
  onButton(id: ButtonId): void;
  onScenario(id: ScenarioName): void;
  onFormation(id: FormationId): void;
  onOverlay(id: OverlayName, on: boolean): void;
}

const TOAST_MS = 2200;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/** 放開焦點，避免之後按空白鍵時又觸發同一個按鈕 */
function button(id: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', '', text);
  b.type = 'button';
  b.dataset.id = id;
  b.addEventListener('click', () => {
    b.blur();
    onClick();
  });
  return b;
}

function definitions(className: string, rows: readonly (readonly string[])[]): HTMLDListElement {
  const list = el('dl', className);
  for (const [term = '', text = ''] of rows) list.append(el('dt', '', term), el('dd', '', text));
  return list;
}

/** P2 的簡單介面：場景、陣型、選取、畫面選項、數據和測試結果 */
export class Hud {
  private readonly stats = el('details', 'stats-block');
  private readonly values = new Map<RowId, HTMLElement>();
  private readonly buttons = new Map<ButtonId, HTMLButtonElement>();
  private readonly scenarios = new Map<ScenarioName, HTMLButtonElement>();
  private readonly formations = new Map<FormationId, HTMLButtonElement>();
  private readonly selection = el('div', 'selection');
  private readonly banner = el('div', 'banner');
  private readonly toast = el('div', 'toast');
  private readonly report = el('pre', 'report');
  private readonly box = el('div', 'select-box');
  private toastTimer = 0;

  constructor(root: HTMLElement, handlers: HudHandlers, overlayOn: (id: OverlayName) => boolean) {
    const panel = el('section', 'panel');
    panel.append(el('h1', '', TEXT.title), el('p', 'subtitle', TEXT.subtitle));

    const scenarioBar = el('div', 'buttons');
    for (const id of Object.keys(TEXT.scenarios) as ScenarioName[]) {
      const b = button(`scenario-${id}`, TEXT.scenarios[id], () => handlers.onScenario(id));
      this.scenarios.set(id, b);
      scenarioBar.append(b);
    }
    const formationBar = el('div', 'buttons three');
    for (const id of Object.keys(TEXT.formations) as FormationId[]) {
      const b = button(`formation-${id}`, TEXT.formations[id], () => handlers.onFormation(id));
      this.formations.set(id, b);
      formationBar.append(b);
    }
    const bar = el('div', 'buttons');
    bar.style.marginTop = '8px';
    for (const id of BUTTON_IDS) {
      const b = button(id, '', () => handlers.onButton(id));
      this.buttons.set(id, b);
      bar.append(b);
    }

    const overlays = el('div', 'overlays');
    for (const id of Object.keys(TEXT.overlays) as OverlayName[]) {
      const label = el('label');
      const input = el('input');
      input.type = 'checkbox';
      input.dataset.id = `overlay-${id}`;
      input.checked = overlayOn(id);
      input.addEventListener('change', () => {
        input.blur();
        handlers.onOverlay(id, input.checked);
      });
      label.append(input, TEXT.overlays[id]);
      overlays.append(label);
    }

    const rows = el('dl', 'stats');
    for (const id of Object.keys(TEXT.rows) as RowId[]) {
      const value = el('dd', '', TEXT.none);
      value.dataset.row = id;
      this.values.set(id, value);
      rows.append(el('dt', '', TEXT.rows[id]), value);
    }
    this.stats.open = true;
    this.stats.append(el('summary', '', TEXT.statsTitle), rows);

    const help = el('details');
    help.append(el('summary', '', TEXT.helpTitle), definitions('help', TEXT.help), definitions('help', TEXT.legend));
    help.open = true;

    panel.append(scenarioBar, formationBar, this.selection, bar, overlays, help, this.stats);
    for (const e of [this.report, this.banner, this.toast, this.box]) e.hidden = true;
    root.append(panel, this.banner, this.toast, this.report, this.box);
  }

  setRow(id: RowId, text: string): void {
    this.values.get(id)!.textContent = text;
  }

  setButton(id: ButtonId, text: string, disabled = false): void {
    const b = this.buttons.get(id)!;
    b.textContent = text;
    b.disabled = disabled;
  }

  setScenario(current: ScenarioName, disabled: boolean): void {
    for (const [id, b] of this.scenarios) {
      b.setAttribute('aria-pressed', String(id === current));
      b.disabled = disabled;
    }
  }

  setFormation(current: FormationId, disabled: boolean): void {
    for (const [id, b] of this.formations) {
      b.setAttribute('aria-pressed', String(id === current));
      b.disabled = disabled;
    }
  }

  setSelection(lines: readonly string[]): void {
    this.selection.replaceChildren(...lines.map((line) => el('div', '', line)));
  }

  toggleStats(): void {
    this.stats.hidden = !this.stats.hidden;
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

  setReport(text: string | null): void {
    this.report.hidden = text === null;
    this.report.textContent = text ?? '';
  }
}

/** 啟動失敗時，在畫面上說明原因 */
export function showFatal(root: HTMLElement, message: string): void {
  root.replaceChildren(el('div', 'fatal', message));
}
