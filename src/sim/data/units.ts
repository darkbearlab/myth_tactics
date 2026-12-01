/** 單位資料（SPEC §4）。P2 只有移動相關的欄位，全部是【暫定】佔位值。 */
export type Team = 'player' | 'enemy';
export type UnitKind = 'guard' | 'polearm' | 'skirmisher' | 'archer';

export interface UnitDef {
  readonly kind: UnitKind;
  /** 平地移動速度（公尺／秒） */
  readonly speed: number;
  /** 轉向速度（弧度／秒） */
  readonly turnRate: number;
  /** 身體半徑（公尺） */
  readonly radius: number;
  /** 身高（公尺） */
  readonly bodyHeight: number;
}

const BODY = { radius: 0.35, bodyHeight: 1.8 } as const;

export const UNIT_DEFS: Readonly<Record<UnitKind, UnitDef>> = {
  guard: { kind: 'guard', speed: 2.4, turnRate: 4, ...BODY },
  polearm: { kind: 'polearm', speed: 2.7, turnRate: 4.5, ...BODY },
  skirmisher: { kind: 'skirmisher', speed: 3.8, turnRate: 7, ...BODY },
  archer: { kind: 'archer', speed: 3, turnRate: 6, ...BODY },
};

/** 混合部隊由前到後的順序（SPEC §6.1） */
export const RANK_ORDER: readonly UnitKind[] = ['guard', 'polearm', 'skirmisher', 'archer'];
