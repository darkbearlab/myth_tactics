/** 移動、行軍和碰撞資料。全部是【暫定】佔位值。 */

/** 坡度（SPEC §3.3）。坡度＝高度變化 ÷ 水平距離，上坡是正值。 */
export const SLOPE = {
  /** 超過這個角度就不能走（度） */
  maxDegrees: 40,
  /** 上坡時，速度減少「坡度 × 這個值」 */
  uphillLoss: 0.8,
  minFactor: 0.35,
  /** 下坡時，速度增加「坡度 × 這個值」 */
  downhillGain: 0.25,
  maxFactor: 1.1,
} as const;

/** 行軍（SPEC §6.3）。長度是公尺，時間是拍數（30 拍＝1 秒）。 */
export const MARCH = {
  /**
   * 長距離移動時，是否先整隊再沿同一條路推進。
   * false：每個人各自直接走到自己的站位，近的人先到（設計師在 2026-12-02 要求）【暫定】
   */
  keepFormation: false,
  /** 比這更近、而且中間沒有障礙時，直接走到站位，不用行軍；大家會放慢配合，一起到達 */
  directDistance: 6,
  /** 行軍時，有這個比例以下的站位碰到障礙物或陡坡，仍維持原本的陣型；碰到的人會走在旁邊能走的地方 */
  blockedSlots: 0.25,
  /** 離終點這麼近時，整隊開始轉向最後要面對的方向，到達時就已經排好 */
  finalTurn: 8,
  /** 直接走去站位時，離站位最近的人至少用最慢的人這個比例的速度，不會走得太慢 */
  paceFloor: 0.35,
  /** 離主要部隊超過這個距離的人，各自走到站位 */
  stragglerDistance: 20,
  /** 隊伍速度＝最慢的人 × 這個值，讓落後的人追得上 */
  speedRatio: 0.92,
  /** 整隊轉向的速度（弧度／秒） */
  turnRate: 0.9,
  /** 落後超過 lagSlow 就放慢，超過 lagStop 就停下來等 */
  lagSlow: 1.2,
  lagStop: 2.5,
  /** 等待時，這麼久都沒有更接近就繼續前進 */
  maxWaitTicks: 120,
  /** 提前多遠檢查前方能不能維持陣型 */
  lookahead: 6,
  /** 臨時縱隊的前後間隔，以及左右最多偏移多少 */
  columnSpacing: 0.8,
  columnLateral: 0.45,
  /** 每隔幾拍檢查交換站位能不能縮短總距離 */
  swapInterval: 10,
  /** 交換站位至少要縮短這麼多（距離平方），避免來回交換 */
  swapGain: 0.25,
  /** 最後的安全限制：就位超過這麼久，還沒到的人就停在原地。一般會先由 stuckGiveUp 處理。 */
  formTimeoutTicks: 3600,
} as const;

/** 個人移動和碰撞（SPEC §6.5） */
export const BODY_RULES = {
  /** 離站位這麼近就算抵達 */
  arriveDistance: 0.05,
  /** 待命時被推離站位超過這個距離，就會走回去 */
  returnDistance: 0.3,
  /** 被推開後，等這麼久才走回去（拍） */
  returnDelayTicks: 30,
  /** 就位並面向正確方向多久後站穩（拍） */
  braceTicks: 30,
  /** 這個距離內有隊友正在移動時，先不站穩，以免把他圍住（公尺，從中心計算） */
  braceClearance: 1.4,
  /** 被擋住時，離站位這麼近就把目前位置當成站位（公尺） */
  settleDistance: 1.5,
  /** 站穩時，面向最多可以偏差多少（弧度） */
  braceAngle: 0.1,
  /** 被隊友請開時，一拍最多移動多遠 */
  maxYieldPerTick: 0.3,
  /** 直線走不通多久後，另外找路（拍） */
  detourAfterTicks: 10,
  /** 每隔多久檢查有沒有前進，以及至少要移動多遠（拍／公尺） */
  stuckCheckTicks: 30,
  stuckDistance: 0.3,
  /** 連續幾次沒有前進後：可以請移動中的隊友讓開、和不同兵種換位、改走別條路、放棄 */
  stuckPush: 1,
  /** 卡住這麼多次後，可以和不同兵種的隊友交換站位 */
  stuckSwap: 2,
  stuckRepath: 2,
  stuckGiveUp: 8,
} as const;

/** 站位（SPEC §6.2） */
export const SLOT_RULES = {
  /** 同一隊的兩個站位至少相隔多遠 */
  minGap: 0.78,
  /** 大型單位旁邊，兩人的身體之間至少留這麼多空隙 */
  bodyGap: 0.08,
  /** 和其他部隊的站位至少相隔多遠；要夠一個人通過，以免後到的人被堵住 */
  otherGap: 1.5,
  /** 原本的站位不能用時，最多在多遠內找替代位置 */
  searchRadius: 6,
} as const;

/** 陣亡後的補位（SPEC §6.3）：只找同方向、站在正後方附近的人 */
export const REFILL = {
  minBehind: 0.6,
  maxBehind: 2.6,
  maxSide: 0.9,
  sameFacing: 0.3,
  /** 補位的人附近這個距離內不能有敵人 */
  safeDistance: 2.5,
} as const;
