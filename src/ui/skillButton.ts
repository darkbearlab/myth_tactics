import { el } from './dom';
import { TEXT } from './text';

/** 技能按鈕要顯示的狀態（設計師在 2026-12-07 要求放在隊長卡和單位資料上） */
export interface CardSkill {
  readonly name: string;
  /** 還要冷卻幾秒 */
  readonly cooldown: number;
  /** 冷卻總秒數；畫冷卻的扇形用 */
  readonly total: number;
  /** 效果還剩幾秒 */
  readonly active: number;
}

const SVG = 'http://www.w3.org/2000/svg';

/** 方形的技能按鈕：星形，冷卻時有扇形遮罩；className 決定大小和位置 */
export function skillButton(className: string): HTMLElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M8 1.5 L9.8 6 L14.5 6.2 L10.8 9.2 L12.1 14 L8 11.3 L3.9 14 L5.2 9.2 L1.5 6.2 L6.2 6 Z');
  svg.append(path);
  const e = el('span', `skill-button ${className}`);
  e.setAttribute('role', 'button');
  e.append(svg);
  return e;
}

/** 更新冷卻扇形、效果中的亮框和滑鼠提示 */
export function showSkill(e: HTMLElement, s: CardSkill): void {
  // 冷卻中用暗色扇形蓋住還沒恢復的部分；效果中外框發亮
  const left = s.active > 0 || s.total <= 0 ? 0 : Math.min(1, s.cooldown / s.total);
  e.style.setProperty('--cool', `${Math.round(left * 360)}deg`);
  e.classList.toggle('active', s.active > 0);
  e.classList.toggle('cooling', s.active <= 0 && s.cooldown > 0);
  const tip = TEXT.skillLabel(s.name, s.cooldown, s.active) + TEXT.bands.skillHint;
  if (e.title !== tip) e.title = tip;
}
