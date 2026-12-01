import type { FormationId } from './data/formations';
import type { Team } from './data/units';
import type { Vec2 } from './math';

interface Base {
  /** 下令的一方；只能指揮自己的單位 */
  readonly team: Team;
  readonly unitIds: readonly number[];
}

/** 外部改變戰鬥的唯一方式（SPEC §5.1）。攻擊和射擊指令在 P3 加入。 */
export type Command =
  | (Base & {
      readonly type: 'move';
      readonly point: Vec2;
      /** 抵達後的面向；null 代表面向前進方向 */
      readonly facing: number | null;
      readonly formation: FormationId;
      /** 陣型寬度（公尺）；null 代表使用預設寬度 */
      readonly width: number | null;
    })
  | (Base & {
      readonly type: 'setFormation';
      readonly facing: number | null;
      readonly formation: FormationId;
      readonly width: number | null;
    })
  | (Base & { readonly type: 'hold' })
  | (Base & { readonly type: 'stop' });

export type MoveCommand = Extract<Command, { type: 'move' }>;

/** 複製一份，之後外部再修改原本的物件也不會影響 sim */
export function cloneCommand(c: Command): Command {
  const unitIds = [...c.unitIds];
  return c.type === 'move' ? { ...c, unitIds, point: { x: c.point.x, y: c.point.y } } : { ...c, unitIds };
}
