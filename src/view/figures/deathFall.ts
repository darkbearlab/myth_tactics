import type { Vec3 } from '../../sim/math';
import { GORE } from '../fx/goreConfig';

/**
 * 陣亡時往哪裡倒（設計師在 2026-12-07 要求：倒地不要只有一種）。只影響畫面。
 * classic 是原本往後倒的動作，back 是另一種往後倒；fly 是被擊飛。
 */
export type DeathFall = 'classic' | 'back' | 'fwd' | 'left' | 'right' | 'fly';

/** 致命一擊：種類、傷害，以及從哪裡來（攻擊者或爆炸的位置，sim 座標；不知道是 null） */
export interface FallBlow {
  readonly by: 'melee' | 'projectile' | 'blast' | 'burn';
  readonly amount: number;
  readonly from: Pick<Vec3, 'x' | 'y'> | null;
}

export interface FallChoice {
  readonly fall: DeathFall;
  /** 被擊飛時轉身面向打來的方向，才會往遠離的方向飛；其他時候是 null（維持原本的朝向） */
  readonly facing: number | null;
}

/** 每個人固定的 0～1 亂數（畫面用，不碰 sim 的亂數） */
function hash(id: number, salt: number): number {
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) ^ salt;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 兩種往後倒輪流用，看起來不會一模一樣 */
const backward = (id: number): DeathFall => (hash(id, 3) < 0.5 ? 'classic' : 'back');

/**
 * 依致命一擊決定倒法：sim 的角度從東往北增加，朝向 facing 時右手邊是順時針 90°。
 * 從前面打來往後倒、從背後往前倒、從左邊打來往右倒、從右邊打來往左倒；
 * 很重的一擊（爆炸沒有炸碎、或近戰傷害達到最大生命的 flyRatio）被擊飛。
 */
export function chooseFall(id: number, maxHp: number, at: Pick<Vec3, 'x' | 'y'>, facing: number, blow: FallBlow | null): FallChoice {
  const F = GORE.fall;
  if (!blow || !blow.from || blow.by === 'burn') return { fall: backward(id), facing: null };
  const dx = blow.from.x - at.x;
  const dy = blow.from.y - at.y;
  if (Math.hypot(dx, dy) < 1e-3) return { fall: backward(id), facing: null };
  const toward = Math.atan2(dy, dx);
  const heavy = blow.by === 'blast' || (blow.by === 'melee' && blow.amount >= maxHp * F.flyRatio);
  if (heavy) return { fall: 'fly', facing: toward };
  // 打來的方向相對於面向：正的是左邊
  let rel = toward - facing;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  const a = Math.abs(rel);
  if (a <= F.frontArc) return { fall: backward(id), facing: null };
  if (a >= Math.PI - F.frontArc) return { fall: 'fwd', facing: null };
  return { fall: rel > 0 ? 'right' : 'left', facing: null };
}
