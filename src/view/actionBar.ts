import { TICK_RATE } from '../sim/constants';
import { POISE_RULES } from '../sim/data/combat';
import type { UnitView } from '../sim/unit';

/**
 * 動作條（SPEC §7.6、§17.2）：生命條下面的一條細條，顯示這個人正在做什麼。只讀公開狀態。
 * - windup：準備攻擊，從左往右填滿，滿了就出手
 * - recovery：出手後的恢復，從右往左退掉
 * - stumble：踉蹌，紅色倒數
 * - down：倒地加爬起來（易傷），紅色斜紋倒數
 * 被打斷或擊倒的一開始，整條閃紅一下（flash），進度清掉後才開始倒數。
 */
export type ActionBarKind = 'windup' | 'recovery' | 'stumble' | 'down';

export interface ActionBar {
  readonly kind: ActionBarKind;
  /** 0～1，條的長度 */
  readonly fill: number;
  /** 剛被打斷或擊倒：整條閃紅 */
  readonly flash: boolean;
}

/** 閃紅多久（秒）【暫定】，只是畫面 */
export const ACTION_BAR_FLASH = 0.2;

const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE);
const clamp01 = (k: number): number => Math.min(1, Math.max(0, k));

type Source = Pick<UnitView, 'status' | 'action' | 'stumbleUntil' | 'riseUntil'>;

/** 這個人現在的動作條；沒在做事時是 null（不顯示） */
export function actionBar(u: Source, tick: number): ActionBar | null {
  if (u.status !== 'active') return null;
  if (tick < u.riseUntil) return countdown('down', u.riseUntil, ticks(POISE_RULES.down) + ticks(POISE_RULES.rise), tick);
  if (tick < u.stumbleUntil) return countdown('stumble', u.stumbleUntil, ticks(POISE_RULES.stumble), tick);
  const a = u.action;
  if (!a || a.ticksTotal <= 0) return null;
  const left = clamp01(a.ticksLeft / a.ticksTotal);
  return a.phase === 'windup' ? { kind: 'windup', fill: 1 - left, flash: false } : { kind: 'recovery', fill: left, flash: false };
}

function countdown(kind: 'stumble' | 'down', until: number, total: number, tick: number): ActionBar {
  const elapsed = total - (until - tick);
  if (elapsed < ticks(ACTION_BAR_FLASH)) return { kind, fill: 1, flash: true };
  return { kind, fill: clamp01((until - tick) / total), flash: false };
}
