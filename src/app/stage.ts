/**
 * 固定版面（設計師在 2026-12-07 決定）：整個遊戲畫面照 1920×1080 排版，連同介面等比例縮放後放進視窗，
 * 比例不同時補黑邊。視窗再小也照樣等比例縮小，永遠不出現捲軸（設計師在 2026-12-08 要求）。
 */
export const STAGE = { width: 1920, height: 1080 } as const;

/** 依視窗大小排好舞台；回傳縮放倍率 */
export function fitStage(frame: HTMLElement, stage: HTMLElement): number {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = Math.max(0.01, Math.min(w / STAGE.width, h / STAGE.height));
  const sw = STAGE.width * scale;
  const sh = STAGE.height * scale;
  frame.style.width = `${sw}px`;
  frame.style.height = `${sh}px`;
  frame.style.left = `${(w - sw) / 2}px`;
  frame.style.top = `${(h - sh) / 2}px`;
  stage.style.width = `${STAGE.width}px`;
  stage.style.height = `${STAGE.height}px`;
  stage.style.transform = `scale(${scale})`;
  // 介面裡原本用 vw、vh 的大小，改成依舞台計算
  stage.style.setProperty('--sw', `${STAGE.width / 100}px`);
  stage.style.setProperty('--sh', `${STAGE.height / 100}px`);
  return scale;
}
