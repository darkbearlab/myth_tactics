/** 戰鬥規則。全部是【暫定】佔位值。長度是公尺、角度是弧度、時間是拍數（30 拍＝1 秒）。 */

export const MELEE_RULES = {
  /** 命中率＝攻擊者的命中 − 目標的防禦，並限制在這個範圍內 */
  minChance: 0.1,
  maxChance: 0.95,
  /** 出手時，目標可以比攻擊距離再遠這麼多 */
  releaseTolerance: 0.25,
  /** 出手時，目標必須在面前這個角度內（單側） */
  facingAngle: 1,
  /** 單位快速轉向時，視為來不及舉盾（每拍弧度） */
  fastTurn: 0.06,
  /** 攻擊方向和目標面向的夾角：超過 sideAngle 算側面，超過 rearAngle 算背後 */
  sideAngle: 1.05,
  rearAngle: 2.09,
  /** 從側面和背後攻擊：命中率加多少、傷害乘多少 */
  side: { hit: 0.15, damage: 1.25 },
  rear: { hit: 0.25, damage: 1.5 },
  /**
   * 爆擊（設計師在 2026-12-06 要求）：命中骰擲出 1～5（亂數小於 chance）時，傷害乘上 damage。
   * 爆擊一定算命中（命中率最低 10%）；被盾牌擋下就沒有傷害。傷害事件會標記 crit，之後的額外效果從這裡接【暫定】
   */
  crit: { chance: 0.05, damage: 2 },
  /** 被圍攻：每多一名敵人同時近戰攻擊，防禦降低多少、格擋率乘上多少，以及下限 */
  crowdDefense: 0.08,
  crowdMaxDefenseLoss: 0.3,
  crowdBlock: 0.75,
  crowdMinBlock: 0.25,
  /** 攻擊距離再加上這麼多，仍算在圍攻 */
  crowdSlack: 0.6,
} as const;

export const PROJECTILE_RULES = {
  gravity: 9.8,
  /** 每拍把彈道切成幾段；每段和實際弧線的誤差不到 1 mm */
  substeps: 2,
  /** 飛超過這麼久就移除（拍） */
  maxAge: 240,
  /** 離手這段距離內，不會碰到射手和發射當下緊鄰的隊友 */
  safeDistance: 1.8,
  /** 發射時，中心距離在這個範圍內的隊友算緊鄰 */
  neighborDistance: 1.3,
} as const;

export const AIM_RULES = {
  /** 瞄準目標身高的這個比例 */
  aimHeight: 0.6,
  /** 預判目標位置時，反覆計算幾次 */
  leadSteps: 3,
  /** 檢查彈道時，每一段的時間（秒） */
  traceStep: 0.1,
  /** 離目標這麼近時，碰到地面也算射得到 */
  arriveSlack: 1,
  /** 彈道經過目標後，再往前檢查多遠，避免射偏時打到後方隊友 */
  overshoot: 2.5,
  /** 誤傷風險超過這個值就不射（0～1） */
  maxFriendlyRisk: 0.3,
} as const;

export const BLAST_RULES = {
  /** 爆炸中心從碰撞點退開多遠，以及至少離地多高 */
  pullBack: 0.1,
  lift: 0.25,
  /** 檢查掩護時，使用身高的這些比例 */
  bodySamples: [0.25, 0.5, 0.9],
  /** 檢查是否會炸到隊友時，範圍再加上「散布半徑 × 這個值」 */
  spreadMargin: 0.5,
  /** 炸藥放在身體前方多遠（從身體邊緣計算） */
  chargeOffset: 0.4,
  /** 炸藥放好多久後，附近的人開始躲開（拍）；放置者會立刻離開 */
  noticeTicks: 35,
  /** 躲開時，除了爆炸半徑，還要再離開多遠 */
  fleeMargin: 1,
} as const;

/** 游擊：會射擊的人被近戰敵人靠近時往後退（設計師在 2026-12-07 要求，SPEC §5.4）；數值【暫定】 */
export const SKIRMISH_RULES = {
  /** 近戰敵人離自己這麼近時後退（兩人身體邊緣之間，公尺） */
  trigger: 4,
  /** 往後退多遠（公尺） */
  retreat: 6,
  /** 身後能走的距離不到這麼多時，不退（公尺） */
  minRetreat: 2,
} as const;

/** 單位自己決定怎麼戰鬥 */
export const ENGAGE_RULES = {
  /** 每隔幾拍重新選擇目標；依編號錯開 */
  thinkInterval: 8,
  /** 待命時，近戰單位會迎戰離站位這麼近的敵人 */
  guardRadius: 4,
  /** 待命時，最多離開站位多遠 */
  guardLeash: 2.5,
  /** 主動姿態時，追擊離自己這麼近的敵人；追到後再從新的位置算（SPEC §5.4）【暫定】 */
  aggressiveChase: 20,
  /** 攻擊移動接戰後，最多追多遠 */
  assaultRadius: 14,
  /** 攻擊移動時，近戰單位離敵人這麼近就接戰 */
  contactRadius: 9,
  /** 攻擊移動時，只有弓手的隊伍離敵人這麼近就接戰 */
  archerContactRadius: 25,
  /** 附近沒有敵人多久後，繼續前進 */
  calmTicks: 45,
  /** 選目標時，每多一名隊友在打他，就視為遠了這麼多 */
  crowdPenalty: 0.9,
  /** 怪物選目標時，有「平民」標籤的人視為近了這麼多公尺（SPEC §24）【暫定】 */
  baitPull: 6,
  /** 敵人離弓手這麼近時，弓手改用近戰（兩人身體邊緣之間的距離） */
  archerMeleeRange: 1,
  /** 沒有射擊機會時，隔多久才重新計算彈道（拍） */
  archerRetry: 20,
  /** 弓手每次最多比較幾個目標 */
  archerCandidates: 3,
} as const;

/** 失衡（SPEC §7.6，設計師在 2026-12-09 同意）。全部【暫定】 */
export const POISE_RULES = {
  /** 每秒恢復多少失衡值 */
  recover: 0.5,
  /** 累積到門檻時踉蹌幾秒：不能移動和攻擊 */
  stumble: 0.5,
  /** 單次攻擊的失衡值達到門檻的這個倍數就倒地 */
  knockRatio: 2,
  /** 倒地躺幾秒，再花幾秒爬起來 */
  down: 1.5,
  rise: 1,
  /** 爬起來後幾秒內不會再被擊倒（踉蹌照常） */
  knockImmune: 2,
  /** 倒地時受到的傷害倍數 */
  downDamage: 1.3,
  /** 被爆炸擊倒時往外推多遠（公尺） */
  blastPush: 1.5,
} as const;
