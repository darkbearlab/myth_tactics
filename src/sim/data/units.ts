/** 單位資料（SPEC §4）。敵我共用；全部是【暫定】佔位值。 */
export type Team = 'player' | 'enemy';
export type UnitKind = 'guard' | 'polearm' | 'skirmisher' | 'archer';

export interface MeleeDef {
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
}

export interface ShieldDef {
  /** 從正面往左右各能擋多少角度（弧度） */
  readonly halfArc: number;
  /** 擋下近戰和投射物的機率 */
  readonly melee: number;
  readonly projectile: number;
  /** 攻擊、恢復或快速轉向時，格擋率乘上這個值 */
  readonly busyFactor: number;
}

export interface RangedDef {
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
}

export interface UnitDef {
  readonly kind: UnitKind;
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
  readonly melee: MeleeDef;
  readonly shield?: ShieldDef;
  readonly ranged?: RangedDef;
}

const BODY = { radius: 0.35, bodyHeight: 1.8, eyeHeight: 1.65 } as const;

export const UNIT_DEFS: Readonly<Record<UnitKind, UnitDef>> = {
  guard: {
    kind: 'guard',
    maxHp: 110,
    defense: 0.2,
    speed: 2.4,
    turnRate: 4,
    ...BODY,
    melee: { reach: 0.5, accuracy: 0.85, damage: [14, 20], windup: 0.6, recovery: 0.9 },
    shield: { halfArc: 1.05, melee: 0.4, projectile: 0.75, busyFactor: 0.6 },
  },
  polearm: {
    kind: 'polearm',
    maxHp: 80,
    defense: 0.1,
    speed: 2.7,
    turnRate: 4.5,
    ...BODY,
    melee: {
      reach: 1.9,
      accuracy: 0.9,
      damage: [18, 26],
      windup: 0.7,
      recovery: 1,
      tooClose: { range: 0.6, penalty: 0.3 },
      alone: { range: 1.8, penalty: 0.15 },
    },
  },
  skirmisher: {
    kind: 'skirmisher',
    maxHp: 70,
    defense: 0.15,
    speed: 3.8,
    turnRate: 7,
    ...BODY,
    melee: { reach: 0.45, accuracy: 0.9, damage: [13, 19], windup: 0.35, recovery: 0.6 },
  },
  archer: {
    kind: 'archer',
    maxHp: 60,
    defense: 0.05,
    speed: 3,
    turnRate: 6,
    ...BODY,
    melee: { reach: 0.4, accuracy: 0.65, damage: [6, 10], windup: 0.6, recovery: 1 },
    ranged: { speed: 17, launchHeight: 1.5, spread: 0.035, damage: [24, 34], windup: 1.1, recovery: 1.6, minRange: 3 },
  },
};

/** 混合部隊由前到後的順序（SPEC §6.1） */
export const RANK_ORDER: readonly UnitKind[] = ['guard', 'polearm', 'skirmisher', 'archer'];
