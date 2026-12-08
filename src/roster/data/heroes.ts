import type { SkillId } from '../../sim/data/skills';
import type { UnitDef, UnitKind } from '../../sim/data/units';
import { UNIT_DEFS } from '../../sim/data/units';

/**
 * 英雄（設計師在 2026-12-06 同意；SPEC §19）。全部是【暫定】佔位值。
 * 生命在 2026-12-06 和所有兵種一起加倍。
 * 英雄是獨一無二的人：captain 只當隊長，數值另外定，不再乘上隊長加成；
 * companion 是獨立的同行者，自己一組、不收隊員、不會潰散。
 * 名稱放在介面層（src/ui/text.ts），這裡只放代號和數值。
 */
export type HeroId =
  | 'champion'
  | 'herbalist'
  | 'maiden'
  | 'witness'
  | 'pure'
  | 'sun'
  | 'hunter'
  | 'elder'
  | 'hothead'
  | 'steward'
  | 'youth'
  | 'sail';

export interface HeroDef {
  readonly id: HeroId;
  /** 外觀和動作沿用的兵種 */
  readonly kind: UnitKind;
  readonly role: 'captain' | 'companion';
  readonly skill: SkillId;
  readonly def: UnitDef;
  /**
   * 有名字的隨行人員（設計師在 2026-12-07 決定）：寫成「稱號 名字」，和小兵一樣由永久編號算出。
   * 騎士和關鍵人物（例如湖的化身）沒有名字，只寫稱號。
   */
  readonly named?: true;
}

const skirmisher = UNIT_DEFS.skirmisher;
const greatsword = UNIT_DEFS.greatsword;
const guard = UNIT_DEFS.guard;
const polearm = UNIT_DEFS.polearm;
const archer = UNIT_DEFS.archer;
const archerShot = archer.ranged!;

export const HEROES: Readonly<Record<HeroId, HeroDef>> = {
  /** 首席騎士：輕裝、出手極快、每一刀都讓對方失衡；身邊只有一名敵人時幾乎不會輸 */
  champion: {
    id: 'champion',
    kind: 'skirmisher',
    role: 'captain',
    skill: 'challenge',
    def: {
      ...skirmisher,
      tags: ['evade', 'duelist'],
      maxHp: 520,
      defense: 0.25,
      speed: 3.8,
      melee: { ...skirmisher.melee, accuracy: 1, damage: [16, 22], windup: 0.25, recovery: 0.35, stagger: 1.5 },
      poise: 3,
    },
  },
  // ───── 其他騎士（設計師在 2026-12-06 同意提案；SPEC §19.8）【暫定】 ─────
  /** 斷手騎士：活下來見證一切的人；他還站著，潰散的人就會往其他隊長那裡靠 */
  witness: {
    id: 'witness',
    kind: 'greatsword',
    role: 'captain',
    skill: 'oath',
    def: { ...greatsword, tags: ['witness'], maxHp: 600, defense: 0.25, poise: 3.5 },
  },
  /** 潔身騎士：盾和信仰；打怪物特別痛，技能把身邊的怪物震開 */
  pure: {
    id: 'pure',
    kind: 'guard',
    role: 'captain',
    skill: 'radiance',
    def: { ...guard, maxHp: 660, defense: 0.25, melee: { ...guard.melee, damage: [18, 24], tags: ['holy'] }, poise: 4 },
  },
  /** 日盛騎士：清晨最強，越到後面越弱；技能讓下一劍特別重 */
  sun: {
    id: 'sun',
    kind: 'greatsword',
    role: 'captain',
    skill: 'cleave',
    def: { ...greatsword, tags: ['sunrise'], maxHp: 600, defense: 0.2, poise: 3.5 },
  },
  /** 獵人騎士：射程很長的單體狙擊；站穩一秒後箭不會偏 */
  hunter: {
    id: 'hunter',
    kind: 'archer',
    role: 'captain',
    skill: 'trueShot',
    def: {
      ...archer,
      tags: ['steadyAim'],
      sight: 32,
      maxHp: 400,
      defense: 0.15,
      ranged: {
        ...archerShot,
        speed: 22,
        spread: archerShot.spread * 0.4,
        damage: [archerShot.damage[0] * 2, archerShot.damage[1] * 2],
        windup: 2,
        recovery: 1.5,
        stagger: 1,
      },
      poise: 3,
    },
  },
  /** 老騎士：老派的指揮官；號令傳得更遠，技能把附近散掉的人收回來 */
  elder: {
    id: 'elder',
    kind: 'polearm',
    role: 'captain',
    skill: 'rally',
    def: { ...polearm, tags: ['brace', 'herald'], maxHp: 520, defense: 0.2, poise: 3.5 },
  },
  /** 暴烈騎士：受傷越重打得越狠；技能讓他更快更狠，但也更容易受傷 */
  hothead: {
    id: 'hothead',
    kind: 'greatsword',
    role: 'captain',
    skill: 'rage',
    def: { ...greatsword, tags: ['bloodRage'], maxHp: 560, defense: 0.1, poise: 3 },
  },
  /** 屠夫騎士：最耐打的人；技能讓身邊的敵人都來打他 */
  steward: {
    id: 'steward',
    kind: 'polearm',
    role: 'captain',
    skill: 'taunt',
    def: { ...polearm, tags: [], maxHp: 680, defense: 0.2, poise: 4 },
  },
  /** 林中騎士：跑得快、會丟標槍；技能連續投擲 */
  youth: {
    id: 'youth',
    kind: 'skirmisher',
    role: 'captain',
    skill: 'volley',
    def: {
      ...skirmisher,
      evade: { ...skirmisher.evade!, projectile: 0.5 },
      maxHp: 440,
      defense: 0.15,
      speed: 4,
      ranged: { speed: 14, launchHeight: 1.6, spread: 0.04, damage: [20, 28], windup: 0.6, recovery: 1.2, minRange: 2, stagger: 1, ammo: 6 },
      poise: 3,
    },
  },
  /** 湖的化身：我方唯一的魔法；範圍攻擊和削弱敵人，但很脆、出手很慢 */
  maiden: { id: 'maiden', kind: 'maiden', role: 'companion', skill: 'flood', def: UNIT_DEFS.maiden },
  /**
   * 白帆之槍（伊索德，設計師在 2026-12-07 決定）：獨行的長矛手，和獵人騎士一起加入（SPEC §23.8）。
   * 數值都是佔位【暫定】：長柄手的底子，比較耐打、跑得比較快；技能「白帆」是比較弱的奮戰，期間吸血、分一半給獵人騎士
   */
  sail: {
    id: 'sail',
    kind: 'polearm',
    role: 'companion',
    skill: 'sail',
    def: { ...polearm, maxHp: 440, defense: 0.15, speed: 3.3, poise: 3 },
  },
  /** 草藥婦：平民，幾乎不能打；會慢慢包紮受傷的我方 */
  herbalist: {
    id: 'herbalist',
    kind: 'herbalist',
    role: 'companion',
    skill: 'bandage',
    def: UNIT_DEFS.herbalist,
    named: true,
  },
};

export const HERO_IDS = Object.keys(HEROES) as HeroId[];

/** 草藥婦的被動「搶救」：每場勝利後，最多救回幾名陣亡的人（重傷但活下來）【暫定】 */
export const RESCUE_PER_BATTLE = 1;
