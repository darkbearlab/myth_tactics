/**
 * 分組和潰散（SPEC §17）。全部是【暫定】佔位值。長度是公尺，時間是拍數（30 拍＝1 秒）。
 */

/**
 * 隊長陣亡後，隊員往哪裡逃：
 * - scatter：亂逃，往背離最近敵人的方向跑
 * - home：跑回開場的進入點，到達後原地待命
 * - join：看得到我方其他隊長時跑過去加入；看不到時先照 scatter 移動
 */
export type RoutTendency = 'scatter' | 'home' | 'join';

export const ROUT_TENDENCIES: readonly RoutTendency[] = ['scatter', 'home', 'join'];

export const ROUT_RULES = {
  /** 每隔幾拍重新決定往哪裡逃；每個人錯開 */
  rethinkTicks: 30,
  /** 亂逃時，每次往前跑多遠 */
  runDistance: 10,
  /** 最近的敵人比這個距離還遠時，亂逃的人就停下來 */
  calmDistance: 30,
  /** 投靠：看得到這個距離內的隊長才會跑過去 */
  joinSight: 22,
  /** 投靠：走到隊長身邊這個距離內（中心距離）就正式加入 */
  joinDistance: 3,
  /** 回入口：離進入點這麼近就算到達 */
  homeArrive: 4,
} as const;

/**
 * 指揮範圍（設計師在 2026-12-04 同意）【暫定】：
 * 隊員離自己的隊長在 radius 公尺內時，失衡門檻加上 poise，失衡恢復速度乘上 recover。範圍外不扣分。
 */
export const COMMAND_RULES = {
  radius: 10,
  poise: 1,
  recover: 2,
} as const;
