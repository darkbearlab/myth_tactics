/**
 * 暫時地面效果（設計師在 2026-12-06 同意；SPEC §20）。全部是【暫定】佔位值；時間是秒。
 * 一般士兵不會自己繞開地面效果，要玩家下令（和潰散的人不躲炸藥一樣）。
 */
export type ZoneKind = 'fire' | 'flood';

export interface ZoneDef {
  readonly duration: number;
  /** 影響誰：all 是敵我都影響；foes 只影響放出效果那一方的敵人 */
  readonly affects: 'all' | 'foes';
  /** 每秒造成的傷害（經過共用的傷害入口，算放出者的） */
  readonly damagePerSecond?: number;
  /** 站在裡面等於站在沼澤裡：走得慢、打得不準、盾牌舉不穩、不能迎擊 */
  readonly mire?: boolean;
}

export const ZONE_DEFS: Readonly<Record<ZoneKind, ZoneDef>> = {
  /** 火罐燒起來的地面 */
  fire: { duration: 6, affects: 'all', damagePerSecond: 6 },
  /** 湖的化身「漲潮」的積水 */
  flood: { duration: 10, affects: 'foes', mire: true },
};
