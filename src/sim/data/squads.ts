import type { Vec2 } from '../math';
import type { FormationId } from './formations';
import type { Team, UnitKind } from './units';

/** 敵軍小隊的任務（SPEC §8.1）。距離是公尺，時間是秒。 */
export type Mission =
  /** 守住出發位置：敵人進入 radius 才迎戰，之後回到原位 */
  | { readonly type: 'defend'; readonly radius: number }
  /** 等待 delay 秒，或敵人靠近、自己被攻擊後，主動進攻 */
  | { readonly type: 'attack'; readonly delay: number }
  /** 駐守出發位置；發現敵人才行動，跟丟後回到原位 */
  | { readonly type: 'camp'; readonly awareness: Awareness }
  /** 沿路線循環巡邏；跟丟敵人後繼續巡邏 */
  | { readonly type: 'patrol'; readonly route: readonly Vec2[]; readonly awareness: Awareness };

/** 駐軍和巡邏隊的警戒範圍（公尺） */
export interface Awareness {
  /** 在這個距離內而且有視線，才會發現敵人 */
  readonly sight: number;
  /** 敵人離警戒起點超過這個距離，就不再追擊 */
  readonly leash: number;
  /** 發現敵人或受到攻擊時，通知這個距離內的隊伍；收到通知的隊伍不會再往外通知 */
  readonly call: number;
}

/** 增援進場的條件；同時設定兩項時，先符合哪一項就進場 */
export interface Arrival {
  readonly afterSeconds?: number;
  /** 這一方在場的人數降到這個數字以下 */
  readonly whenRemaining?: number;
}

export interface SquadDef {
  readonly id: string;
  readonly team: Team;
  readonly kinds: Readonly<Partial<Record<UnitKind, number>>>;
  readonly center: Vec2;
  readonly facing: number;
  readonly formation: FormationId;
  readonly width: number | null;
  readonly mission: Mission;
  /** 有設定就是增援 */
  readonly arrival?: Arrival;
  /**
   * 每個人固定的位置（依 kinds 展開的順序），全部面向 facing；
   * 埋伏在轉角、巷底的敵人用這個，不隨機散開（SPEC §21）
   */
  readonly spots?: readonly Vec2[];
}

/** 放進戰場的小隊 */
export interface SquadSetup extends SquadDef {
  readonly unitIds: readonly number[];
}

/** 指揮官的共用設定。全部是【暫定】佔位值。 */
export const COMMANDER = {
  /** 每隔幾拍決定一次；各隊錯開 */
  interval: 45,
  /** 待命的進攻隊，遇到這麼近的敵人就提早行動 */
  alertRadius: 18,
  /** 被攻擊後，多久內視為受到威脅（拍） */
  provokedTicks: 300,
  /** 受到威脅時，最遠會追擊這麼遠的敵人 */
  provokedRadius: 38,
  /** 離守備位置超過這個距離就會回去 */
  returnDistance: 5,
  /** 目標移動超過這個距離，就更新進攻位置 */
  retargetDistance: 8,
  /** 看不到敵人後，還會在最後發現的位置附近找多久（拍） */
  memoryTicks: 300,
  /** 警戒後會更仔細地找，發現距離乘上這個值 */
  alertedSight: 1.6,
  /** 散開的人走回自己的位置前，最多可以偏離多遠 */
  scatterReturn: 2,
  /** 每次決策最多替幾名敵人檢查視線，由近到遠 */
  sightChecks: 6,
  /** 離路線上的點這麼近就前往下一點 */
  waypointReached: 5,
  /** 增援進場位置附近有敵人時，會先等待 */
  arrivalClearance: 12,
} as const;
