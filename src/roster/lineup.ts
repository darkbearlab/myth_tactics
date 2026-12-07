import type { Purse } from './data/campaign';
import type { HeroId } from './data/heroes';
import { HERO_IDS, HEROES } from './data/heroes';
import { LINEUP } from './data/lineup';
import type { UnitKind } from '../sim/data/units';
import type { Warband } from './warband';
import { everyone, hire, newWarband } from './warband';

/** 測試陣容的規則（SPEC §24.2）：和戰役的隊伍同一種資料，只是錢和可以買的東西不同 */

/** 新的測試陣容：戰役開局的隊伍（首席騎士帶 4 個人），加上測試用的錢 */
export const newLineup = (): Warband => ({ ...newWarband(), purse: LINEUP.purse });

/** 請一名英雄要花的聲望 */
export const heroPrice = (hero: HeroId): Purse => ({ gold: 0, renown: HEROES[hero].role === 'captain' ? LINEUP.knightRenown : LINEUP.companionRenown });

/** 還沒在隊伍裡的英雄（依資料順序） */
export const heroesForHire = (w: Warband): HeroId[] => {
  const have = new Set(everyone(w).flatMap((s) => (s.hero ? [s.hero] : [])));
  return HERO_IDS.filter((h) => !have.has(h));
};

/** 買一名小兵，放進預備隊；不是酒館賣的兵種或錢不夠時是 null */
export function hireSoldier(w: Warband, kind: UnitKind): Warband | null {
  const offer = LINEUP.soldiers.find((o) => o.kind === kind);
  return offer ? hire(w, { kind }, { gold: offer.gold, renown: 0 }) : null;
}

/** 請一名英雄：騎士進預備隊，隨行人員進同行者；已經在隊伍裡或聲望不夠時是 null */
export function hireHero(w: Warband, hero: HeroId): Warband | null {
  if (!heroesForHire(w).includes(hero)) return null;
  return hire(w, { kind: HEROES[hero].kind, hero }, heroPrice(hero));
}

/** 上場的人數：分組裡的人和同行者 */
export const fieldedCount = (w: Warband): number => w.bands.reduce((n, b) => n + 1 + b.members.length, 0) + w.companions.length;
