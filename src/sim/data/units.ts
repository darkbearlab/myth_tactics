import type { ZoneKind } from './zones';
import type { RoutTendency } from './bands';
import type { TagId } from './tags';
/** 單位資料（SPEC §4）。敵我共用；全部是【暫定】佔位值。 */
export type Team = 'player' | 'enemy';
export type UnitKind =
  | 'giant'
  | 'guard'
  | 'polearm'
  | 'skirmisher'
  | 'sapper'
  | 'grenadier'
  | 'archer'
  // 大劍士（SPEC §7.8）：破陣
  | 'greatsword'
  // 民兵（設計師在 2026-12-06 要求）：戰役的補救措施，最便宜、數值最差
  | 'militia'
  | 'herbalist'
  | 'maiden'
  // 基礎怪和撲倒者（SPEC §4.4）
  | 'grunt'
  | 'hulk'
  | 'runner'
  | 'pouncer';

/** 爆炸範圍；中心受到全額傷害，越往外越低 */
export interface BlastDef {
  /** 爆炸帶著的標籤（SPEC §7.8） */
  readonly tags?: readonly TagId[];
  /** 從爆炸中心到身體邊緣的最大距離（公尺） */
  readonly radius: number;
  /** 最外圍的傷害比例（0～1） */
  readonly edge: number;
  /** 炸到人時累積的失衡值（見 UnitDef.poise） */
  readonly stagger: number;
  /** 爆炸後留下的暫時地面效果（SPEC §20），例如火罐燒起來的地面 */
  readonly leaves?: { readonly kind: ZoneKind; readonly radius: number };
}

export interface MeleeDef {
  /** 近戰帶著的標籤（SPEC §7.8） */
  readonly tags?: readonly TagId[];
  /** 攻擊距離：從兩人的身體邊緣計算（公尺） */
  readonly reach: number;
  /** 命中率（0～1），再扣掉目標的防禦 */
  readonly accuracy: number;
  readonly damage: readonly [number, number];
  /** 準備和恢復時間（秒） */
  readonly windup: number;
  readonly recovery: number;
  /** 敵人貼得太近時，命中率降低 */
  readonly tooClose?: { readonly range: number; readonly penalty: number };
  /** 附近沒有隊友（陣型散掉）時，命中率降低 */
  readonly alone?: { readonly range: number; readonly penalty: number };
  /** 橫掃：一次打中前方多名敵人，包括原本的目標；halfArc 是往左右各多少角度（弧度） */
  readonly sweep?: { readonly halfArc: number; readonly maxTargets: number };
  /** 迎擊：站著時，敵人衝進攻擊範圍就用較短的準備時間先出手，傷害乘上 damage */
  readonly counter?: { readonly windup: number; readonly damage: number; readonly minSpeed: number };
  /** 打中時累積在對方身上的失衡值（見 UnitDef.poise）；被擋下的攻擊不累積 */
  readonly stagger: number;
  /** 推擠：打中後把對方推開這麼遠（公尺）；比自己大的人推不動 */
  readonly shove?: number;
}

export interface ShieldDef {
  /** 從正面往左右各能擋多少角度（弧度） */
  readonly halfArc: number;
  /** 擋下近戰和投射物的機率 */
  readonly melee: number;
  readonly projectile: number;
  /**
   * 攻擊、恢復或快速轉向時，格擋率乘上這個值；近戰和箭分開設定。
   * 接戰中幾乎一直在攻擊，所以箭的折扣較重：盾主要在接戰前防箭（設計師在 2026-12-02 決定）
   */
  readonly busy: { readonly melee: number; readonly projectile: number };
}

/**
 * 閃躲（SPEC §7.8）：有「閃躲」標籤才會運作，做法對齊盾牌（設計師在 2026-12-06 要求）。
 * 被箭從這個角度內碰到時，有 projectile 的機率閃過，箭繼續飛；忙碌時乘上 busy。
 */
export interface EvadeDef {
  readonly halfArc: number;
  readonly projectile: number;
  readonly busy: number;
}

export interface RangedDef {
  /** 箭或榴彈帶著的標籤（SPEC §7.8）；爆炸看 blast.tags */
  readonly tags?: readonly TagId[];
  /** 箭的初速（公尺／秒） */
  readonly speed: number;
  /** 箭從離地多高射出（公尺） */
  readonly launchHeight: number;
  /** 最大偏差（弧度）；越接近中心，機率越高 */
  readonly spread: number;
  readonly damage: readonly [number, number];
  readonly windup: number;
  readonly recovery: number;
  /** 太近就不射箭（公尺） */
  readonly minRange: number;
  /** 彈藥數；沒有填代表不限 */
  readonly ammo?: number;
  /** 碰到任何東西就爆炸；damage 是中心的傷害 */
  readonly blast?: BlastDef;
  /** 箭打中時累積在對方身上的失衡值（見 UnitDef.poise）；會爆炸的看 blast.stagger */
  readonly stagger: number;
  /** 自動模式優先使用拋射 */
  readonly lobFirst?: boolean;
  /** 出手仰角的上限（弧度），往上和往下都適用；超過就不射。沒有填代表不限制 */
  readonly pitchLimit?: number;
  /** 玩家能切換自動、平射和拋射；不能切換時固定使用自動 */
  readonly switchMode?: boolean;
}

/** 撲倒（SPEC §4.4）：距離是公尺，時間是秒，速度是公尺／秒 */
export interface PounceDef {
  /** 目標在這個距離內、而且不比 minRange 近時才發動 */
  readonly range: number;
  readonly minRange: number;
  /** 蓄力時間、衝鋒速度和最遠衝多遠 */
  readonly windup: number;
  readonly speed: number;
  readonly maxDistance: number;
  /** 撲中後兩人一起往前滑多遠 */
  readonly drag: number;
  /** 受傷放開後往後退多遠，以及多久才能再撲 */
  readonly backoff: number;
  readonly cooldown: number;
}

/** 放在地上的定時炸藥 */
export interface ChargeDef {
  readonly count: number;
  /** 離敵人多近才能放置：從兩人的身體邊緣計算（公尺） */
  readonly range: number;
  /** 放置和恢復時間，以及放好後多久爆炸（秒） */
  readonly windup: number;
  readonly recovery: number;
  readonly fuse: number;
  /** 中心的傷害 */
  readonly damage: readonly [number, number];
  readonly blast: BlastDef;
}

export interface UnitDef {
  readonly kind: UnitKind;
  /** 這個兵種的標籤（SPEC §7.8）；能力的參數仍寫在下面的欄位，有標籤才會運作 */
  readonly tags?: readonly TagId[];
  /** 這個兵種潰散時一定用這個傾向，不管名冊怎麼寫（民兵一定亂逃） */
  readonly rout?: RoutTendency;
  /** 生命；2026-12-06 依設計師要求全部（敵我、英雄、怪物）加倍，讓戰鬥變慢、來得及救人【暫定】 */
  readonly maxHp: number;
  /** 近戰防禦（0～1） */
  readonly defense: number;
  /** 平地移動速度（公尺／秒） */
  readonly speed: number;
  /** 轉向速度（弧度／秒） */
  readonly turnRate: number;
  /** 身體半徑、身高和眼睛高度（公尺） */
  readonly radius: number;
  readonly bodyHeight: number;
  readonly eyeHeight: number;
  /** 視距：面前扇形內看得到多遠（公尺，SPEC §3.6） */
  readonly sight: number;
  readonly melee: MeleeDef;
  readonly shield?: ShieldDef;
  readonly evade?: EvadeDef;
  readonly ranged?: RangedDef;
  readonly charge?: ChargeDef;
  /**
   * 失衡門檻：累積的失衡值達到這個值時，正在準備的攻擊會被打斷，失衡值歸零。
   * 沒有填代表不會失衡。失衡值會隨時間慢慢恢復（POISE_RULES）。
   */
  readonly poise?: number;
  /** 撲倒者才有（SPEC §4.4） */
  readonly pounce?: PounceDef;
  /** 站穩時擋住前方：這個距離和角度內的敵人移動速度乘上 slow */
  readonly wall?: { readonly range: number; readonly halfArc: number; readonly slow: number };
}

const BODY = { radius: 0.35, bodyHeight: 1.8, eyeHeight: 1.65 } as const;

export const UNIT_DEFS: Readonly<Record<UnitKind, UnitDef>> = {
  giant: {
    kind: 'giant',
    sight: 18,
    maxHp: 760,
    defense: 0,
    speed: 1.9,
    turnRate: 2,
    radius: 0.6,
    bodyHeight: 3.2,
    eyeHeight: 2.9,
    melee: {
      reach: 1.3,
      accuracy: 0.9,
      damage: [30, 42],
      windup: 1.4,
      recovery: 1.6,
      stagger: 4,
      sweep: { halfArc: 1, maxTargets: 3 },
    },
    // 很難失衡，但不再完全不會（設計師在 2026-12-09 同意）
    poise: 8,
    // 被長柄手打中時傷害較高：改由「反大型」的相剋規則處理（data/tags.ts）
    tags: ['large'],
  },
  guard: {
    kind: 'guard',
    tags: ['shield', 'shove', 'wall'],
    sight: 20,
    maxHp: 220,
    defense: 0.2,
    speed: 2.4,
    turnRate: 4,
    ...BODY,
    melee: { reach: 0.5, accuracy: 0.85, damage: [14, 20], windup: 0.6, recovery: 0.9, stagger: 1.5, shove: 0.5 },
    poise: 2.5,
    wall: { range: 1.4, halfArc: 1.05, slow: 0.4 },
    shield: { halfArc: 1.05, melee: 0.4, projectile: 0.75, busy: { melee: 0.6, projectile: 0.2 } },
  },
  polearm: {
    kind: 'polearm',
    tags: ['brace'],
    sight: 22,
    maxHp: 160,
    defense: 0.1,
    speed: 2.7,
    turnRate: 4.5,
    ...BODY,
    melee: {
      /** 設計師在 2026-12-05 要求稍微拉長（原本 1.9）【暫定】 */
      reach: 2.2,
      accuracy: 0.9,
      damage: [18, 26],
      windup: 0.7,
      recovery: 1,
      stagger: 1,
      tooClose: { range: 0.6, penalty: 0.3 },
      alone: { range: 1.8, penalty: 0.15 },
      counter: { windup: 0.25, damage: 1.3, minSpeed: 1.2 },
      tags: ['antiLarge'],
    },
    poise: 2,
  },
  // 民兵（設計師在 2026-12-06 要求）：數值全部最差【暫定】，沒有任何標籤（不會迎擊、沒有反大型），隊長陣亡時一定亂逃
  militia: {
    kind: 'militia',
    rout: 'scatter',
    sight: 20,
    maxHp: 110,
    defense: 0,
    speed: 2.5,
    turnRate: 4,
    ...BODY,
    melee: {
      reach: 2,
      accuracy: 0.7,
      damage: [10, 16],
      windup: 0.8,
      recovery: 1.2,
      stagger: 0.5,
      tooClose: { range: 0.6, penalty: 0.3 },
      alone: { range: 1.8, penalty: 0.15 },
    },
    poise: 1.5,
  },
  // 草藥婦（設計師在 2026-12-06 同意）：平民英雄，幾乎不能打，會包紮【暫定】；只當獨立的同行者
  herbalist: {
    kind: 'herbalist',
    sight: 22,
    maxHp: 120,
    defense: 0,
    speed: 2.6,
    turnRate: 5,
    ...BODY,
    melee: { reach: 0.35, accuracy: 0.6, damage: [4, 7], windup: 0.7, recovery: 1.2, stagger: 0.5 },
    poise: 1.5,
  },
  // 湖的化身（設計師在 2026-12-06 同意）：我方唯一的魔法；普攻是拋出一團湖水，炸到的人會失衡，但出手很慢【暫定】
  maiden: {
    kind: 'maiden',
    tags: ['clarity'],
    sight: 26,
    maxHp: 300,
    defense: 0,
    speed: 2.7,
    turnRate: 5,
    ...BODY,
    melee: { reach: 0.35, accuracy: 0.6, damage: [4, 7], windup: 0.7, recovery: 1.2, stagger: 0.5 },
    poise: 2,
    ranged: {
      speed: 12,
      launchHeight: 1.6,
      spread: 0.03,
      damage: [14, 20],
      windup: 1.5,
      recovery: 5,
      minRange: 5,
      stagger: 0.5,
      blast: { radius: 3, edge: 0.4, stagger: 2 },
      lobFirst: true,
    },
  },
  // 大劍士（設計師在 2026-12-05 要求；數值全部是佔位值，等設計師決定）
  greatsword: {
    kind: 'greatsword',
    sight: 22,
    maxHp: 190,
    defense: 0.15,
    speed: 2.8,
    turnRate: 4.5,
    ...BODY,
    melee: {
      // 大劍全長約 1.8 m（SPEC §10）
      reach: 1.4,
      accuracy: 0.85,
      damage: [22, 30],
      windup: 0.9,
      recovery: 1.1,
      stagger: 2,
      // 一劍可以帶到旁邊的人；打到的人都會被破陣
      sweep: { halfArc: 0.6, maxTargets: 2 },
      tags: ['breach'],
    },
    poise: 3,
  },
  skirmisher: {
    kind: 'skirmisher',
    // 身手靈活，有機會閃過箭（設計師在 2026-12-06 要求）
    tags: ['evade'],
    // 【暫定】看得到的半邊都能閃；忙碌的折扣和盾牌擋箭相同
    evade: { halfArc: 1.57, projectile: 0.3, busy: 0.2 },
    sight: 30,
    maxHp: 140,
    defense: 0.15,
    speed: 3.8,
    turnRate: 7,
    ...BODY,
    melee: { reach: 0.45, accuracy: 0.9, damage: [13, 19], windup: 0.35, recovery: 0.6, stagger: 0.5 },
    poise: 1.5,
  },
  sapper: {
    kind: 'sapper',
    sight: 22,
    maxHp: 140,
    defense: 0.1,
    speed: 3.2,
    turnRate: 5,
    ...BODY,
    melee: { reach: 0.4, accuracy: 0.75, damage: [8, 13], windup: 0.5, recovery: 0.9, stagger: 0.5 },
    poise: 2,
    charge: { count: 2, range: 1.2, windup: 1.2, recovery: 0.3, fuse: 2.5, damage: [60, 80], blast: { radius: 3, edge: 0.25, stagger: 5 } },
  },
  grenadier: {
    kind: 'grenadier',
    sight: 22,
    maxHp: 130,
    defense: 0.05,
    speed: 2.8,
    turnRate: 5,
    ...BODY,
    melee: { reach: 0.4, accuracy: 0.65, damage: [7, 11], windup: 0.6, recovery: 1, stagger: 0.5 },
    poise: 2,
    ranged: {
      speed: 13,
      launchHeight: 1.7,
      spread: 0.045,
      damage: [35, 48],
      windup: 1.2,
      recovery: 2.4,
      minRange: 6,
      stagger: 0.5,
      ammo: 6,
      // 火罐（設計師在 2026-12-06 要求）：炸開後地面燒 6 秒【暫定】
      blast: { radius: 2.2, edge: 0.3, stagger: 2, leaves: { kind: 'fire', radius: 2.5 } },
      lobFirst: true,
      switchMode: true,
    },
  },
  archer: {
    kind: 'archer',
    sight: 26,
    maxHp: 120,
    defense: 0.05,
    speed: 3,
    turnRate: 6,
    ...BODY,
    melee: { reach: 0.4, accuracy: 0.65, damage: [6, 10], windup: 0.6, recovery: 1, stagger: 0.5 },
    poise: 1.5,
    ranged: { speed: 17, launchHeight: 1.5, spread: 0.035, damage: [24, 34], windup: 1.1, recovery: 0.8, minRange: 3, stagger: 0.5, pitchLimit: Math.PI / 4 },
  },
  // ───── 基礎怪：沒有特殊能力或抗性，只靠數值區分（SPEC §4.4）【暫定】 ─────
  grunt: {
    kind: 'grunt',
    tags: ['monster'],
    sight: 20,
    maxHp: 90,
    defense: 0,
    speed: 3.2,
    turnRate: 5,
    radius: 0.32,
    bodyHeight: 1.6,
    eyeHeight: 1.45,
    melee: { reach: 0.45, accuracy: 0.75, damage: [8, 12], windup: 0.5, recovery: 0.8, stagger: 0.5 },
    poise: 1.5,
  },
  hulk: {
    kind: 'hulk',
    tags: ['monster'],
    sight: 18,
    maxHp: 440,
    defense: 0.05,
    speed: 2,
    turnRate: 2.5,
    radius: 0.55,
    bodyHeight: 2.6,
    eyeHeight: 2.35,
    melee: { reach: 0.8, accuracy: 0.8, damage: [22, 32], windup: 1, recovery: 1.2, stagger: 2.5 },
    poise: 4,
  },
  runner: {
    kind: 'runner',
    tags: ['monster'],
    sight: 26,
    maxHp: 70,
    defense: 0,
    speed: 5,
    turnRate: 8,
    radius: 0.3,
    bodyHeight: 1.5,
    eyeHeight: 1.35,
    melee: { reach: 0.4, accuracy: 0.75, damage: [6, 9], windup: 0.35, recovery: 0.6, stagger: 0.5 },
    poise: 1.5,
  },
  // 撲倒者：衝過來把人撲倒、拖離陣形，壓著打到自己受傷為止
  pouncer: {
    kind: 'pouncer',
    tags: ['monster', 'pounce'],
    sight: 24,
    maxHp: 140,
    defense: 0.05,
    speed: 3.6,
    turnRate: 6,
    radius: 0.38,
    bodyHeight: 1.5,
    eyeHeight: 1.35,
    melee: { reach: 0.45, accuracy: 0.85, damage: [7, 11], windup: 0.5, recovery: 0.6, stagger: 0.5 },
    poise: 2,
    pounce: { range: 10, minRange: 3, windup: 0.5, speed: 10, maxDistance: 14, drag: 2.5, backoff: 1, cooldown: 6 },
  },
};

/** 玩家可以帶的七種士兵，以及只有敵方使用的怪物（SPEC §4.4） */
export const SOLDIER_KINDS: readonly UnitKind[] = ['giant', 'guard', 'polearm', 'skirmisher', 'sapper', 'grenadier', 'archer'];
export const MONSTER_KINDS: readonly UnitKind[] = ['grunt', 'hulk', 'runner', 'pouncer'];

/** 混合部隊由前到後的順序（SPEC §6.1） */
export const RANK_ORDER: readonly UnitKind[] = ['giant', 'hulk', 'guard', 'polearm', 'greatsword', 'militia', 'grunt', 'pouncer', 'skirmisher', 'runner', 'sapper', 'grenadier', 'archer', 'herbalist', 'maiden'];

/** 最大的身體半徑；查詢附近的單位時，用來避免漏掉大型單位 */
export const MAX_BODY_RADIUS = RANK_ORDER.reduce((r, k) => Math.max(r, UNIT_DEFS[k].radius), 0);
