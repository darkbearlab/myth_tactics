import type { Vec2 } from '../math';
import type { FormationId } from './formations';
import type { Team, UnitKind } from './units';

/** 敵軍小隊的任務（SPEC §8.1）。距離是公尺，時間是秒。 */
export type Mission =
  /** 守住出發位置：敵人進入 radius 才迎戰，之後回到原位 */
  | { readonly type: 'defend'; readonly radius: number }
  /** 等待 delay 秒，或敵人靠近、自己被攻擊後，主動進攻 */
  | { readonly type: 'attack'; readonly delay: number }
  /** 等待後沿路線繞行，再攻擊弓手 */
  | { readonly type: 'flank'; readonly delay: number; readonly route: readonly Vec2[] }
  /** 指定的小隊交戰時前往支援；那一隊全滅後改為進攻 */
  | { readonly type: 'support'; readonly squad: string };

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
  /** 繞行途中遇到這麼近的敵人就直接交戰 */
  flankContact: 7,
  /** 離路線上的點這麼近就前往下一點 */
  waypointReached: 5,
  /** 增援進場位置附近有敵人時，會先等待 */
  arrivalClearance: 12,
} as const;
