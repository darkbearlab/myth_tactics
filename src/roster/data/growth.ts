/** 老兵成長（SPEC §9.4）。只改善穩定度和恢復時間；全部是【暫定】佔位值。 */
export const GROWTH = {
  maxLevel: 3,
  /** 弓手每一級減少多少散布 */
  spreadPerLevel: 0.1,
  /** 近戰單位每一級縮短多少攻擊後的恢復時間 */
  recoveryPerLevel: 0.08,
} as const;
