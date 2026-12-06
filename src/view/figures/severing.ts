import { GORE } from '../fx/goreConfig';
import { BONE, BONE_ARROW, BONE_STRING_BOTTOM, BONE_STRING_TOP } from './pose';

/** 陣亡時怎麼死：整個炸碎、斷頭、斷左手、斷右手，或完整倒下 */
export type Cut = 'gib' | 'head' | 'armL' | 'armR' | null;

/** 致命的那一下 */
export interface KillingBlow {
  readonly by: 'melee' | 'projectile' | 'blast' | 'burn';
  readonly amount: number;
}

/** 0～1 的固定雜湊：同一個人每次的結果都一樣，不用亂數 */
function hash(id: number, salt: number): number {
  let h = Math.imul(id ^ 0x5bd1e995, 0x27d4eb2d) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * 依致命的那一下決定怎麼死（SPEC §10）：爆炸傷害夠大就炸碎；近戰依傷害有機會斷頭或斷手；箭不會斷肢。
 * 只是畫面，結果只看單位編號和傷害，不用亂數
 */
export function decideCut(id: number, maxHp: number, blow: KillingBlow | null): Cut {
  if (!blow) return null;
  const S = GORE.sever;
  const ratio = blow.amount / maxHp;
  if (blow.by === 'blast') return ratio >= S.gibRatio ? 'gib' : null;
  if (blow.by !== 'melee') return null;
  if (hash(id, 1) >= Math.min(S.max, S.base + ratio)) return null;
  const which = hash(id, 2);
  if (which < S.head) return 'head';
  return which < S.head + (1 - S.head) / 2 ? 'armL' : 'armR';
}

const BOW_BONES = new Set<number>([BONE.bow, BONE_STRING_TOP, BONE_STRING_BOTTOM, BONE_ARROW]);

/**
 * 斷下來的骨頭分成幾塊一起飛：回傳每根骨頭屬於哪一塊（-1 代表留在身上）。
 * 斷手時上臂、前臂和手是同一塊；炸碎時每根骨頭各自飛出，弓整把是一塊
 */
export function cutGroups(cut: Cut, boneCount: number): number[] {
  const groups = new Array<number>(boneCount).fill(-1);
  if (cut === 'head') groups[BONE.head] = 0;
  else if (cut === 'armL') {
    for (const b of [BONE.armL, BONE.foreL, BONE.handL]) groups[b] = 0;
    // 左手拿的盾和弓跟著掉下來
    groups[BONE.shield] = 1;
    for (let b = 0; b < boneCount; b++) if (BOW_BONES.has(b) || b >= BONE.bowSeg) groups[b] = 2;
  } else if (cut === 'armR') {
    for (const b of [BONE.armR, BONE.foreR, BONE.handR]) groups[b] = 0;
    groups[BONE.weapon] = 1;
  } else if (cut === 'gib') {
    for (let b = 0; b < boneCount; b++) groups[b] = BOW_BONES.has(b) || b >= BONE.bowSeg ? BONE.bow : b;
  }
  return groups;
}

/** 斷口在哪根骨頭的原點（脖子、肩膀），用來噴血 */
export function stumpBone(cut: Cut): number | null {
  if (cut === 'head') return BONE.head;
  if (cut === 'armL') return BONE.armL;
  if (cut === 'armR') return BONE.armR;
  return null;
}
