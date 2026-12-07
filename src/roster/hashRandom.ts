/** 用整數算出 [0, 1) 的亂數；同樣的輸入永遠同樣的結果（世界地圖和騎士的系列任務共用） */
export function hashRandom(...parts: readonly number[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) {
    h = Math.imul(h ^ (p | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296;
}
