import type { UnitKind } from '../sim/data/units';
import { el } from './dom';
import { bandColor } from './unitTags';
import { TEXT } from './text';

/** 分組面板上的一個人 */
export interface BandCard {
  readonly id: number;
  readonly kind: UnitKind;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly captain: boolean;
  readonly selected: boolean;
}

export interface BandInfo {
  readonly id: number;
  /** 選取這一組的按鍵 */
  readonly key: string;
  readonly captainAlive: boolean;
  /** 隊長在最前面 */
  readonly cards: readonly BandCard[];
  /** 目前選取的剛好就是這一組 */
  readonly active: boolean;
}

export interface BandPanelInfo {
  readonly bands: readonly BandInfo[];
  /** 潰散的人；不能選取，也不能換組 */
  readonly routed: readonly BandCard[];
}

export interface BandHandlers {
  /** 點分組標題：選取整組；按住 Shift 加選 */
  onBand(bandId: number, shift: boolean): void;
  /** 點一個人：只選這個人；按住 Shift 加選或取消 */
  onMember(unitId: number, shift: boolean): void;
  /** 把一個人拖到另一組 */
  onAssign(unitId: number, bandId: number): void;
}

/** 生命低於這個比例時，血條改變顏色 */
const LOW_HEALTH = 0.35;

/** 分組面板（SPEC §17.2）：每組一區，拖曳單位牌就能換組 */
export class BandPanel {
  readonly root = el('div', 'band-panel');
  /** 目前畫面的結構；人員或分組改變時才重建 */
  private layout = '';
  private dragging: number | null = null;
  private readonly cards = new Map<number, HTMLButtonElement>();
  private readonly headers = new Map<number, HTMLButtonElement>();

  constructor(private readonly handlers: BandHandlers) {
    this.root.setAttribute('aria-label', TEXT.bands.label);
  }

  update(info: BandPanelInfo): void {
    const layout = JSON.stringify([info.bands.map((b) => [b.id, b.captainAlive, b.cards.map((c) => c.id)]), info.routed.map((c) => c.id)]);
    // 拖曳途中不重建，否則拖著的卡片會消失
    if (layout !== this.layout && this.dragging === null) this.build(info, layout);
    for (const b of info.bands) {
      this.headers.get(b.id)?.setAttribute('aria-pressed', String(b.active));
      for (const c of b.cards) this.refresh(c);
    }
    for (const c of info.routed) this.refresh(c);
  }

  private build(info: BandPanelInfo, layout: string): void {
    this.layout = layout;
    this.cards.clear();
    this.headers.clear();
    const sections = info.bands.map((b) => this.band(b));
    const routed = el('div', 'band routed-band', el('div', 'band-title', TEXT.bands.routed(info.routed.length)), this.row(info.routed, false));
    routed.hidden = info.routed.length === 0;
    this.root.replaceChildren(...sections, routed);
  }

  private band(b: BandInfo): HTMLElement {
    const key = el('kbd', '', b.key);
    // 按鍵標成分組的顏色，和頭頂的分組編號一致
    key.style.background = bandColor(b.id);
    const header = el('button', 'band-title', key, el('span', '', TEXT.bands.name(b.id)), el('span', 'count', String(b.cards.length)));
    header.type = 'button';
    header.disabled = !b.captainAlive;
    header.title = b.captainAlive ? TEXT.bands.selectHint(b.key) : TEXT.bands.leaderless;
    header.addEventListener('click', (e) => {
      header.blur();
      this.handlers.onBand(b.id, e.shiftKey);
    });
    this.headers.set(b.id, header);
    const section = el('div', 'band', header, this.row(b.cards, b.captainAlive));
    section.dataset.band = String(b.id);
    if (b.captainAlive) this.acceptDrops(section, b.id);
    return section;
  }

  private row(cards: readonly BandCard[], live: boolean): HTMLElement {
    const row = el('div', 'band-cards');
    for (const c of cards) row.append(this.card(c, live));
    return row;
  }

  private card(c: BandCard, live: boolean): HTMLButtonElement {
    const fill = el('span', 'card-health-fill');
    const b = el('button', c.captain ? 'band-card captain' : 'band-card', el('span', 'card-kind', TEXT.kindShort[c.kind]), el('span', 'card-health', fill));
    b.type = 'button';
    b.dataset.unit = String(c.id);
    b.disabled = !live;
    if (live) {
      b.addEventListener('click', (e) => {
        b.blur();
        this.handlers.onMember(c.id, e.shiftKey);
      });
    }
    // 隊長不能換組
    if (live && !c.captain) {
      b.draggable = true;
      b.addEventListener('dragstart', (e) => {
        this.dragging = c.id;
        e.dataTransfer?.setData('text/plain', String(c.id));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        b.classList.add('dragging');
      });
      b.addEventListener('dragend', () => {
        this.dragging = null;
        b.classList.remove('dragging');
        for (const s of this.root.querySelectorAll('.drop-target')) s.classList.remove('drop-target');
      });
    }
    this.cards.set(c.id, b);
    return b;
  }

  private acceptDrops(section: HTMLElement, bandId: number): void {
    section.addEventListener('dragover', (e) => {
      if (this.dragging === null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      section.classList.add('drop-target');
    });
    section.addEventListener('dragleave', (e) => {
      if (!section.contains(e.relatedTarget as Node | null)) section.classList.remove('drop-target');
    });
    section.addEventListener('drop', (e) => {
      e.preventDefault();
      section.classList.remove('drop-target');
      const id = this.dragging;
      this.dragging = null;
      if (id !== null) this.handlers.onAssign(id, bandId);
    });
  }

  private refresh(c: BandCard): void {
    const b = this.cards.get(c.id);
    if (!b) return;
    const ratio = c.maxHp > 0 ? c.hp / c.maxHp : 0;
    const fill = b.querySelector<HTMLElement>('.card-health-fill')!;
    fill.style.width = `${Math.round(ratio * 100)}%`;
    fill.classList.toggle('low', ratio < LOW_HEALTH);
    b.classList.toggle('selected', c.selected);
    const title = TEXT.bands.card(c.name, Math.ceil(c.hp), c.maxHp);
    if (b.title !== title) {
      b.title = title;
      b.setAttribute('aria-label', title);
    }
  }
}
