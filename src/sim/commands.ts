import type { Vec2 } from './math';

/**
 * 外部改變戰鬥的唯一方式。
 * P1 只有直線移動：所有人維持目前的相對位置，以 point 為新的中心。
 */
export type Command = { readonly type: 'move'; readonly unitIds: readonly number[]; readonly point: Vec2 };
