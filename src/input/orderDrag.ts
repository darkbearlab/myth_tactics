import type { Vec2 } from '../sim/math';
import { wrapAngle } from '../sim/math';

/** 拖曳比這更短時，視為一般點擊（公尺） */
export const MIN_DRAG = 1;

export interface DragOrder {
  readonly point: Vec2;
  readonly facing: number | null;
  readonly width: number | null;
}

/**
 * 把右鍵拖曳換成移動指令。
 * 多人：拖出的線就是正面，從左拖到右；面向這條線的前方，長度就是寬度。
 * 單人：移動到起點，並面向拖曳的方向。
 */
export function orderFromDrag(start: Vec2, end: Vec2, unitCount: number): DragOrder {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length < MIN_DRAG) return { point: start, facing: null, width: null };
  const angle = Math.atan2(dy, dx);
  if (unitCount <= 1) return { point: start, facing: angle, width: null };
  return {
    point: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    facing: wrapAngle(angle + Math.PI / 2),
    width: length,
  };
}
