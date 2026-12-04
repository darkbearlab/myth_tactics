/** 視野和戰爭迷霧（SPEC §3.6）。全部是【暫定】佔位值。長度是公尺、角度是弧度、時間是拍數。 */
export const VISION = {
  /** 面前扇形的半角：左右各 60° */
  halfCone: 1.05,
  /** 身邊這個距離內不管方向都察覺得到（從身體邊緣計算） */
  periphery: 4,
  /** 眼睛每高出對方 1 m，視距增加的比例，以及最多增加和減少多少 */
  heightBonus: 0.04,
  maxBonus: 0.5,
  maxPenalty: 0.25,
  /** 每個人每隔幾拍更新一次看到的東西；大家輪流計算 */
  updateTicks: 6,
  /** 戰爭迷霧的格子大小，以及格子中心取樣的離地高度 */
  fogCell: 4,
  fogSampleHeight: 1,
  /** 植被（SPEC §3.7）：每 1 點遮蔽量讓可見距離減少多少公尺；遮蔽量超過 foliageMax 就完全看不到 */
  foliageCost: 3,
  foliageMax: 6,
} as const;
