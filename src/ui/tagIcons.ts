import type { TagId } from '../sim/data/tags';
import { TEXT } from './text';
import type { TagChip } from './unitInfo';

/**
 * 單位卡下緣的標籤小圖示（設計師在 2026-12-06 要求）。只畫直接改變傷害或命中的標籤；
 * 其他標籤（盾牌、閃躲、推擠……）不放在卡片上，游標停在人身上時仍會列出。
 * 圖示是 12×12 的簡單線條，和交戰、涉水圖示同一種畫法。
 */
const ICON_PATHS = {
  // 反大型：長矛頭
  antiLarge: 'M6 1 L8.5 5 L6 6.5 L3.5 5 Z M6 6.5 L6 11',
  // 破陣：盾牌加一道裂痕
  breach: 'M2 2 L10 2 L10 6 Q10 9.5 6 11 Q2 9.5 2 6 Z M6.5 2 L5 5 L7 6.5 L5.5 10',
  // 聖：十字
  holy: 'M6 1 L6 11 M2.5 4.5 L9.5 4.5',
  // 迎擊：斜立在地上的長矛
  brace: 'M1.5 11 L10.5 11 M3 11 L10 2.5 M10 2.5 L7.5 3.2 M10 2.5 L9.3 5',
  // 單挑：一把直立的劍
  duelist: 'M6 1 L6 8.5 M3.5 8.5 L8.5 8.5 M6 8.5 L6 11',
  // 日盛：地平線上的半個太陽
  sunrise: 'M1 9 L11 9 M3 9 A3 3 0 0 1 9 9 M6 2 L6 3.5 M2 4 L3 5 M10 4 L9 5',
  // 血怒：血滴
  bloodRage: 'M6 1.5 Q9.5 6 9.5 8 A3.5 3.5 0 0 1 2.5 8 Q2.5 6 6 1.5 Z',
  // 屏息：準星
  steadyAim: 'M6 1 L6 4 M6 8 L6 11 M1 6 L4 6 M8 6 L11 6 M8.5 6 A2.5 2.5 0 1 1 3.5 6 A2.5 2.5 0 1 1 8.5 6',
} as const satisfies Partial<Record<TagId, string>>;

export type OutputTag = keyof typeof ICON_PATHS;

export const isOutputTag = (id: TagId): id is OutputTag => id in ICON_PATHS;

const SVG = 'http://www.w3.org/2000/svg';

/** 一個標籤的小圖示；被壓制時變灰並畫一道斜線 */
export function tagIcon(chip: TagChip & { readonly id: OutputTag }): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('class', chip.suppressed ? `tag-icon tag-${chip.id} off` : `tag-icon tag-${chip.id}`);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICON_PATHS[chip.id]);
  svg.append(path);
  if (chip.suppressed) {
    const cross = document.createElementNS(SVG, 'path');
    cross.setAttribute('d', 'M1 11 L11 1');
    cross.setAttribute('class', 'tag-off');
    svg.append(cross);
  }
  const title = document.createElementNS(SVG, 'title');
  title.textContent = chip.suppressed ? TEXT.tagInfo.chipHint(TEXT.tags[chip.id], chip.seconds) : TEXT.tags[chip.id];
  svg.append(title);
  return svg;
}
