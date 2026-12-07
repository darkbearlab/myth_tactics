import type { Vec2 } from '../math';

/** 圓形區域；只看中心點是否在範圍內 */
export interface Zone {
  readonly center: Vec2;
  readonly radius: number;
}

/** 關卡目標（SPEC §8.2）。全部完成才算勝利，不必打倒所有敵人。 */
export type ObjectiveDef =
  /** 占領：區域內有我方、沒有敵人，累計 holdSeconds 秒；占領後不會失去 */
  | { readonly type: 'capture'; readonly zones: readonly Zone[]; readonly need: number; readonly holdSeconds: number }
  /** 打倒指定的小隊 */
  | { readonly type: 'defeat'; readonly squads: readonly string[] }
  /**
   * 撤離：先完成其他目標，再讓所有生還者一起進入區域，而且至少有 minimum 人。
   * 離區域中心 clear 公尺內還有敵人時不能撤離，所以不能一路跑到出口就過關。
   */
  | { readonly type: 'escape'; readonly zone: Zone; readonly minimum: number; readonly clear: number }
  /**
   * 護送（SPEC §24）：腳本名稱是 label 的我方（平民）至少 need 人活著走進區域。
   * 出現過的人數夠了以後，活著的人少於 need 就失敗。
   */
  | { readonly type: 'escort'; readonly label: string; readonly zone: Zone; readonly need: number }
  /**
   * 保護（騎士的系列關卡，SPEC §25）：腳本名稱在 labels 裡的我方出現後，活著的人少於 need 就失敗。
   * need 沒有填時是「出現過的人全部要活著」。這個目標不會「完成」，不擋住勝利。
   */
  | { readonly type: 'protect'; readonly labels: readonly string[]; readonly need?: number }
  /** 腳本目標：由關卡腳本的 objective 動作完成（SPEC §22） */
  | { readonly type: 'script'; readonly id: string };
