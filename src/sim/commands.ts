import type { FormationId, RankOptions } from './data/formations';
import type { Team } from './data/units';
import type { Vec2 } from './math';
import type { FireMode, FirePolicy, Stance } from './unit';

interface Base {
  /** 下令的一方；只能指揮自己的單位 */
  readonly team: Team;
  readonly unitIds: readonly number[];
}

/** 外部改變戰鬥的唯一方式（SPEC §5.1）；玩家和 AI 使用相同的指令 */
export type Command =
  | (Base & {
      /** attackMove：途中遇到敵人會接戰，附近沒有敵人後繼續前進 */
      readonly type: 'move' | 'attackMove';
      readonly point: Vec2;
      /** 抵達後的面向；null 代表面向前進方向 */
      readonly facing: number | null;
      readonly formation: FormationId;
      /** 陣型寬度（公尺）；null 代表使用預設寬度 */
      readonly width: number | null;
      /**
       * 全速：每個人用自己的速度各自前往（設計師在 2026-12-09 決定，SPEC §6.3）。
       * 沒有填時，大家配合最慢的人一起到達；敵方 AI 一律全速，維持原本的行為。
       */
      readonly rush?: boolean;
      /** 混編時的前後排偏好（SPEC §6.1）；沒有填時照兵種順序排 */
      readonly ranks?: RankOptions;
    })
  | (Base & {
      readonly type: 'setFormation';
      readonly facing: number | null;
      readonly formation: FormationId;
      readonly width: number | null;
      readonly ranks?: RankOptions;
    })
  | (Base & { readonly type: 'attack'; readonly targetId: number })
  | (Base & { readonly type: 'setFirePolicy'; readonly policy: FirePolicy })
  | (Base & { readonly type: 'setFireMode'; readonly mode: FireMode })
  /** 把人換到另一個分組；隊長和潰散的人不能換（SPEC §17.2） */
  | (Base & { readonly type: 'assignBand'; readonly bandId: number })
  /** 隊長使用自己的主動技能（SPEC §17.5）；選到的人裡只有隊長會用 */
  | (Base & { readonly type: 'useSkill'; readonly targetId?: number; readonly point?: Vec2 })
  /** 和物件互動（SPEC §22）：選到的人裡最近的一個走過去 */
  | (Base & { readonly type: 'interact'; readonly object: string })
  /** 打破關著的門（SPEC §22）；敵方 AI 使用 */
  | (Base & { readonly type: 'breakDoor'; readonly object: string })
  /** 對話中換下一句；skip 時整段跳過（SPEC §22.10）。unitIds 不看 */
  | (Base & { readonly type: 'talk'; readonly skip: boolean })
  /** 停止並改成堅守（快捷指令，等同 stop 加上 setStance hold） */
  | (Base & { readonly type: 'hold' })
  /** 改變姿態（SPEC §5.4）；不會停止目前的移動 */
  | (Base & { readonly type: 'setStance'; readonly stance: Stance })
  /** 開關游擊（SPEC §5.4）；只有會射擊的人有效 */
  | (Base & { readonly type: 'setSkirmish'; readonly on: boolean })
  | (Base & { readonly type: 'stop' });

export type MoveCommand = Extract<Command, { point: Vec2 }>;
export type FormationCommand = Extract<Command, { formation: FormationId }>;

/** 複製一份，之後外部再修改原本的物件也不會影響 sim */
export function cloneCommand(c: Command): Command {
  const unitIds = [...c.unitIds];
  const copy = 'ranks' in c && c.ranks ? { ...c, unitIds, ranks: { ...c.ranks } } : { ...c, unitIds };
  return 'point' in copy && copy.point ? { ...copy, point: { x: copy.point.x, y: copy.point.y } } : copy;
}
