import type { FormationId } from '../sim/data/formations';
import type { UnitKind } from '../sim/data/units';
import type { FireMode, FirePolicy } from '../sim/unit';
import type { BandHandlers, BandPanelInfo } from './bandPanel';
import { BandPanel } from './bandPanel';
import { button, el } from './dom';
import { TEXT } from './text';

export type OrderButton = 'attackMove' | 'stop' | 'hold' | 'firePolicy' | 'fireMode' | 'skill';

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
/** 選取的隊長的技能：名稱、還要冷卻幾秒、效果還剩幾秒；沒有選到有技能的隊長是 null */
export interface SkillState {
  readonly name: string;
  readonly cooldown: number;
  readonly active: number;
}

export interface FireState {
  readonly policy: FirePolicy | 'mixed' | null;
  readonly mode: FireMode | 'mixed' | null;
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

/** 主要文字，旁邊標示快捷鍵 */
class KeyButton {
  readonly root: HTMLButtonElement;
  private readonly label = el('span', 'label');

  constructor(id: string, text: string, key: string, onClick: (e: MouseEvent) => void) {
    this.root = button(id, '', onClick, 'key-button');
    this.root.append(this.label, el('kbd', '', key));
    this.setLabel(text);
  }

  setLabel(text: string): void {
    setText(this.label, text);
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

  constructor(
    slots: readonly number[],
    private readonly keys: Readonly<Record<OrderButton | FormationId, string>>,
    private readonly handlers: DockHandlers,
  ) {
    setAttr(this.root, 'aria-label', TEXT.dock.label);
    this.bands = new BandPanel(handlers);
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
    for (const id of ['attackMove', 'stop', 'hold'] as const) add(this.orderButton(id));
    for (const id of Object.keys(TEXT.formations) as FormationId[]) {
      const b = new KeyButton(`formation-${id}`, TEXT.formations[id], this.keys[id], () => this.handlers.onFormation(id));
      this.formations.set(id, b);
      add(b);
    }
    for (const id of ['firePolicy', 'fireMode', 'skill'] as const) add(this.orderButton(id));
    return el('div', 'dock-orders', grid);
  }

  private orderButton(id: OrderButton): KeyButton {
    const b = new KeyButton(`order-${id}`, TEXT.orders[id], this.keys[id], () => this.handlers.onOrder(id));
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
    for (const id of ['attackMove', 'stop', 'hold'] as const) this.orders.get(id)!.root.disabled = info.cards.length === 0;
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

  setAttackMove(armed: boolean): void {
    this.orders.get('attackMove')!.setPressed(armed);
  }

  setSkill(state: SkillState | null): void {
    const b = this.orders.get('skill')!;
    b.root.disabled = state === null || (state.cooldown > 0 && state.active <= 0);
    b.setPressed(state !== null && state.active > 0);
    b.setLabel(state === null ? TEXT.orders.skill : TEXT.skillLabel(state.name, state.cooldown, state.active));
  }

  setFire({ policy: policyState, mode: modeState }: FireState): void {
    const policy = this.orders.get('firePolicy')!;
    const mode = this.orders.get('fireMode')!;
    policy.root.disabled = policyState === null;
    mode.root.disabled = modeState === null;
    policy.setPressed(policyState === 'cease');
    policy.setLabel(!policyState ? TEXT.orders.firePolicy : policyState === 'mixed' ? TEXT.mixedPolicy : TEXT.firePolicy[policyState]);
    mode.setLabel(!modeState ? TEXT.orders.fireMode : modeState === 'mixed' ? TEXT.mixedMode : TEXT.fireMode[modeState]);
  }
}
