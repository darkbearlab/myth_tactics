/**
 * 血跡、殘肢和粒子特效（設計師在 2026-12-05 要求）。只影響畫面，不影響戰鬥結果；全部是【暫定】值。
 */
export const GORE = {
  /** 粒子上限：一般（血、泥土、煙）和發光（火花、火星）；超過時從最舊的開始取代 */
  maxParticles: 1600,
  maxGlow: 500,
  /** 地上的痕跡（血跡、血泊、泥土）上限；超過時從最舊的開始取代 */
  maxStains: 1800,
  gravity: 9.8,
  /** 被打中：噴出的血滴數（設計師在 2026-12-05 要求軌跡更發散：spread 是左右散開的角度 ±弧度） = 傷害佔最大生命的比例 × perHp，至少 min、最多 max */
  spray: { perHp: 50, min: 5, max: 26, speed: [1, 5], up: [0.4, 3.4], size: [0.035, 0.07], spread: 1.6 },
  /** 陣亡後屍體下面慢慢擴大的血泊：半徑（乘上身高 / 1.8）、擴大秒數 */
  pool: { radius: [0.45, 0.7], seconds: 5, blots: 4 },
  /** 爆炸：火花、煙、泥土塊的數量（乘上半徑 / 3），以及地上泥土的範圍（乘上半徑） */
  blast: { sparks: 34, smoke: 12, dirt: 28, dirtRing: 0.7 },
  /** 盾擋下：火花數 */
  block: { sparks: 7 },
  /**
   * 陣亡時被砍斷、炸碎（SPEC §10）：
   * 爆炸傷害達到最大生命的 gibRatio 就整個炸碎；近戰的斷肢機率 = base + 傷害比例，最多 max。
   * 斷頭和左右手的比例；弓箭不會斷肢
   */
  sever: { gibRatio: 0.3, base: 0.15, max: 0.8, head: 0.4 },
  /** 殘肢：飛出的速度、往上的速度、旋轉速度（弧度／秒）、彈跳時保留的速度、多慢就停下 */
  gib: { blastSpeed: [3, 7], blastUp: [3, 6.5], cutSpeed: [1.2, 2.6], cutUp: [1.8, 3], spin: [5, 14], bounce: 0.3, friction: 0.55, rest: 0.4 },
  /** 斷口噴血的時間（秒）、每秒的血滴數；殘肢在空中每秒留下的血滴數 */
  stump: { seconds: 1.4, rate: 26 },
  trail: { rate: 14 },
  /**
   * 陣亡時往哪裡倒（設計師在 2026-12-07 要求）：打來的方向在正前方 ±frontArc 內往後倒、正後方 ±frontArc 內往前倒，
   * 其他往側面倒；爆炸沒有炸碎、或近戰傷害達到最大生命的 flyRatio 就被擊飛
   */
  fall: { frontArc: Math.PI / 4, flyRatio: 0.3 },
  /** 燒著的引信每秒冒出的火星數 */
  fuse: 18,
  /** 隊長奮戰時身邊每秒冒出的火星數 */
  aura: 30,
  colors: {
    blood: 0x5e100c,
    bloodDark: 0x360806,
    /** 怪物的血：發黑、偏褐 */
    ichor: 0x3a2412,
    dirt: 0x4f3d29,
    smoke: 0x6f6a64,
    spark: 0xffd26a,
    ember: 0xff7a2a,
    /** 盾擋下時的金屬火花 */
    steel: 0xfff2c8,
  },
} as const;

export type Range = readonly [number, number];
