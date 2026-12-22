import type { FormationId, RankOptions } from '../sim/data/formations';
import type { UnitKind } from '../sim/data/units';
import type { FireMode, FirePolicy, Stance } from '../sim/unit';
import type { BandHandlers, BandPanelInfo } from './bandPanel';
import { BandPanel } from './bandPanel';
import { button, el } from './dom';
import { TEXT } from './text';
import type { UnitPanelInfo } from './unitPanel';
import { UnitPanel } from './unitPanel';

/** skill 只有快捷鍵 F，面板上沒有按鈕；技能圖示在隊長的卡片上（設計師在 2026-12-07 要求） */
export type OrderButton = 'attackMove' | 'stop' | 'stance' | 'firePolicy' | 'fireMode' | 'skirmish' | 'skill' | 'reachBehind' | 'shooterPlace';

/** 面板上的點擊；座標和時間用來判斷雙擊 */
export interface PanelClick {
  readonly x: number;
  readonly y: number;
  /** 毫秒 */
  readonly time: number;
  readonly shift: boolean;
}

export interface DockHandlers extends BandHandlers {
  onOrder(id: OrderButton): void;
  onFormation(id: FormationId): void;
  /** 點部隊按鈕，和按數字鍵相同；點空的自訂編隊會儲存 */
  onGroupButton(slot: number, shift: boolean): void;
  /** 點士兵卡片；id 是 null 代表點在卡片之間的空白處 */
  onCard(id: number | null, click: PanelClick): void;
  /** 在目前選取的人之中，只保留這個兵種；按住 Shift 則是移除這個兵種 */
  onKindFilter(kind: UnitKind, shift: boolean): void;
}

/** 目前的射擊設定；設定不一致時是 mixed，沒有可以設定的單位時是 null */
export interface FireState {
  readonly policy: FirePolicy | 'mixed' | null;
  readonly mode: FireMode | 'mixed' | null;
  /** 游擊；選到的人都不會射擊時是 null */
  readonly skirmish: boolean | 'mixed' | null;
}

/** 部隊按鈕；kind 是 null 代表自訂編隊 */
export interface GroupInfo {
  readonly slot: number;
  readonly kind: UnitKind | null;
  readonly count: number;
  /** 目前選取的剛好就是這一組 */
  readonly active: boolean;
}

export type CardState = keyof typeof TEXT.cardState;

export interface CardInfo {
  readonly id: number;
  readonly kind: UnitKind;
  readonly name: string;
  /** 老兵等級；測試場景的單位是 0 */
  readonly rank: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: CardState;
  /** 剩下的彈藥；不使用彈藥時是 null */
  readonly ammo: number | null;
}

export interface SelectionInfo {
  readonly title: string;
  readonly detail: string;
  readonly kinds: readonly { readonly kind: UnitKind; readonly count: number }[];
  readonly cards: readonly CardInfo[];
}

/** 生命低於這個比例時，血條改變顏色，卡片也會顯示「!」 */
const LOW_HEALTH = 0.35;

/** 內容有變才寫入，避免每次更新都重新排版 */
function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

function setAttr(e: HTMLElement, name: string, value: string): void {
  if (e.getAttribute(name) !== value) e.setAttribute(name, value);
}

const SVG = 'http://www.w3.org/2000/svg';

/**
 * 指令按鈕的圖示（設計師在 2026-12-07 要求重新設計面板）：16×16 的簡單線條，程式產生；造型【暫定】。
 * 射擊設定的圖示跟著目前的設定換。
 */
const ORDER_ICONS = {
  attackMove: 'M2 14 L10 6 M10 6 L7 6.5 M10 6 L9.5 9 M9 2 L14 7 M11 2.5 L14.5 2.5 L14.5 6',
  stop: 'M5.5 2 L10.5 2 L14 5.5 L14 10.5 L10.5 14 L5.5 14 L2 10.5 L2 5.5 Z M5.5 8 L10.5 8',
  hold: 'M3 2.5 L13 2.5 L13 7 Q13 11.5 8 14 Q3 11.5 3 7 Z M5.5 7 L10.5 7 M8 4.5 L8 9.5',
  aggressive: 'M2 14 L11 5 M9 3 L13 7 M11 5 L14 2 M4 10 L6 12 M9.5 13.5 L14.5 13.5 M12 11 L14.5 13.5 L12 16',
  stanceDefault: 'M8 2 L8 14 M3 7 L8 2 L13 7 M3 14 L13 14',
  skirmish: 'M10 1.5 Q2 8 10 14.5 M10 1.5 L10 14.5 M14.5 8 L3 8 M3 8 L5.5 5.5 M3 8 L5.5 10.5',
  line: 'M2 6 L4 6 M5.5 6 L7.5 6 M9 6 L11 6 M12.5 6 L14.5 6 M2 10 L4 10 M5.5 10 L7.5 10 M9 10 L11 10 M12.5 10 L14.5 10',
  loose: 'M2.5 4 L3.5 4 M8 3 L9 3 M13 5 L14 5 M5 8 L6 8 M10.5 8.5 L11.5 8.5 M2.5 12 L3.5 12 M8 13 L9 13 M13 12 L14 12',
  column: 'M6 2 L6 4 M10 2 L10 4 M6 5.5 L6 7.5 M10 5.5 L10 7.5 M6 9 L6 11 M10 9 L10 11 M6 12.5 L6 14.5 M10 12.5 L10 14.5',
  free: 'M5 1.5 Q14 8 5 14.5 M5 1.5 L5 14.5 M2 8 L13.5 8 M13.5 8 L11.5 6.5 M13.5 8 L11.5 9.5',
  cease: 'M5 1.5 Q14 8 5 14.5 M5 1.5 L5 14.5 M2 2 L14 14',
  auto: 'M3 14 L8 2 L13 14 M5 9.5 L11 9.5',
  direct: 'M1.5 8 L14 8 M14 8 L11 5.5 M14 8 L11 10.5 M1.5 8 L3.5 6 M1.5 8 L3.5 10',
  lob: 'M1.5 13 Q8 -2 14.5 13 M14.5 13 L14.5 9.5 M14.5 13 L11.5 11',
  /** 長兵在後：前排一道線，後面斜斜伸出長柄 */
  reachBehind: 'M2 8 L14 8 M3.5 14.5 L5.5 2 M8 14.5 L10 2 M12.5 14.5 L14.5 2',
  /** 射手位置：箭頭代表射手，橫線代表近戰 */
  shooterBack: 'M2 4 L14 4 M8 15 L8 8 M6 10 L8 8 L10 10',
  shooterFlanks: 'M5 8 L11 8 M2 14 L2 6 M0.8 7.5 L2 6 L3.2 7.5 M14 14 L14 6 M12.8 7.5 L14 6 L15.2 7.5',
  shooterCenter: 'M1 8 L5.5 8 M10.5 8 L15 8 M8 14 L8 5 M6.5 6.5 L8 5 L9.5 6.5',
  skill: 'M8 1.5 L9.8 6 L14.5 6.2 L10.8 9.2 L12.1 14 L8 11.3 L3.9 14 L5.2 9.2 L1.5 6.2 L6.2 6 Z',
} as const;

type IconId = keyof typeof ORDER_ICONS;

function orderIcon(id: IconId): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', 'order-icon');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ORDER_ICONS[id]);
  svg.append(path);
  return svg;
}

/** 圖示加短文字，角落標示快捷鍵；完整說明在滑鼠提示 */
class KeyButton {
  readonly root: HTMLButtonElement;
  private readonly label = el('span', 'label');
  private readonly iconSlot = el('span', 'icon-slot');
  private icon: IconId;

  constructor(id: string, text: string, private readonly key: string, onClick: (e: MouseEvent) => void, icon: IconId) {
    this.root = button(id, '', onClick, 'key-button');
    this.icon = icon;
    this.iconSlot.append(orderIcon(icon));
    this.root.append(this.iconSlot, this.label, el('kbd', '', key));
    this.setLabel(text);
  }

  private hint = '';

  setLabel(text: string): void {
    setText(this.label, text);
    const title = this.key ? `${text}（${this.key}）` : text;
    setAttr(this.root, 'title', this.hint ? `${title}
${this.hint}` : title);
  }

  /** 滑鼠提示的第二行說明 */
  setHint(hint: string): void {
    this.hint = hint;
    this.setLabel(this.label.textContent ?? '');
  }

  setIcon(icon: IconId): void {
    if (icon === this.icon) return;
    this.icon = icon;
    this.iconSlot.replaceChildren(orderIcon(icon));
  }

  setPressed(on: boolean): void {
    setAttr(this.root, 'aria-pressed', String(on));
  }
}

/** 一名士兵的卡片 */
class UnitCard {
  readonly root: HTMLButtonElement;
  private readonly rank = el('span', 'card-rank');
  private readonly state = el('span', 'card-state');
  private readonly warning = el('span', 'card-warning', '!');
  private readonly ammo = el('span', 'card-ammo');
  private readonly health = el('span', 'card-health-fill');

  constructor(info: CardInfo) {
    this.root = el(
      'button',
      'unit-card',
      this.rank,
      this.warning,
      el('span', 'card-kind', TEXT.kindShort[info.kind]),
      this.state,
      this.ammo,
      el('span', 'card-health', this.health),
    );
    this.root.type = 'button';
    this.root.dataset.unit = String(info.id);
    this.root.dataset.kind = info.kind;
  }

  update(info: CardInfo): void {
    const ratio = info.maxHp > 0 ? info.hp / info.maxHp : 0;
    const low = ratio < LOW_HEALTH;
    setText(this.rank, info.rank > 0 ? String(info.rank) : '');
    setText(this.state, TEXT.cardState[info.state]);
    this.warning.hidden = !low;
    this.ammo.hidden = info.ammo === null;
    setText(this.ammo, String(info.ammo ?? ''));
    this.health.classList.toggle('low', low);
    this.health.style.width = `${Math.round(ratio * 100)}%`;
    const title = TEXT.selection.card(info.name, TEXT.rank[info.rank] ?? '', Math.ceil(info.hp), info.maxHp, TEXT.cardState[info.state], info.ammo);
    setAttr(this.root, 'title', title);
    setAttr(this.root, 'aria-label', title);
  }
}

/** 下方面板：部隊、目前選取的士兵和指令 */
export class CommandDock {
  readonly root = el('section', 'dock');
  private readonly groups = new Map<number, { root: HTMLButtonElement; name: HTMLElement; count: HTMLElement }>();
  private readonly title = el('strong');
  private readonly detail = el('span', 'dock-detail');
  private readonly filters = new Map<UnitKind, HTMLButtonElement>();
  private readonly cardGrid = el('div', 'unit-cards');
  private readonly cards = new Map<number, UnitCard>();
  private readonly orders = new Map<OrderButton, KeyButton>();
  private readonly formations = new Map<FormationId, KeyButton>();
  private readonly bands: BandPanel;
  /** 面板右側上方的單位資料 */
  readonly unitPanel: UnitPanel;

  constructor(
    slots: readonly number[],
    private readonly keys: Readonly<Record<OrderButton | FormationId, string>>,
    private readonly handlers: DockHandlers,
  ) {
    setAttr(this.root, 'aria-label', TEXT.dock.label);
    this.bands = new BandPanel(handlers);
    this.unitPanel = new UnitPanel((id) => handlers.onSkill(id));
    this.root.append(this.groupSection(slots), this.selectionSection(), this.orderSection());
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private groupSection(slots: readonly number[]): HTMLElement {
    const grid = el('div', 'group-grid');
    for (const slot of slots) {
      const name = el('span', 'label');
      const count = el('span', 'count');
      const root = button(`group-${slot}`, '', (e) => this.handlers.onGroupButton(slot, e.shiftKey), 'group-button');
      root.append(el('kbd', '', String(slot)), name, count);
      this.groups.set(slot, { root, name, count });
      grid.append(root);
    }
    return el('div', 'dock-groups', grid);
  }

  private selectionSection(): HTMLElement {
    const bar = el('div', 'kind-filters');
    for (const kind of Object.keys(TEXT.kinds) as UnitKind[]) {
      const b = button(`filter-${kind}`, '', (e) => this.handlers.onKindFilter(kind, e.shiftKey), 'chip');
      b.title = TEXT.dock.filterHint;
      this.filters.set(kind, b);
      bar.append(b);
    }
    // 監聽整個區域：第一下之後卡片會重新排列，第二下可能點到空白處
    this.cardGrid.addEventListener('click', (e) => {
      const card = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-unit]') : null;
      card?.blur();
      this.handlers.onCard(card ? Number(card.dataset.unit) : null, {
        x: e.clientX,
        y: e.clientY,
        time: e.timeStamp,
        shift: e.shiftKey,
      });
    });
    return el('div', 'dock-selection', el('div', 'dock-header', this.title, this.detail, bar), this.cardGrid, this.bands.root);
  }

  private orderSection(): HTMLElement {
    const grid = el('div', 'order-grid');
    const add = (b: KeyButton): void => grid.append(b.root);
    // 四欄：第一排右邊空著；排陣型的偏好放在陣型和射擊設定的右邊
    for (const id of ['attackMove', 'stop', 'stance'] as const) add(this.orderButton(id));
    grid.append(el('span', 'order-spacer'));
    for (const id of Object.keys(TEXT.formations) as FormationId[]) {
      const b = new KeyButton(`formation-${id}`, TEXT.formations[id], this.keys[id], () => this.handlers.onFormation(id), id);
      this.formations.set(id, b);
      add(b);
    }
    add(this.orderButton('reachBehind'));
    for (const id of ['firePolicy', 'fireMode', 'skirmish', 'shooterPlace'] as const) add(this.orderButton(id));
    return el('div', 'dock-orders', this.unitPanel.root, grid);
  }

  private orderButton(id: OrderButton): KeyButton {
    const icon: IconId =
      id === 'firePolicy' ? 'free' : id === 'fireMode' ? 'auto' : id === 'stance' ? 'stanceDefault' : id === 'shooterPlace' ? 'shooterBack' : id;
    const b = new KeyButton(`order-${id}`, TEXT.orders[id], this.keys[id], () => this.handlers.onOrder(id), icon);
    this.orders.set(id, b);
    return b;
  }

  setGroups(groups: readonly GroupInfo[]): void {
    for (const g of groups) {
      const item = this.groups.get(g.slot);
      if (!item) continue;
      const empty = g.count === 0;
      setText(item.name, g.kind ? TEXT.kinds[g.kind] : TEXT.dock.custom);
      setText(item.count, empty && !g.kind ? '＋' : String(g.count));
      item.root.disabled = empty && g.kind !== null;
      item.root.classList.toggle('empty', empty);
      setAttr(item.root, 'aria-pressed', String(g.active));
      setAttr(item.root, 'title', g.kind ? TEXT.dock.kindHint(g.slot) : empty ? TEXT.dock.emptyHint(g.slot) : TEXT.dock.customHint(g.slot));
    }
  }

  /**
   * 分組試驗時，中央改成單位卡列，左側讓給小地圖；info 是 null 代表沒有分組（SPEC §17.2）
   */
  setBands(info: BandPanelInfo | null): void {
    this.root.classList.toggle('band-mode', info !== null);
    if (info) this.bands.update(info);
  }

  setSelection(info: SelectionInfo): void {
    setText(this.title, info.title);
    setText(this.detail, info.detail);
    for (const [kind, b] of this.filters) {
      const count = info.kinds.find((k) => k.kind === kind)?.count ?? 0;
      b.hidden = count === 0;
      setText(b, `${TEXT.kinds[kind]} ${count}`);
    }
    this.updateCards(info.cards);
    for (const id of ['attackMove', 'stop', 'stance'] as const) this.orders.get(id)!.root.disabled = info.cards.length === 0;
  }

  /** 每張卡片固定代表同一個人；更新時沿用，避免點擊途中換成別人 */
  private updateCards(infos: readonly CardInfo[]): void {
    const wanted = new Set(infos.map((c) => c.id));
    for (const [id, card] of this.cards) {
      if (wanted.has(id)) continue;
      card.root.remove();
      this.cards.delete(id);
    }
    infos.forEach((info, i) => {
      let card = this.cards.get(info.id);
      // 換場景後，同一個編號可能代表不同兵種
      if (card && card.root.dataset.kind !== info.kind) {
        card.root.remove();
        card = undefined;
      }
      if (!card) {
        card = new UnitCard(info);
        this.cards.set(info.id, card);
      }
      card.update(info);
      const at = this.cardGrid.children[i];
      if (at !== card.root) this.cardGrid.insertBefore(card.root, at ?? null);
    });
  }

  setFormation(current: FormationId): void {
    for (const [id, b] of this.formations) b.setPressed(id === current);
  }

  /** 排陣型的偏好（SPEC §6.1） */
  setRanks(r: RankOptions): void {
    const reach = this.orders.get('reachBehind')!;
    reach.setPressed(r.reachBehind);
    reach.setLabel(r.reachBehind ? TEXT.ranks.reachOn : TEXT.ranks.reachOff);
    reach.setHint(TEXT.ranks.reachHint);
    const shoot = this.orders.get('shooterPlace')!;
    shoot.setLabel(TEXT.ranks.shooters[r.shooters]);
    shoot.setHint(TEXT.ranks.shooterHint[r.shooters]);
    shoot.setIcon(r.shooters === 'back' ? 'shooterBack' : r.shooters === 'flanks' ? 'shooterFlanks' : 'shooterCenter');
  }

  setAttackMove(armed: boolean): void {
    this.orders.get('attackMove')!.setPressed(armed);
  }

  /** 選到的人的姿態；null 代表沒有選到人 */
  setStance(state: Stance | 'mixed' | null): void {
    const b = this.orders.get('stance')!;
    const shown = state ?? 'default';
    b.setLabel(state === null ? TEXT.orders.stance : TEXT.stance[shown]);
    b.setHint(TEXT.stanceHint[shown]);
    b.setIcon(shown === 'hold' ? 'hold' : shown === 'aggressive' ? 'aggressive' : 'stanceDefault');
    b.setPressed(state === 'hold' || state === 'aggressive');
  }

  setFire({ policy: policyState, mode: modeState, skirmish: skirmishState }: FireState): void {
    const skirmish = this.orders.get('skirmish')!;
    skirmish.root.disabled = skirmishState === null;
    skirmish.setPressed(skirmishState === true);
    skirmish.setLabel(skirmishState === 'mixed' ? TEXT.skirmish.mixed : skirmishState === true ? TEXT.skirmish.on : skirmishState === false ? TEXT.skirmish.off : TEXT.orders.skirmish);
    skirmish.setHint(TEXT.skirmish.hint);
    const policy = this.orders.get('firePolicy')!;
    const mode = this.orders.get('fireMode')!;
    policy.root.disabled = policyState === null;
    mode.root.disabled = modeState === null;
    policy.setPressed(policyState === 'cease');
    policy.setLabel(!policyState ? TEXT.orders.firePolicy : policyState === 'mixed' ? TEXT.mixedPolicy : TEXT.firePolicy[policyState]);
    mode.setLabel(!modeState ? TEXT.orders.fireMode : modeState === 'mixed' ? TEXT.mixedMode : TEXT.fireMode[modeState]);
    policy.setIcon(policyState === 'cease' ? 'cease' : 'free');
    mode.setIcon(modeState === 'direct' || modeState === 'lob' ? modeState : 'auto');
  }

  /** 面板右側上方的單位資料；null 代表沒有選到人 */
  setUnitPanel(info: UnitPanelInfo | null): void {
    this.unitPanel.update(info);
  }
}
