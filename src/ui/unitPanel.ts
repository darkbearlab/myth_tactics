import type { UnitKind } from '../sim/data/units';
import { el } from './dom';
import { kindBadge } from './kindIcons';
import type { CardSkill } from './skillButton';
import { showSkill, skillButton } from './skillButton';
import { TEXT } from './text';

/** 單位資料面板顯示的一個人（設計師在 2026-12-07 要求） */
export interface UnitPanelInfo {
  readonly id: number;
  readonly team: 'player' | 'enemy';
  readonly kind: UnitKind;
  readonly hero?: string;
  readonly name: string;
  readonly captain: boolean;
  readonly portrait: string | null;
  readonly hp: number;
  readonly maxHp: number;
  /** 生命、數值、標籤和效果，一行一項；不含名字 */
  readonly lines: readonly string[];
  /** 我方有技能的人才有；標題右邊顯示技能按鈕 */
  readonly skill?: CardSkill;
}

const LOW_HEALTH = 0.35;

/**
 * 面板右側上方的單位資料（設計師在 2026-12-07 要求）：點選我方或敵方的人時出現，
 * 顯示立繪、兵種圖示、名字、生命、數值、標籤和效果。只讀資料，不能操作。
 */
export class UnitPanel {
  readonly root = el('section', 'unit-panel');
  private readonly portrait = el('div', 'unit-panel-portrait');
  private readonly badge = el('span', 'unit-panel-badge');
  private readonly name = el('strong', 'unit-panel-name');
  private readonly sub = el('span', 'unit-panel-sub');
  private readonly hpFill = el('span', 'card-health-fill');
  private readonly lines = el('div', 'unit-panel-lines');
  private readonly skill = skillButton('panel-skill');
  private key = '';
  private shownId: number | null = null;

  constructor(onSkill: (unitId: number) => void) {
    this.root.setAttribute('aria-label', TEXT.unitPanel.label);
    this.skill.addEventListener('click', () => {
      if (this.shownId !== null) onSkill(this.shownId);
    });
    const head = el('div', 'unit-panel-head', this.badge, el('div', 'unit-panel-title', this.name, this.sub), this.skill);
    const hp = el('div', 'unit-panel-bar', el('span', 'card-health', this.hpFill));
    this.root.append(this.portrait, el('div', 'unit-panel-body', head, hp, this.lines));
    this.root.hidden = true;
  }

  update(info: UnitPanelInfo | null): void {
    this.root.hidden = info === null;
    this.shownId = info?.id ?? null;
    if (!info) {
      this.key = '';
      return;
    }
    this.skill.hidden = !info.skill;
    if (info.skill) showSkill(this.skill, info.skill);
    // 換人時才重畫立繪和圖示
    const who = `${info.id}:${info.kind}:${info.hero ?? ''}`;
    if (who !== this.key) {
      this.key = who;
      this.root.classList.toggle('enemy', info.team === 'enemy');
      this.portrait.style.backgroundImage = info.portrait ? `url("${info.portrait}")` : '';
      this.portrait.classList.toggle('empty', !info.portrait);
      this.portrait.textContent = info.portrait ? '' : TEXT.kindShort[info.kind];
      this.badge.replaceChildren(kindBadge(info.kind, info.hero, info.team));
    }
    const ratio = info.maxHp > 0 ? Math.max(0, info.hp) / info.maxHp : 0;
    setText(this.name, info.name);
    // 騎士（英雄）不寫沿用的兵種（設計師在 2026-12-09 要求）
    const kind = info.hero || info.name === TEXT.kinds[info.kind] ? '' : TEXT.kinds[info.kind];
    setText(this.sub, TEXT.unitPanel.sub(kind, info.team === 'player', info.captain));
    this.hpFill.style.width = `${Math.round(ratio * 100)}%`;
    this.hpFill.classList.toggle('low', ratio < LOW_HEALTH);
    const linesKey = info.lines.join('\n');
    if (this.lines.dataset.key !== linesKey) {
      this.lines.dataset.key = linesKey;
      this.lines.replaceChildren(...info.lines.map((l) => el('div', '', l)));
    }
  }
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}
