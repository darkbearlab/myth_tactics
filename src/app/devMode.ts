/** 開發模式：網址加 ?dev 時，入口選單多出封存和技術測試，戰鬥選單多出開發工具 */
export const DEV_MODE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('dev');
