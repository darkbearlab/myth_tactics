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

/**
 * 橋面（SPEC §3.8）：橋面就是那裡的地面，人、箭、視線和坡度都照橋面算。【暫定】
 * 橋面平的部分比橋下最高的地面高 lift；兩端在 ramp 公尺內斜下來接回地面。
 */
export const BRIDGE_DECK = {
  lift: 0.4,
  /** 木板的厚度，只影響外觀 */
  thickness: 0.3,
  ramp: 3,
  /** 找橋下最高的地面時，取樣的間距（公尺） */
  sampleStep: 0.5,
} as const;
