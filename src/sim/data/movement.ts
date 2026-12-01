/** P1 測試單位的移動資料。全部是【暫定】佔位值，不是正式兵種數值。 */
export interface MoverDef {
  /** 移動速度（公尺／秒） */
  readonly speed: number;
  /** 轉向速度（弧度／秒） */
  readonly turnRate: number;
  /** 身體半徑（公尺）；P1 只給畫面使用 */
  readonly radius: number;
  /** 身高（公尺）；P1 只給畫面使用 */
  readonly bodyHeight: number;
}

export const P1_MOVER: MoverDef = { speed: 3, turnRate: 6, radius: 0.35, bodyHeight: 1.8 };
