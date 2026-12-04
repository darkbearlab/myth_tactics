/** 地表（SPEC §3.8）。全部是【暫定】佔位值。 */
export const SURFACE_RULES = {
  /** 移動速度的倍率 */
  speed: { swamp: 0.5, river: 0.4 },
  /** 站在沼澤或河流裡攻擊：近戰命中率減少多少，遠程偏差乘上多少 */
  accuracyPenalty: 0.15,
  spreadFactor: 1.5,
  /** 地表查詢格的大小（公尺），和尋路格相同 */
  cell: 0.5,
} as const;
