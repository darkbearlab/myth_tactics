import type { UnitKind } from './units';

/** 三種陣型（SPEC §6.1）。全部是【暫定】佔位值。 */
export type FormationId = 'line' | 'loose' | 'column';

export interface FormationDef {
  /** 左右和前後間隔（公尺） */
  readonly spacingX: number;
  readonly spacingY: number;
  /** 奇數排左右錯開半格 */
  readonly stagger: boolean;
  /** 沒有指定寬度時，每排人數＝√（總人數 × 這個值）；fixedFiles 優先 */
  readonly aspect: number;
  readonly fixedFiles?: number;
  readonly maxFiles: number;
}

export const FORMATIONS: Readonly<Record<FormationId, FormationDef>> = {
  line: { spacingX: 1.1, spacingY: 1.2, stagger: false, aspect: 6, maxFiles: 60 },
  loose: { spacingX: 2.2, spacingY: 2, stagger: true, aspect: 3, maxFiles: 40 },
  column: { spacingX: 1.1, spacingY: 1.1, stagger: false, aspect: 1, fixedFiles: 2, maxFiles: 3 },
};

/**
 * 混編時的前後排（SPEC §6.1，設計師在 2026-12-22 同意）。
 * front：站第一排的近戰；reach：長武器，可以排在前排近戰正後方；shooter：射手；support：草藥婦和湖的化身，一律排最後面中間。
 */
export type RankRole = 'front' | 'reach' | 'shooter' | 'support';

export const RANK_ROLE: Readonly<Record<UnitKind, RankRole>> = {
  giant: 'front',
  hulk: 'front',
  guard: 'front',
  greatsword: 'front',
  skirmisher: 'front',
  sapper: 'front',
  grunt: 'front',
  pouncer: 'front',
  runner: 'front',
  polearm: 'reach',
  militia: 'reach',
  grenadier: 'shooter',
  archer: 'shooter',
  herbalist: 'support',
  maiden: 'support',
};

/** 射手排在哪裡：back 所有近戰後面、flanks 第一排兩端、center 第一排正中間 */
export type ShooterPlace = 'back' | 'flanks' | 'center';

export const SHOOTER_PLACES: readonly ShooterPlace[] = ['back', 'flanks', 'center'];

/** 玩家排陣型的偏好；沒有填時照原本的兵種順序排 */
export interface RankOptions {
  /** 長武器優先排在其他近戰正後方（只有橫隊） */
  readonly reachBehind: boolean;
  /** 射手的位置（橫隊和散兵） */
  readonly shooters: ShooterPlace;
}
