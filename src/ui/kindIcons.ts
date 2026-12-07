import type { UnitKind } from '../sim/data/units';
import type { HeroId } from '../roster/data/heroes';
import { TEXT } from './text';

/**
 * 單位卡和單位資料面板上的兵種圖示（設計師在 2026-12-07 要求）。
 * 一般兵種用圓形徽章，裡面畫兵種的武器或特徵；英雄（騎士、草藥婦、湖的化身）各有自己的圖示，畫在盾形徽章裡。
 * 都是 16×16 的簡單線條，程式產生，不用外部素材；造型【暫定】。
 */
const KIND_PATHS: Record<UnitKind, string> = {
  // 盾衛：鳶形盾
  guard: 'M3 2.5 L13 2.5 L13 7 Q13 11.5 8 14 Q3 11.5 3 7 Z M8 2.5 L8 14',
  // 長柄手：長柄斧
  polearm: 'M4 14.5 L12 2 M9.2 3 Q12.5 3.5 13 7 L10.4 5.6 M10.4 5.6 L9.2 3',
  // 輕裝手：兩支標槍
  skirmisher: 'M2.5 13.5 L12 4 M12 4 L13.5 2.5 L11 3 M5 14 L13.5 5.5 M13.5 5.5 L14 3.5 L12.5 4.5',
  // 爆破兵：有引信的炸藥包
  sapper: 'M3.5 7 L12.5 7 L12.5 14 L3.5 14 Z M3.5 10.5 L12.5 10.5 M8 7 Q8 4 10.5 3.5 M11.5 2 L12 3 M13 3.5 L12 4',
  // 擲彈兵：燃燒的火罐
  grenadier: 'M5 7 Q3 9 3.5 11.5 Q4.5 14.5 8 14.5 Q11.5 14.5 12.5 11.5 Q13 9 11 7 Z M6 5 L10 5 L11 7 L5 7 Z M8 5 Q6.5 3.5 8 1.5 Q9.5 3.5 8 5',
  // 弓手：拉開的弓和箭
  archer: 'M5 1.5 Q14 8 5 14.5 M5 1.5 L5 14.5 M2 8 L13.5 8 M13.5 8 L11.5 6.5 M13.5 8 L11.5 9.5',
  // 大劍士：雙手大劍
  greatsword: 'M8 1 L8 11 M6.8 2.5 L8 1 L9.2 2.5 L9.2 11 L6.8 11 Z M4 11 L12 11 M8 11 L8 15',
  // 民兵：草叉
  militia: 'M8 6 L8 15 M4.5 2 L4.5 6 Q8 8 11.5 6 L11.5 2 M8 2 L8 6',
  // 巨人：大棒
  giant: 'M3 14 L9 6 M8 3.5 Q12 1.5 13.5 4 Q14.5 7 11 9 Q9 9 8 7.5 Q7 5.5 8 3.5 Z',
  // 草藥婦：葉子
  herbalist: 'M3 13 Q3 3 13 3 Q13 13 3 13 Z M3 13 L10 6',
  // 湖的化身：兩道水波
  maiden: 'M2 6 Q5 3.5 8 6 T14 6 M2 10.5 Q5 8 8 10.5 T14 10.5',
  // 雜兵：三道爪痕
  grunt: 'M4 2.5 Q2.5 8 4.5 13.5 M8 1.5 Q6.5 8 8.5 14.5 M12 2.5 Q10.5 8 12.5 13.5',
  // 壯漢：拳頭
  hulk: 'M3.5 6 Q3.5 3.5 6 3.5 L11 3.5 Q13 3.5 13 6 L13 11 Q13 14 10 14 L6 14 Q3.5 14 3.5 11 Z M3.5 7.5 L13 7.5 M6.5 3.5 L6.5 7.5 M9.5 3.5 L9.5 7.5',
  // 疾行者：往前的三道箭頭
  runner: 'M2 3 L6 8 L2 13 M6.5 3 L10.5 8 L6.5 13 M11 3 L15 8 L11 13',
  // 撲倒者：一排獠牙
  pouncer: 'M2 4 L14 4 M3 4 L5 10 L7 4 M9 4 L11 10 L13 4 M2 12.5 L14 12.5',
};

/** 英雄各自的圖示，畫在盾形徽章裡 */
const HERO_PATHS: Record<HeroId, string> = {
  // 首席騎士：直立的劍
  champion: 'M8 2 L8 11 M5 8.5 L11 8.5 M8 11 L8 14',
  // 草藥婦：葉子
  herbalist: KIND_PATHS.herbalist,
  // 湖的化身：水波
  maiden: KIND_PATHS.maiden,
  // 斷手騎士：張開的手
  witness: 'M5 14 L5 8 M5 8 L5 4 M7.3 8 L7.3 3 M9.6 8 L9.6 3.5 M11.8 9 L11.8 5 M5 14 Q11.8 14 11.8 9 M5 8 L3 6.5',
  // 潔身騎士：聖杯
  pure: 'M4.5 3 L11.5 3 Q11.5 8 8 8.5 Q4.5 8 4.5 3 Z M8 8.5 L8 12 M5 13.5 L11 13.5 L10 12 L6 12 Z',
  // 日盛騎士：太陽
  sun: 'M10.5 8 A2.5 2.5 0 1 1 5.5 8 A2.5 2.5 0 1 1 10.5 8 M8 1.5 L8 3.5 M8 12.5 L8 14.5 M1.5 8 L3.5 8 M12.5 8 L14.5 8 M3.4 3.4 L4.8 4.8 M11.2 11.2 L12.6 12.6 M3.4 12.6 L4.8 11.2 M11.2 4.8 L12.6 3.4',
  // 獵人騎士：號角
  hunter: 'M2.5 5 Q9 4 13.5 11 L11.5 12.5 Q8 8 3 8 Z M3.5 5 L3.5 8 M5 4.8 Q6 2.5 9 3',
  // 老騎士：塔樓
  elder: 'M4 14 L4 5 L12 5 L12 14 Z M4 5 L4 2.5 L6 2.5 L6 5 M7 5 L7 2.5 L9 2.5 L9 5 M10 5 L10 2.5 L12 2.5 L12 5 M7 14 L7 10.5 Q8 9 9 10.5 L9 14',
  // 暴烈騎士：火焰
  hothead: 'M8 14.5 Q3 13.5 3.5 9 Q4 6 6 4.5 Q6 7 7.5 7.5 Q7 4 9.5 1.5 Q10 5 12 7 Q13.5 9 12.5 11.5 Q11.5 14 8 14.5 Z',
  // 屠夫騎士：鑰匙
  steward: 'M7 5 A2.8 2.8 0 1 1 1.4 5 A2.8 2.8 0 1 1 7 5 M7 5 L14.5 5 M12 5 L12 8 M14.5 5 L14.5 8',
  // 林中騎士：橡樹
  // 白帆之槍：一支矛上掛著帆
  sail: 'M8 14.5 L8 3.5 M8 1.5 L6.8 3.5 L9.2 3.5 Z M8.5 4.5 Q13 7 13.5 11 L8.5 11',
  youth: 'M8 14.5 L8 9 M8 9 Q3 10 2.5 6.5 Q2.5 3 5.5 3 Q6 1 8 1.5 Q10 1 10.5 3 Q13.5 3 13.5 6.5 Q13 10 8 9 Z',
};

const SVG = 'http://www.w3.org/2000/svg';

/** 兵種或英雄的圖示徽章；hero 有值時用英雄自己的圖示和盾形底 */
export function kindBadge(kind: UnitKind, hero?: string, team: 'player' | 'enemy' = 'player'): SVGSVGElement {
  const isHero = hero !== undefined && hero in HERO_PATHS;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', `kind-badge ${isHero ? 'hero' : 'troop'} ${team}`);
  const back = document.createElementNS(SVG, 'path');
  back.setAttribute('class', 'badge-back');
  // 一般兵種是圓形，英雄是盾形
  back.setAttribute('d', isHero ? 'M2 1.5 L18 1.5 L18 9 Q18 15.5 10 19 Q2 15.5 2 9 Z' : 'M19 10 A9 9 0 1 1 1 10 A9 9 0 1 1 19 10 Z');
  const mark = document.createElementNS(SVG, 'path');
  mark.setAttribute('class', 'badge-mark');
  mark.setAttribute('d', isHero ? HERO_PATHS[hero as HeroId] : KIND_PATHS[kind]);
  mark.setAttribute('transform', isHero ? 'translate(3.2 1.6) scale(0.85)' : 'translate(2.8 2.8) scale(0.9)');
  const title = document.createElementNS(SVG, 'title');
  title.textContent = isHero ? TEXT.heroes[hero as HeroId] : TEXT.kinds[kind];
  svg.append(title, back, mark);
  return svg;
}

/** 測試用：每個兵種和英雄都有圖示 */
export const iconKeys = (): { kinds: readonly string[]; heroes: readonly string[] } => ({ kinds: Object.keys(KIND_PATHS), heroes: Object.keys(HERO_PATHS) });
