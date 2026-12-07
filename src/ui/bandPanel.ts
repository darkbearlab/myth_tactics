import type { UnitKind } from '../sim/data/units';
import type { StripBand, StripDrop } from './bandDrop';
import { dropAt } from './bandDrop';
import { el } from './dom';
import type { OutputTag } from './tagIcons';
import { isOutputTag, tagIcon } from './tagIcons';
import { kindBadge } from './kindIcons';
import { bandColor } from './unitTags';
import { TEXT } from './text';
import type { TagChip } from './unitInfo';

/** 卡片角落的技能圖示（設計師在 2026-12-07 要求從右下的指令移到卡片上） */
export interface CardSkill {
  readonly name: string;
  /** 還要冷卻幾秒 */
  readonly cooldown: number;
  /** 冷卻總秒數；畫冷卻的扇形用 */
  readonly total: number;
  /** 效果還剩幾秒 */
  readonly active: number;
}

/** 單位卡列上的一個人 */
export interface BandCard {
  readonly id: number;
  readonly kind: UnitKind;
  readonly name: string;
  /** 卡片上的短名稱；英雄用自己的，沒有時用兵種的 */
  readonly short?: string;
  /** 英雄的編號；卡片上的圖示用英雄自己的 */
  readonly hero?: string;
  /** 立繪的網址；沒有時只顯示短名稱 */
  readonly portrait: string | null;
  readonly hp: number;
  readonly maxHp: number;
  readonly captain: boolean;
  readonly selected: boolean;
  /** 正在交戰（包括被撲倒壓住） */
  readonly fighting: boolean;
  /** 站在河流或沼澤裡 */
  readonly mired: boolean;
  /** 被打中或擋下攻擊的累計值；增加時卡片下方閃紅 */
  readonly struck: number;
  /** 目前的標籤，顯示在卡片下方（SPEC §7.8） */
  readonly tags: readonly TagChip[];
  /** 有主動技能的人（隊長和英雄）才有 */
  readonly skill: CardSkill | null;
}

export interface BandInfo {
  readonly id: number;
  /** 由左到右的組號，從 1 開始；也是選取這一組的數字鍵 */
  readonly number: number;
  /** 隊長在最前面 */
  readonly cards: readonly BandCard[];
  /** 目前選取的剛好就是這一組 */
  readonly active: boolean;
}

export interface BandPanelInfo {
  /** 依畫面上由左到右的順序；隊長陣亡的組不列出 */
  readonly bands: readonly BandInfo[];
  /** 潰散的人；不能選取，也不能換組 */
  readonly routed: readonly BandCard[];
}

export interface BandHandlers {
  /** 點兩下隊長：選取整組；按住 Shift 加選 */
  onBand(bandId: number, shift: boolean): void;
  /** 點一下任何人（包括隊長）：只選這個人；按住 Shift 加選或取消 */
  onMember(unitId: number, shift: boolean): void;
  /** 把隊員拖到另一組 */
  onAssign(unitId: number, bandId: number): void;
  /** 把隊長連同整組拖到 before 前面；before 是 null 代表最後面 */
  onReorder(bandId: number, before: number | null): void;
  /** 點卡片角落的技能圖示 */
  onSkill(unitId: number): void;
}

/** 生命低於這個比例時，血條改變顏色 */
const LOW_HEALTH = 0.35;
/** 受到攻擊後，卡片下方閃紅多久（毫秒）；只是畫面【暫定】 */
const FLASH_MS = 900;

const SVG = 'http://www.w3.org/2000/svg';

/** 用基本線條畫的小圖示：交戰是兩把交叉的劍，涉水是兩道波浪 */
function icon(kind: 'fight' | 'wade'): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('class', `card-icon icon-${kind}`);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute(
    'd',
    kind === 'fight' ? 'M2 2 L10 10 M10 2 L2 10 M1 7 L5 11 M11 7 L7 11' : 'M1 4.5 Q3 2.5 6 4.5 T11 4.5 M1 8.5 Q3 6.5 6 8.5 T11 8.5',
  );
  svg.append(path);
  const title = document.createElementNS(SVG, 'title');
  title.textContent = kind === 'fight' ? TEXT.bands.fighting : TEXT.bands.wading;
  svg.append(title);
  return svg;
}

/** 卡片左側的技能圖示：星形，冷卻時有扇形遮罩 */
function skillIcon(): HTMLElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M8 1.5 L9.8 6 L14.5 6.2 L10.8 9.2 L12.1 14 L8 11.3 L3.9 14 L5.2 9.2 L1.5 6.2 L6.2 6 Z');
  svg.append(path);
  const e = el('span', 'card-skill');
  e.setAttribute('role', 'button');
  e.append(svg);
  return e;
}

/** 一張直式單位卡：上方是血條，下方是狀態圖示 */
class StripCard {
  readonly root = el('div', 'strip-slot');
  readonly card: HTMLButtonElement;
  private readonly fill = el('span', 'card-health-fill');
  private readonly fight = icon('fight');
  private readonly wade = icon('wade');
  private readonly tagRow = el('span', 'card-tags');
  /** 技能圖示；沒有技能的人沒有 */
  readonly skill: HTMLElement | null;
  private tagKey = '';
  private struck: number;
  private flashUntil = 0;
  /** 滑鼠停在卡片上時，在名字和生命下面顯示的操作說明 */
  hint = '';

  constructor(
    readonly info: BandCard,
    band: { readonly id: number; readonly number: number } | null,
  ) {
    // 有立繪時不寫名稱（設計師在 2026-12-06 要求）；組號畫在分組下方的色條上
    const parts: HTMLElement[] = [el('span', 'card-health', this.fill)];
    if (!info.portrait) parts.push(el('span', 'card-kind', info.short ?? TEXT.kindShort[info.kind]));
    parts.push(el('span', 'card-alert'));
    // 左上角的兵種圖示；英雄用自己的（設計師在 2026-12-07 要求）
    parts.push(el('span', 'card-badge', kindBadge(info.kind, info.hero)));
    this.card = el('button', info.captain ? 'band-card captain' : 'band-card', ...parts);
    this.card.type = 'button';
    this.card.dataset.unit = String(info.id);
    if (info.portrait) {
      this.card.classList.add('has-portrait');
      this.card.style.backgroundImage = `url("${info.portrait}")`;
    }
    if (band) this.root.style.setProperty('--band', bandColor(band.number));
    this.struck = info.struck;
    const icons = el('span', 'card-icons');
    icons.append(this.fight, this.wade);
    this.card.append(this.tagRow);
    this.skill = info.skill ? skillIcon() : null;
    if (this.skill) this.card.append(this.skill);
    this.root.append(this.card, icons);
  }

  /** 卡片下緣的標籤圖示：只有直接改變傷害或命中的標籤；被壓制的變灰，滑鼠停上去說明幾秒後恢復 */
  private showTags(tags: readonly TagChip[]): void {
    const shown = tags.filter((t): t is TagChip & { readonly id: OutputTag } => isOutputTag(t.id));
    const key = shown.map((t) => `${t.id}${t.suppressed ? Math.ceil(t.seconds) : ''}`).join(',');
    if (key === this.tagKey) return;
    this.tagKey = key;
    this.tagRow.replaceChildren(...shown.map(tagIcon));
  }

  refresh(c: BandCard, now: number): void {
    const ratio = c.maxHp > 0 ? c.hp / c.maxHp : 0;
    this.fill.style.width = `${Math.round(ratio * 100)}%`;
    this.fill.classList.toggle('low', ratio < LOW_HEALTH);
    this.card.classList.toggle('selected', c.selected);
    if (c.struck > this.struck) this.flashUntil = now + FLASH_MS;
    this.struck = c.struck;
    this.card.classList.toggle('struck', now < this.flashUntil);
    this.fight.style.visibility = c.fighting ? 'visible' : 'hidden';
    this.wade.style.visibility = c.mired ? 'visible' : 'hidden';
    this.showTags(c.tags);
    if (this.skill && c.skill) {
      const s = c.skill;
      // 冷卻中用暗色扇形蓋住還沒恢復的部分；效果中外圈發亮
      const left = s.active > 0 || s.total <= 0 ? 0 : Math.min(1, s.cooldown / s.total);
      this.skill.style.setProperty('--cool', `${Math.round(left * 360)}deg`);
      this.skill.classList.toggle('active', s.active > 0);
      this.skill.classList.toggle('cooling', s.active <= 0 && s.cooldown > 0);
      const tip = TEXT.skillLabel(s.name, s.cooldown, s.active) + TEXT.bands.skillHint;
      if (this.skill.title !== tip) this.skill.title = tip;
    }
    const title = TEXT.bands.card(c.name, Math.ceil(c.hp), c.maxHp) + (this.hint ? `
${this.hint}` : '');
    if (this.card.title !== title) {
      this.card.title = title;
      this.card.setAttribute('aria-label', title);
    }
  }
}

/**
 * 單位卡列（SPEC §17.2）：所有隊長和隊員排成一列直式卡片。每名隊長右邊直到下一名隊長之前是他帶的人，
 * 隊長由左到右依序是第 1、2、3… 組。拖曳隊員換組，拖曳隊長整組換位置。
 */
/** 卡片重疊時，每張最多被下一張蓋住多少（像素）；卡片寬 64 px（2026-12-07 放大） */
const MAX_OVERLAP = 34;

export class BandPanel {
  readonly root = el('div', 'band-strip');
  private readonly marker = el('div', 'drop-marker');
  /** 目前畫面的結構；人員、分組或順序改變時才重建 */
  private layout = '';
  private dragging: { readonly id: number; readonly captain: boolean } | null = null;
  private pending: StripDrop | null = null;
  private readonly cards = new Map<number, StripCard>();
  private order: StripBand[] = [];

  constructor(private readonly handlers: BandHandlers) {
    this.root.setAttribute('aria-label', TEXT.bands.label);
    // 面板寬度會隨視窗和旁邊的面板改變，所以看自己的大小，不只看視窗
    new ResizeObserver(() => this.fit()).observe(this.root);
    this.root.addEventListener('dragover', (e) => this.dragOver(e));
    this.root.addEventListener('dragleave', (e) => {
      if (!this.root.contains(e.relatedTarget as Node | null)) this.hideMarker();
    });
    this.root.addEventListener('drop', (e) => {
      e.preventDefault();
      const drag = this.dragging;
      const drop = this.pending;
      this.endDrag();
      if (!drag || !drop) return;
      if (drop.type === 'assign') this.handlers.onAssign(drag.id, drop.bandId);
      else this.handlers.onReorder(this.order.find((b) => b.cards[0] === drag.id)!.id, drop.before);
    });
  }

  update(info: BandPanelInfo): void {
    const layout = JSON.stringify([info.bands.map((b) => [b.id, b.number, b.cards.map((c) => c.id)]), info.routed.map((c) => c.id)]);
    // 拖曳途中不重建，否則拖著的卡片會消失
    if (layout !== this.layout && this.dragging === null) this.build(info, layout);
    const now = performance.now();
    for (const b of info.bands) for (const c of b.cards) this.cards.get(c.id)?.refresh(c, now);
    for (const c of info.routed) this.cards.get(c.id)?.refresh(c, now);
  }

  private build(info: BandPanelInfo, layout: string): void {
    this.layout = layout;
    this.cards.clear();
    this.order = info.bands.map((b) => ({ id: b.id, cards: b.cards.map((c) => c.id) }));
    const groups = info.bands.map((b) => {
      // 卡片排成一列，下方是分組顏色的色條，組號寫在色條中間
      const row = el('div', 'strip-row');
      for (const c of b.cards) row.append(this.card(c, b, true));
      const group = el('div', 'strip-band', row, el('span', 'band-bar', String(b.number)));
      group.style.setProperty('--band', bandColor(b.number));
      return group;
    });
    const routedRow = el('div', 'strip-row', el('span', 'strip-label', TEXT.bands.routed(info.routed.length)));
    for (const c of info.routed) routedRow.append(this.card(c, null, false));
    const routed = el('div', 'strip-band routed', routedRow);
    routed.hidden = info.routed.length === 0;
    this.root.replaceChildren(...groups, routed, this.marker);
    this.hideMarker();
    this.fit();
  }

  /**
   * 卡片太多、超過面板寬度時，讓卡片稍微重疊（設計師在 2026-12-06 要求）；每張最多蓋住 MAX_OVERLAP，
   * 再多才捲動。滑鼠停在卡片上時，那張卡片浮到最上面。
   */
  fit(): void {
    this.root.style.setProperty('--overlap', '0px');
    const extra = this.root.scrollWidth - this.root.clientWidth;
    const joints = this.root.querySelectorAll('.strip-slot + .strip-slot').length;
    if (extra <= 0 || joints === 0) return;
    this.root.style.setProperty('--overlap', `${Math.min(MAX_OVERLAP, Math.ceil(extra / joints))}px`);
  }

  private card(c: BandCard, band: BandInfo | null, live: boolean): HTMLElement {
    const card = new StripCard(c, band);
    const b = card.card;
    b.disabled = !live;
    // 技能圖示自己處理點擊，不當成點卡片
    card.skill?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (live) this.handlers.onSkill(c.id);
    });
    if (live && band) {
      card.hint = c.captain ? TEXT.bands.captainHint(band.number) : TEXT.bands.memberHint;
      b.addEventListener('click', (e) => {
        b.blur();
        // 隊長：點一下只選本人，點兩下選整組（設計師在 2026-12-07 要求）；第二下的 detail 是 2
        if (c.captain && e.detail >= 2) this.handlers.onBand(band.id, e.shiftKey);
        else if (e.detail <= 1) this.handlers.onMember(c.id, e.shiftKey);
      });
      b.draggable = true;
      b.addEventListener('dragstart', (e) => {
        this.dragging = { id: c.id, captain: c.captain };
        e.dataTransfer?.setData('text/plain', String(c.id));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        // 拖隊長時整組一起變淡
        const moving = c.captain ? b.closest('.strip-band') : card.root;
        moving?.classList.add('dragging');
      });
      b.addEventListener('dragend', () => this.endDrag());
    }
    this.cards.set(c.id, card);
    return card.root;
  }

  private dragOver(e: DragEvent): void {
    if (!this.dragging) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    // 依滑鼠的左右位置找插入點：滑鼠在第幾張卡片的中線之後
    const slots = this.order.flatMap((b) => b.cards.map((id) => this.cards.get(id)!.root));
    let slot = 0;
    for (const s of slots) {
      const r = s.getBoundingClientRect();
      if (e.clientX > r.left + r.width / 2) slot++;
    }
    const { drop, slot: at } = dropAt(this.order, this.dragging, slot);
    this.pending = drop;
    this.showMarker(slots, at, drop !== null);
  }

  private showMarker(slots: readonly HTMLElement[], at: number, valid: boolean): void {
    const box = this.root.getBoundingClientRect();
    const before = slots[at - 1]?.getBoundingClientRect();
    const after = slots[at]?.getBoundingClientRect();
    const x = before && after ? (before.right + after.left) / 2 : before ? before.right + 3 : after ? after.left - 3 : box.left;
    this.marker.style.left = `${Math.round(x - box.left + this.root.scrollLeft)}px`;
    this.marker.classList.toggle('invalid', !valid);
    this.marker.hidden = false;
  }

  private hideMarker(): void {
    this.marker.hidden = true;
    this.pending = null;
  }

  private endDrag(): void {
    this.dragging = null;
    this.hideMarker();
    for (const d of this.root.querySelectorAll('.dragging')) d.classList.remove('dragging');
  }
}
