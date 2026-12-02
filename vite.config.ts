import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // 只接受本機連線；連接埠被占用時直接報錯，不默默換成別的。
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  preview: { host: '127.0.0.1', port: 4180, strictPort: true },
  // three.js 本身約 700 kB；這是本機原型，不為了消除警告拆檔。
  build: { chunkSizeWarningLimit: 1000 },
  // 有幾項測試要跑完整場戰鬥，電腦忙碌時可能超過預設的 5 秒；只放寬時間，不改任何比對條件
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
