/**
 * 人形單位的比例和裝備尺寸（只影響畫面）。每個數字都有真實的來源，不憑感覺調：
 *
 * 人體比例：Drillis & Contini（1966）的身高比例，
 *   圖見 Penn State OPEN Design Lab：https://www.openlab.psu.edu/design-tools-proportionality-constants/
 *   （肩 0.818、肘 0.630、腕 0.485、髖 0.530、膝 0.285、踝 0.039、肩寬 0.259、臀寬 0.191、
 *    上臂 0.186、前臂 0.146、手 0.108）。頭高 0.130、腳長 0.152 取自同一套比例（Winter《Biomechanics
 *   and Motor Control of Human Movement》第 4 章的完整版）。
 * 身體厚度（圖上沒有）用一般成年男性的量測值：胸深約 25 cm、胸寬約 33 cm、頭寬約 15.5 cm、頭長約 20 cm。
 *
 * 裝備（紐約大都會博物館館藏的實物尺寸）：
 *   盾衛的大盾：Infantry Shield (Pavise)，約 1450 年，波希米亞，高 107.95、寬 52.07 cm（館藏 23333）
 *   鐵盔：War Hat，15 世紀晚期，西班牙，高 24.8、寬 25.6、深 33 cm（館藏 23092）
 *   長戟：Halberd，15 世紀初，瑞士，全長 196.5 cm，戟頭 44.4 cm，寬 20.3 cm（館藏 32350）
 *   單手劍：Sword，約 1450 年，西歐，全長 94.3 cm，劍身 79.1 cm，護手寬 14 cm（館藏 27458）
 *   長弓：瑪麗玫瑰號出水的長弓 1.87～2.11 m、平均 1.98 m；箭的拉距 71～76 cm（Mary Rose Trust）
 *   輕裝手的彎刀：Falchion，約 1490 年，威尼斯，全長 91.4 cm（館藏 24904）
 *   輕裝手的小圓盾：Buckler，約 1500 年，威爾斯 Wrexham，直徑 36.2 cm（館藏 27942）
 *   擲彈兵的陶罐榴彈：Spheroconical Vessel，9～10 世紀，伊朗，高 16、直徑 13 cm（館藏 449918）
 *   爆破兵的鎬（威爾斯國家博物館 Museum Wales 的工具，年代未標）：鎬頭 92.34I 長 33 cm；
 *     Blandon 的單尖鎬 93.84 全長 74.4 cm
 *   大劍士的雙手大劍：Two-Handed Sword，約 1560 年，德國南部（慕尼黑？），全長 182.8、劍身 132、護手寬 52.4 cm（館藏 14.25.951）
 * 騎士（SPEC §19.7）分兩個時代：十字軍時期（約 1190～1250）和亞金科特（1415）。
 *   長劍：Hand-and-a-Half Sword，15 世紀，歐洲（可能是英國），全長 122.9、劍身 93.7、護手寬 25.4 cm（大都會 14.25.1196）
 *   有面甲的盆盔：Visored Bascinet，約 1400 年，高 33、寬 22.9、深 34.9 cm（大都會 29.156.65）
 *   大頭盔：約 1250～1300 年的筒形大頭盔，高 37、長 26、寬 22 cm（Armae HL214 依實物仿製；沒有找到有尺寸的原件）
 *   三角盾：亨利五世葬禮用品中的椴木盾，62 × 49 cm（Curry & Jenkins《The Funeral Achievements of Henry V at Westminster Abbey》第 7 章）
 *   長柄斧（poleaxe）：柄長 1.5～2 m（myArmoury 的 Higgins 館藏長柄斧專文），取 1.8 m
 *   外觀：十字軍時期是鎖子甲、罩袍和大頭盔（World History Encyclopedia 的 13 世紀重演照片，Manfred Richter，CC BY 4.0；
 *   UWM Carlin〈Clothing, Armor, and Weapons of a Mid Thirteenth-Century English Knight〉）；亞金科特是全身板甲、
 *   鎖子護頸的盆盔和貼身的短罩袍（英國國家檔案館 Agincourt 600 的著裝示範）。
 * 湖的化身是虛構的魔法角色，設計師同意用 AI 圖當參考（本機 local-assets/reference/maiden_ai_ref.png，不進 repo）：
 *   白色兜帽、灰色長袍、深青色的內襯和衣緣、麻繩腰帶和流蘇、寬袖、赤腳、手上一團湖水。
 * 大劍士的外觀參考 Daniel Hopfer 的版畫 Five German Soldiers（約 1520～36 年，館藏 51.501.395）：
 *   開衩的蓬袖和蓬褲、插羽毛的寬扁帽，長兵器扛在肩上。
 * 輕裝手的外觀另參考大都會博物館的 Medallion with Two Young Warriors with Falchions and Bucklers
 *   （約 1240～60 年，法國，館藏 464206）：短上衣、沒有盔甲，一手彎刀、一手小圓盾。
 * 巨人和怪物（雜兵、壯漢、疾行者、撲倒者）是虛構的，用同一套人體比例，整個人依 sim 的身高放大縮小，
 *   壯漢和巨人另外加粗。怪物是殭屍和食屍鬼的樣子：腐爛或死白的皮膚、瘀青、骨刺和露出的肋骨，沒有參考圖。
 *
 * 外觀參考（真人重演的實拍照片，都在 Wikimedia Commons，有相機拍攝時間）：
 *   長柄手：The Black Company at Lostfest, Lostwithiel, Cornwall - May 2024（CC0）：鐵盔、胸甲、長柄
 *   弓手：Tewkesbury Medieval Festival 2009 - Archers（CC BY 2.0）：無簷盔、代表顏色的外衣、比人高的長弓
 *   盾衛：Lithuanian soldiers during the Battle of Žalgiris reconstruction（GFDL）：一排立起的大盾
 *
 * 座標：原點在兩腳中間的地面，+x 是面向、+y 往上、+z 是右側（和 unitsLayer 相同）。
 */

/** 身高（不含頭盔）。加上頭盔約 1.8 m，等於 sim 的 bodyHeight */
export const STATURE = 1.72;

/** Drillis & Contini 的身高比例 */
export const RATIO = {
  ankle: 0.039,
  knee: 0.285,
  hip: 0.53,
  shoulder: 0.818,
  head: 0.13,
  shoulderWidth: 0.259,
  hipWidth: 0.191,
  upperArm: 0.186,
  forearm: 0.146,
  hand: 0.108,
  foot: 0.152,
} as const;

/** 由比例換算的長度（公尺） */
export const BODY = {
  hipY: RATIO.hip * STATURE,
  shoulderY: RATIO.shoulder * STATURE,
  chinY: (1 - RATIO.head) * STATURE,
  thigh: (RATIO.hip - RATIO.knee) * STATURE,
  shin: (RATIO.knee - RATIO.ankle) * STATURE,
  ankleY: RATIO.ankle * STATURE,
  upperArm: RATIO.upperArm * STATURE,
  forearm: RATIO.forearm * STATURE,
  hand: RATIO.hand * STATURE,
  foot: RATIO.foot * STATURE,
  /** 兩肩關節的距離約是肩寬扣掉上臂的厚度 */
  shoulderHalf: (RATIO.shoulderWidth * STATURE) / 2 - 0.03,
  /** 兩髖關節中心約相距 18 cm；0.191 是兩側髖部外緣的寬度 */
  hipHalf: 0.09,
  hipWidth: RATIO.hipWidth * STATURE,
  /** 腰椎彎曲的位置，離髖關節多高 */
  waist: 0.1,
  /** 一般成年男性的身體厚度（公尺） */
  chestDepth: 0.25,
  chestWidth: 0.33,
  headWidth: 0.155,
  headLength: 0.2,
} as const;

/** 裝備的實物尺寸（公尺），出處見檔案開頭 */
export const GEAR = {
  pavise: { height: 1.08, width: 0.52, curve: 0.127 },
  warHat: { height: 0.248, width: 0.256, depth: 0.33 },
  halberd: { length: 1.965, head: 0.444, width: 0.203 },
  sword: { length: 0.943, blade: 0.791, guard: 0.14 },
  longbow: { length: 1.98, draw: 0.76, brace: 0.15 },
  falchion: { length: 0.914, blade: 0.77, guard: 0.14 },
  buckler: { diameter: 0.362 },
  grenade: { height: 0.16, diameter: 0.13 },
  pick: { length: 0.744, head: 0.33 },
  greatsword: { length: 1.828, blade: 1.32, guard: 0.524 },
  // 民兵的長矛【暫定】：一般步兵矛的長度，還沒有對照實物
  spear: { length: 2.1, head: 0.3 },
  // ───── 騎士（出處見檔案開頭） ─────
  longsword: { length: 1.229, blade: 0.937, guard: 0.254 },
  poleaxe: { length: 1.8, head: 0.4 },
  heater: { height: 0.62, width: 0.49 },
  greatHelm: { height: 0.37, depth: 0.26, width: 0.22 },
  bascinet: { height: 0.33, depth: 0.349, width: 0.229 },
  // 林中騎士的標槍【暫定】：還沒有對照實物
  javelin: { length: 1.2 },
} as const;

/** 顏色代號：team 會換成敵我的顏色，trim 換成敵我的跳色（設計師在 2026-12-05 要求） */
export type Paint =
  | 'team' | 'trim' | 'skin' | 'pad' | 'steel' | 'dark' | 'leather' | 'wood' | 'hose' | 'string' | 'hide' | 'bone' | 'clay'
  | 'rot' | 'ashen' | 'bruise' | 'gore' | 'glow' | 'mail' | 'brass' | 'wool' | 'lake' | 'water'
  | 'white' | 'black' | 'gold' | 'violet' | 'navy' | 'russet' | 'tan';

export const PAINT: Readonly<Record<Exclude<Paint, 'team' | 'trim'>, number>> = {
  skin: 0xc59a7c,
  pad: 0xa89d84,
  steel: 0x9aa3a9,
  dark: 0x5d6266,
  leather: 0x6b4a2f,
  wood: 0x6e5538,
  hose: 0x3d3a36,
  string: 0xe4dcc4,
  /** 怪物的皮膚、角和爪、燒過的陶 */
  hide: 0x7b7d6a,
  bone: 0xd9d0b4,
  clay: 0xa5714a,
  /** 怪物（設計師在 2026-12-05 要求殭屍、食屍鬼的配色）：腐爛的灰綠、死白、瘀青、乾掉的血、混濁發黃的眼睛 */
  rot: 0x76825f,
  ashen: 0xa8a48a,
  bruise: 0x574857,
  gore: 0x6a2520,
  glow: 0xd9cc5c,
  /** 鎖子甲比板甲暗一點；黃銅的鑲邊 */
  mail: 0x7a8085,
  brass: 0xb08d3c,
  /** 湖的化身：灰色毛料長袍、深青的內襯、手上的湖水 */
  wool: 0x8f8c86,
  lake: 0x2f4f7a,
  water: 0x8fd0e0,
  /** 英雄的個人配色（設計師在 2026-12-06 要求：英雄不用派系色，只要避開敵方的紅和玉綠） */
  white: 0xc9c0a8,
  black: 0x2b2b30,
  gold: 0x9c7a2e,
  violet: 0x4a3a66,
  navy: 0x263759,
  russet: 0x7a5432,
  tan: 0x9a8466,
};

/** 隊長整個人放大這麼多（等比例，不拉長身體）；只是畫面 */
export const CAPTAIN_FIGURE_SCALE = 1.12;
