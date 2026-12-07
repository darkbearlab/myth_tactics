/**
 * 固定版面（設計師在 2026-12-07 決定）：整個遊戲畫面照 1920×1080 排版，連同介面等比例縮放後放進視窗，
 * 比例不同時補黑邊。縮到 MIN_SCALE（1280×720）以下就不再縮小，改成可以捲動。
 */
export const STAGE = { width: 1920, height: 1080 } as const;
/** 最小縮放倍率；1280 ÷ 1920 */
export const MIN_SCALE = 1280 / 1920;

/** 依視窗大小排好舞台；回傳縮放倍率 */
export function fitStage(frame: HTMLElement, stage: HTMLElement): number {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = Math.max(MIN_SCALE, Math.min(w / STAGE.width, h / STAGE.height));
  const sw = STAGE.width * scale;
  const sh = STAGE.height * scale;
  frame.style.width = `${sw}px`;
  frame.style.height = `${sh}px`;
  frame.style.left = `${Math.max(0, (w - sw) / 2)}px`;
  frame.style.top = `${Math.max(0, (h - sh) / 2)}px`;
  stage.style.width = `${STAGE.width}px`;
  stage.style.height = `${STAGE.height}px`;
  stage.style.transform = `scale(${scale})`;
  // 介面裡原本用 vw、vh 的大小，改成依舞台計算
  stage.style.setProperty('--sw', `${STAGE.width / 100}px`);
  stage.style.setProperty('--sh', `${STAGE.height / 100}px`);
  // 縮到下限仍放不下時才可以捲動
  document.documentElement.style.overflow = sw > w + 0.5 || sh > h + 0.5 ? 'auto' : 'hidden';
  return scale;
}
