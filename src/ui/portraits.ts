/**
 * 單位卡上的立繪（設計師在 2026-12-06 要求，用本機 Forge 產生，SPEC §10）。
 * 檔名是英雄編號或兵種代碼，例如 champion.webp、guard.webp；沒有圖的人（目前是怪物）照舊只顯示短名稱。
 */
const FILES = import.meta.glob<string>('../assets/portraits/*.webp', { eager: true, query: '?url', import: 'default' });

const BY_KEY = new Map<string, string>(
  Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.webp'.length), url]),
);

/** 英雄用自己的編號，其他人用兵種代碼 */
export function portraitUrl(key: string): string | null {
  return BY_KEY.get(key) ?? null;
}

/** 有立繪的代碼（給測試檢查有沒有漏） */
export function portraitKeys(): readonly string[] {
  return [...BY_KEY.keys()].sort();
}
