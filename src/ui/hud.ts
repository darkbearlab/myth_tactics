import type { CommandDock } from './commandDock';
import { button, definitions, el } from './dom';
import type { GroundLevel } from './groundInfo';
import { GROUND_LEVELS } from './groundInfo';
import type { Minimap } from './minimap';
import { TEXT } from './text';
import type { PaintChoice, Quality } from '../view/viewConfig';
import { QUALITIES } from '../view/viewConfig';

export type RowId = keyof typeof TEXT.rows;
export type OverlayName = keyof typeof TEXT.overlays;
export type TimeButton = 'pause' | 'slow' | 'camera' | 'leave' | 'benchmark';

export interface HudHandlers {
  onTime(id: TimeButton): void;
  onOverlay(id: OverlayName, on: boolean): void;
  /** 切換畫質 */
  onQuality(quality: Quality): void;
  /** 小兵也顯示動作條 */
  onSoldierBars(on: boolean): void;
  /** 人物色塊（樣品，SPEC §10.3） */
  onUnitBlocks(on: boolean): void;
  /** 模型人物（樣品，SPEC §10.4） */
  onMeshFigures(on: boolean): void;
  /** 厚塗濾鏡 */
  onPaint(choice: PaintChoice): void;
  /** 鏡頭調整滑桿（測試用）；reset 是 true 時回到這張地圖的預設值 */
  onCamera(tuning: CameraValues | null): void;
}

/** 鏡頭調整：最遠距離（公尺），以及拉到最近和最遠時的俯角（度） */
export interface CameraValues {
  readonly maxDistance: number;
  readonly nearPitch: number;
  readonly farPitch: number;
}

type CameraKey = keyof CameraValues;

/** 滑桿的範圍【測試用】 */
const CAMERA_SLIDERS: Readonly<Record<CameraKey, { min: number; max: number; step: number }>> = {
  maxDistance: { min: 20, max: 120, step: 1 },
  nearPitch: { min: 10, max: 80, step: 1 },
  farPitch: { min: 10, max: 85, step: 1 },
};

const TOAST_MS = 2600;
const LOG_LINES = 6;
const LOG_MS = 9000;

/** 戰鬥介面：戰況、說明、畫面選項和數據；部隊和指令在下方面板（dock） */
export class Hud {
  private qualitySelect: HTMLSelectElement | null = null;
  private soldierBarsInput: HTMLInputElement | null = null;
  private unitBlocksInput: HTMLInputElement | null = null;
  private meshFiguresInput: HTMLInputElement | null = null;
  private paintInput: HTMLSelectElement | null = null;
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
  /** 戰鬥中的選單：操作說明、畫面設定、離開；開發模式另外有開發工具 */
  private readonly menuButton = button('menu', TEXT.battleMenu.open, () => undefined);
  private readonly devBlock = el('div', 'dev-block');
  private dev = false;
  private menuOpen = false;
  /** 游標地形說明的詳細程度，在畫面選項切換；預設是詳細【暫定】 */
  groundLevel: GroundLevel = 'detail';
  /** 游標旁的地形說明（畫面選項「游標地形說明」） */
  private readonly cursor = el('div', 'cursor-info');
  private cursorText = '';
  /** 畫面中心的十字和座標（畫面選項「畫面中心座標」） */
  private readonly center = el('div', 'center-mark', el('span', 'center-cross'), el('span', 'center-text'));
  private toastTimer = 0;
  private readonly cameraInputs = new Map<CameraKey, { input: HTMLInputElement; value: HTMLElement }>();

  constructor(
    root: HTMLElement,
    readonly dock: CommandDock,
    private readonly minimap: Minimap,
    handlers: HudHandlers,
    overlayOn: (id: OverlayName) => boolean,
    quality: Quality,
  ) {
    const timeBar = el('div', 'time-bar');
    for (const id of ['pause', 'slow', 'camera'] as const) timeBar.append(this.timeButton(id, handlers));
    this.menuButton.addEventListener('click', () => this.toggleMenu());
    timeBar.append(this.menuButton);
    this.top.append(this.status, timeBar);

    // 開發工具（等高線、路徑、鏡頭調整、數據）只在開發模式出現：網址加 ?dev，或按 ` 鍵
    this.devBlock.append(this.devOverlaySection(handlers, overlayOn), this.cameraSection(handlers), this.statsSection(handlers));
    this.panel.append(
      el('h2', 'panel-title', TEXT.battleMenu.title),
      this.helpSection(),
      this.settingsSection(handlers, quality),
      this.devBlock,
      el('div', 'panel-actions', this.timeButton('leave', handlers), button('menu-close', TEXT.battleMenu.close, () => this.toggleMenu(false))),
    );
    this.panel.hidden = true;
    this.setDev(new URLSearchParams(window.location.search).has('dev'));
    this.report.append(this.reportText, button('report-close', TEXT.benchmark.close, () => this.setReport(null)));
    for (const e of [this.report, this.banner, this.toast, this.box, this.center, this.cursor]) e.hidden = true;
    this.log.setAttribute('aria-live', 'polite');
    // 小地圖排在下方面板後面，分組試驗時用 CSS 把它放進面板左側
    root.append(this.top, this.panel, dock.root, minimap.root, this.log, this.banner, this.toast, this.report, this.box, this.center, this.cursor);
  }

  private timeButton(id: TimeButton, handlers: HudHandlers): HTMLButtonElement {
    const b = button(id, TEXT.buttons[id], () => handlers.onTime(id));
    this.timeButtons.set(id, b);
    return b;
  }

  private helpSection(): HTMLElement {
    const help = el('details', '', el('summary', '', TEXT.helpTitle));
    help.append(definitions('help', TEXT.help));
    const legend = el('details', '', el('summary', '', TEXT.legendTitle));
    legend.append(definitions('help', TEXT.legend));
    return el('div', '', help, legend);
  }

  /** 玩家會用到的畫面設定：畫質和游標說明 */
  private settingsSection(handlers: HudHandlers, quality: Quality): HTMLElement {
    const list = el('div', 'overlays');
    {
      const select = el('select');
      select.dataset.id = 'ground-level';
      for (const level of GROUND_LEVELS) {
        const option = el('option', '', TEXT.ground.levels[level]);
        option.value = level;
        select.append(option);
      }
      select.value = this.groundLevel;
      select.addEventListener('change', () => {
        select.blur();
        this.groundLevel = select.value as GroundLevel;
      });
      list.append(el('label', 'ground-level', TEXT.ground.levelLabel, select));
    }
    const qualityChoice = this.choice('quality', TEXT.quality.label, QUALITIES, TEXT.quality.levels, quality, (v) => handlers.onQuality(v));
    this.qualitySelect = qualityChoice.querySelector('select');
    list.append(qualityChoice);
    const bars = el('input');
    bars.type = 'checkbox';
    bars.dataset.id = 'soldier-bars';
    bars.addEventListener('change', () => {
      bars.blur();
      handlers.onSoldierBars(bars.checked);
    });
    this.soldierBarsInput = bars;
    list.append(el('label', '', bars, TEXT.soldierBars));
    const paint = el('select');
    paint.dataset.id = 'paint';
    for (const [id, name] of Object.entries(TEXT.paint.choices)) {
      const option = el('option');
      option.value = id;
      option.textContent = name;
      paint.append(option);
    }
    paint.addEventListener('change', () => {
      paint.blur();
      handlers.onPaint(paint.value as PaintChoice);
    });
    this.paintInput = paint;
    list.append(el('label', 'ground-level', TEXT.paint.label, paint));
    const blocks = el('input');
    blocks.type = 'checkbox';
    blocks.dataset.id = 'unit-blocks';
    blocks.addEventListener('change', () => {
      blocks.blur();
      handlers.onUnitBlocks(blocks.checked);
    });
    this.unitBlocksInput = blocks;
    list.append(el('label', '', blocks, TEXT.unitBlocks));
    const meshes = el('input');
    meshes.type = 'checkbox';
    meshes.dataset.id = 'mesh-figures';
    meshes.addEventListener('change', () => {
      meshes.blur();
      handlers.onMeshFigures(meshes.checked);
    });
    this.meshFiguresInput = meshes;
    list.append(el('label', '', meshes, TEXT.meshFigures));
    return el('details', '', el('summary', '', TEXT.overlaysTitle), list);
  }

  /** 開發用的疊加圖層 */
  private devOverlaySection(handlers: HudHandlers, overlayOn: (id: OverlayName) => boolean): HTMLElement {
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
    return el('details', '', el('summary', '', TEXT.devOverlaysTitle), list);
  }

  /** 畫質在其他地方改變時，同步面板上的選單 */
  syncQuality(quality: Quality): void {
    if (this.qualitySelect) this.qualitySelect.value = quality;
  }

  /** 厚塗濾鏡的設定在其他地方改變時，同步面板上的選單 */
  syncPaint(choice: PaintChoice): void {
    if (this.paintInput) this.paintInput.value = choice;
  }

  /** 小兵動作條的設定在其他地方改變時，同步面板上的勾選 */
  syncMeshFigures(on: boolean): void {
    if (this.meshFiguresInput) this.meshFiguresInput.checked = on;
  }

  syncUnitBlocks(on: boolean): void {
    if (this.unitBlocksInput) this.unitBlocksInput.checked = on;
  }

  syncSoldierBars(on: boolean): void {
    if (this.soldierBarsInput) this.soldierBarsInput.checked = on;
  }

  /** 下拉選單：value 改變時呼叫 onChange */
  private choice<T extends string>(id: string, label: string, values: readonly T[], names: Readonly<Record<T, string>>, value: T, onChange: (v: T) => void): HTMLElement {
    const select = el('select');
    select.dataset.id = id;
    for (const v of values) {
      const option = el('option', '', names[v]);
      option.value = v;
      select.append(option);
    }
    select.value = value;
    select.addEventListener('change', () => {
      select.blur();
      onChange(select.value as T);
    });
    return el('label', 'ground-level', label, select);
  }

  private cameraSection(handlers: HudHandlers): HTMLElement {
    const T = TEXT.cameraTuner;
    const rows = el('div', 'camera-tuner');
    const read = (): CameraValues => {
      const v = (k: CameraKey): number => Number(this.cameraInputs.get(k)!.input.value);
      return { maxDistance: v('maxDistance'), nearPitch: v('nearPitch'), farPitch: v('farPitch') };
    };
    for (const key of Object.keys(CAMERA_SLIDERS) as CameraKey[]) {
      const range = CAMERA_SLIDERS[key];
      const input = el('input');
      input.type = 'range';
      input.min = String(range.min);
      input.max = String(range.max);
      input.step = String(range.step);
      input.dataset.id = `camera-${key}`;
      const value = el('span', 'camera-value');
      input.addEventListener('input', () => {
        value.textContent = input.value;
        handlers.onCamera(read());
      });
      // 放開後移走焦點，避免之後的方向鍵改到滑桿
      input.addEventListener('change', () => input.blur());
      this.cameraInputs.set(key, { input, value });
      rows.append(el('label', '', el('span', '', T[key]), input, value));
    }
    rows.append(el('p', 'note', T.note), button('camera-reset', T.reset, () => handlers.onCamera(null)));
    return el('details', '', el('summary', '', T.title), rows);
  }

  /** 讓滑桿顯示目前的鏡頭設定 */
  setCamera(values: CameraValues): void {
    for (const key of Object.keys(CAMERA_SLIDERS) as CameraKey[]) {
      const item = this.cameraInputs.get(key)!;
      item.input.value = String(Math.round(values[key]));
      item.value.textContent = item.input.value;
    }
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
    for (const e of [this.top, this.dock.root, this.minimap.root, this.log]) e.hidden = !on;
    this.panel.hidden = !on || !this.menuOpen;
    if (!on) this.toast.hidden = true;
  }

  /** 開關戰鬥中的選單 */
  toggleMenu(open = !this.menuOpen): void {
    this.menuOpen = open;
    this.panel.hidden = !open;
    this.menuButton.setAttribute('aria-pressed', String(open));
  }

  get isDev(): boolean {
    return this.dev;
  }

  /** 開發模式：顯示開發工具 */
  setDev(on: boolean): void {
    this.dev = on;
    this.devBlock.hidden = !on;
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

  /** ` 鍵：切換開發模式；打開時連數據一起展開 */
  toggleDev(): void {
    this.setDev(!this.dev);
    this.stats.open = this.dev;
    if (this.dev) this.toggleMenu(true);
  }

  /** 框選範圍（像素）；null 代表隱藏 */
  /** 在游標右下方顯示地形說明；lines 是 null 時隱藏 */
  setCursorInfo(lines: readonly string[] | null, at: { readonly x: number; readonly y: number } | null): void {
    this.cursor.hidden = lines === null || at === null;
    if (!lines || !at) return;
    const text = lines.join('|');
    if (text !== this.cursorText) {
      this.cursorText = text;
      this.cursor.replaceChildren(...lines.map((l) => el('div', '', l)));
    }
    // 靠近右邊或下邊時改放到游標左上方，避免超出畫面
    // 用版面大小（不受舞台縮放影響），和 at 的單位相同
    const box = { width: this.cursor.offsetWidth, height: this.cursor.offsetHeight };
    const parent = { width: this.cursor.parentElement!.clientWidth, height: this.cursor.parentElement!.clientHeight };
    const x = at.x + 18 + box.width > parent.width ? at.x - 12 - box.width : at.x + 18;
    const y = at.y + 18 + box.height > parent.height ? at.y - 12 - box.height : at.y + 18;
    this.cursor.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  /** text 是 null 時隱藏畫面中心的十字和座標 */
  setCenter(text: string | null): void {
    this.center.hidden = text === null;
    const label = this.center.querySelector<HTMLElement>('.center-text')!;
    if (text !== null && label.textContent !== text) label.textContent = text;
  }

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
