import type { BattleView } from '../sim/battle';
import type { Vec2 } from '../sim/math';
import type { UnitView } from '../sim/unit';
import { el } from './dom';
import { actionBar } from '../view/actionBar';

/** 分組的顏色，依畫面上的組號循環使用；頭頂標記和單位卡列共用 */
export const BAND_COLORS = ['#5fd3ff', '#ffb347', '#c08bff', '#8ee07a'] as const;

export const bandColor = (band: number): string => BAND_COLORS[(band - 1) % BAND_COLORS.length]!;

/** 生命高於 good 是綠色，高於 hurt 是黃色，其他是紅色 */
const HEALTH = { good: 0.6, hurt: 0.3 } as const;
const HEALTH_COLORS = { good: '#7fd18a', hurt: '#ffd24a', danger: '#ff6b5b' } as const;

/** 標記在頭頂上方多高（像素） */
const LIFT = 10;

function healthColor(ratio: number): string {
  if (ratio > HEALTH.good) return HEALTH_COLORS.good;
  if (ratio > HEALTH.hurt) return HEALTH_COLORS.hurt;
  return HEALTH_COLORS.danger;
}

/** 一個人的頭頂標記；結構建立後只更新樣式 */
class Tag {
  readonly root = el('div', 'unit-tag');
  private readonly badge = el('span', 'tag-band');
  private readonly bar = el('span', 'tag-bar');
  private readonly fill = el('span');
  private readonly diamond = el('span', 'tag-diamond');
  /** 互動的進度（SPEC §22） */
  private readonly task = el('span', 'tag-task');
  private readonly taskFill = el('span');
  /** 動作條（SPEC §7.6）：準備、恢復、踉蹌和倒地；互動中改顯示互動的進度 */
  private readonly act = el('span', 'tag-act');
  private readonly actFill = el('span');
  private actClass = '';
  /** 英雄（隊長和同行者）的動作條緊貼在血條下面 */
  private readonly health = el('span', 'tag-health');
  private readonly hero: boolean;

  constructor(captain: boolean) {
    this.bar.append(this.fill);
    this.task.append(this.taskFill);
    this.act.append(this.actFill);
    this.root.classList.toggle('captain', captain);
    this.hero = captain;
    if (captain) this.health.append(this.bar, this.act);
    // 隊長顯示血條；隊員只顯示菱形，顏色表示目前的健康狀態
    this.root.append(this.badge, captain ? this.health : this.diamond, this.task);
    if (!captain) this.root.append(this.act);
  }

  /** soldierBars：小兵也顯示動作條（設定，預設關閉） */
  update(u: UnitView, head: Vec2, number: number | null, tick: number, soldierBars: boolean): void {
    const ratio = Math.max(0, u.hp / u.def.maxHp);
    const color = healthColor(ratio);
    // 潰散的人已經不屬於任何分組，只留下菱形
    this.badge.hidden = number === null;
    if (number !== null) {
      const text = String(number);
      if (this.badge.textContent !== text) this.badge.textContent = text;
      this.badge.style.background = bandColor(number);
    }
    this.fill.style.width = `${Math.round(ratio * 100)}%`;
    this.fill.style.background = color;
    this.diamond.style.background = color;
    const t = u.task;
    this.task.hidden = !t || t.ticksLeft === null;
    if (t && t.ticksLeft !== null) this.taskFill.style.width = `${Math.round((1 - t.ticksLeft / t.total) * 100)}%`;
    const bar = this.task.hidden && (this.hero || soldierBars) ? actionBar(u, tick) : null;
    this.act.hidden = bar === null;
    if (bar) {
      const cls = `tag-act ${bar.kind}${bar.flash ? ' flash' : ''}`;
      if (cls !== this.actClass) {
        this.actClass = cls;
        this.act.className = cls;
      }
      this.actFill.style.width = `${Math.round(bar.fill * 100)}%`;
    }
    this.root.style.transform = `translate(${Math.round(head.x)}px, ${Math.round(head.y - LIFT)}px) translate(-50%, -100%)`;
  }
}

/**
 * 頭頂標記（SPEC §17.2）：最左邊是分組編號，隊長接著血條，隊員接著表示健康狀態的菱形。
 * 只顯示我方有分組或潰散的人；一般關卡沒有分組，所以不顯示。
 */
export class UnitTags {
  readonly root = el('div', 'unit-tags');
  private readonly tags = new Map<number, Tag>();

  /** numberOf：分組在畫面上的組號（單位卡列由左到右的位置） */
  /** 小兵也顯示動作條（設定，預設關閉，SPEC §7.6）；英雄一律顯示 */
  soldierBars = false;

  update(view: BattleView, screen: readonly { readonly id: number; readonly head: Vec2 }[], numberOf: (band: number) => number | null): void {
    const seen = new Set<number>();
    for (const s of screen) {
      const u = view.unit(s.id);
      if (!u || u.team !== 'player' || (u.band === null && !u.routed)) continue;
      seen.add(u.id);
      let tag = this.tags.get(u.id);
      if (!tag) {
        tag = new Tag(u.captain);
        this.tags.set(u.id, tag);
        this.root.append(tag.root);
      }
      tag.update(u, s.head, u.band === null ? null : numberOf(u.band), view.tick, this.soldierBars);
    }
    for (const [id, tag] of this.tags) {
      if (seen.has(id)) continue;
      tag.root.remove();
      this.tags.delete(id);
    }
  }

  /** 換場景時清除，同一個編號可能代表不同的人 */
  clear(): void {
    this.tags.clear();
    this.root.replaceChildren();
  }
}
