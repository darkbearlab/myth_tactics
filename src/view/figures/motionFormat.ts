/** 方塊人動作資料（motionData.json）的格式；tools/bakeMotion.ts 產生，motion.ts 讀取 */
export type ClipId =
  | 'idle' | 'walk' | 'jog' | 'run' | 'guardReady' | 'slash' | 'thrust' | 'draw' | 'death'
  | 'kneel' | 'toss' | 'overhead'
  /** 依致命一擊的方向倒地（設計師在 2026-12-07 要求）：往前、往後、往左、往右，以及被擊飛 */
  | 'deathFwd' | 'deathBack' | 'deathLeft' | 'deathRight' | 'deathFly'
  /** 怪物（Mixamo 的 Mutant 系列） */
  | 'mIdle' | 'mWalk' | 'mRun' | 'mSwipe' | 'mPunch' | 'mLeap' | 'mDeath'
  /** 大劍士（Mixamo 的 Great Sword 系列） */
  | 'gsIdle' | 'gsWalk' | 'gsRun' | 'gsBlock' | 'gsSlash' | 'gsImpact';

export interface MotionClip {
  readonly source: string;
  readonly loop: boolean;
  readonly duration: number;
  /** 一格一個姿勢，每格 SAMPLE_SIZE 個數字 */
  frames: number[][];
  /** 走路、小跑：一個循環（左右各一步）前進的距離（公尺） */
  cycle?: number;
  /** 出手：打中（或拉滿、放手）的那一刻在動作裡的位置 0～1 */
  hit?: number;
  /** 撲擊：起跳和落地在動作裡的位置 0～1 */
  leap?: readonly [number, number];
}

export interface MotionData {
  readonly note: string;
  readonly fps: number;
  readonly clips: Record<ClipId, MotionClip>;
}

/** 每格資料裡各個方向從第幾個數字開始（每個方向 3 個數字） */
export const SLOT = {
  pelvisAt: 0, pelvisUp: 3, pelvisFwd: 6, chestUp: 9, chestFwd: 12, headUp: 15, headFwd: 18,
  /** 上臂、前臂、手、拇指方向 */
  armL: 21, armR: 33,
  /** 大腿、小腿、腳掌朝上、腳掌朝前 */
  legL: 45, legR: 57,
} as const;
export const SAMPLE_SIZE = 69;

