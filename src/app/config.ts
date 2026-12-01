/** 啟動和測試設定。不影響 sim 的規則。 */
export const APP_CONFIG: {
  readonly defaultSeed: number;
  readonly allowPause: boolean;
  readonly slowSpeed: number;
  readonly maxStepsPerFrame: number;
  readonly hudIntervalMs: number;
  readonly rollingSamples: number;
} = {
  defaultSeed: 1,
  /** SPEC §0.4 第 2 項：試玩時可以關閉暫停，用來比較 */
  allowPause: true,
  slowSpeed: 0.5,
  /** 每幀最多推進幾拍，避免卡頓後一次補太多 */
  maxStepsPerFrame: 5,
  /** 畫面數據多久更新一次（毫秒） */
  hudIntervalMs: 250,
  /** 即時數據使用最近幾筆資料 */
  rollingSamples: 120,
};

/** 版本編號：線上版是 commit 的前 7 碼，本機版是 local */
export const BUILD_ID = import.meta.env.VITE_BUILD_ID?.slice(0, 7) || 'local';

/** 畫面效能驗收條件（SPEC §14） */
export const BENCHMARK = {
  warmupSeconds: 10,
  measureSeconds: 60,
  width: 1920,
  height: 1080,
  /** 60 fps 的標準，已預留螢幕更新和計時的小誤差；真正漏掉一幀會出現約 33 ms */
  minAverageFps: 59.5,
  maxP95FrameMs: 17.2,
} as const;
