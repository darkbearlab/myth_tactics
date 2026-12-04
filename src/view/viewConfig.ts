/** 鏡頭和色塊的畫面設定。全部是【暫定】值，不影響戰鬥。 */
export const CAMERA = {
  fov: 45,
  near: 0.5,
  far: 400,
  minDistance: 14,
  maxDistance: 95,
  startDistance: 60,
  /** 開場時，鏡頭中心離地圖邊緣至少這麼遠，避免拍到太多地圖外的區域（公尺） */
  focusInset: 30,
  /** 俯角由縮放決定：拉近時較平、拉遠時較陡（度） */
  minPitch: 20,
  maxPitch: 50,
  /** 鏡頭至少比下方地面高這麼多（公尺） */
  groundClearance: 2.5,
  /** 每秒平移「鏡頭距離 × 這個值」公尺 */
  panSpeed: 0.7,
  /** 每秒旋轉的弧度 */
  rotateSpeed: 1.6,
  /** 滾輪每格的縮放倍率 */
  zoomStep: 1.12,
} as const;

export const COLORS = {
  sky: 0xb9c6cf,
  terrainLow: 0x56734f,
  terrainHigh: 0xc9b98a,
  obstacle: 0x8b8a84,
  /** 小屋的牆和屋頂、矮牆、樹幹、樹冠、灌木（SPEC §3.7） */
  hutWall: 0xb59a72,
  hutRoof: 0x7a3b2e,
  lowWall: 0x9c9a90,
  trunk: 0x5a4330,
  canopy: 0x2f5a32,
  bush: 0x4f7a3a,
  /** 地表（SPEC §3.8）：淺灘的顏色比較淺 */
  river: 0x3f6f9a,
  riverShallows: 0x86adc4,
  swamp: 0x4b4a2c,
  swampShallows: 0x8a8858,
  deepWater: 0x1f3f66,
  bridge: 0x8a6a44,
  contour: 0x2f3b2a,
  team: { player: 0x3f7fd0, enemy: 0xc0503f },
  gear: 0xf0e6c8,
  selected: 0xffffff,
  braced: 0x9ff0b0,
  hover: 0xffffff,
  slot: 0xffd24a,
  slotMoved: 0xff9a3c,
  slotBad: 0xff4b3e,
  navBlocked: 0xff4b3e,
  navSteep: 0xc44bff,
  path: 0xffd24a,
  route: 0x4be0ff,
  post: 0xffffff,
  corpse: 0x4a4a46,
  /** 隊長頭上的標記，以及潰散的人身體變淡的顏色（SPEC §17） */
  captain: 0xffd24a,
  routed: 0xc9d3dd,
  arrow: 0x3a2a1a,
  grenade: 0x1f2320,
  charge: 0x6b3a22,
  chargeZone: 0xff8a2a,
  explosion: 0xffb04a,
  scorch: 0x2b2a24,
  trail: 0xfff3c4,
  healthBack: 0x1c1f1b,
  health: { player: 0x6fd08c, enemy: 0xe0705c },
  target: 0xff5a4a,
  pingMove: 0xffffff,
  pingAttack: 0xff4b3e,
  alerted: 0xff8a2a,
  sight: 0xd8dee2,
  zone: 0xffe27a,
  zoneTaken: 0x7fe08f,
  quarry: 0xffd24a,
  shotOk: 0xffe27a,
  shotBad: 0xff4b3e,
  hit: 0xd8321f,
  blocked: 0xf4f6ff,
  friendly: 0xff3df2,
} as const;

/** 等高線的間隔（公尺） */
export const CONTOUR_STEP = 0.5;

/** 低角度的主光源和較弱的環境光，讓坡面有明顯的明暗差異 */
export const LIGHT = {
  sunFrom: { x: -50, y: 18, z: 24 },
  sunColor: 0xffefd0,
  sunIntensity: 4.2,
  skyColor: 0xd5e2ee,
  groundColor: 0x4a5040,
  ambientIntensity: 0.9,
} as const;

/** 戰爭迷霧的地形亮度：沒去過、去過但現在看不到、看得到（SPEC §3.6） */
export const FOG_SHADE = [0.35, 0.6, 1] as const;
/** 全黑迷霧：沒去過的地方幾乎全黑 */
export const FOG_SHADE_BLACK = [0.02, 0.6, 1] as const;
/** 迷霧亮度變化所需的時間（秒）；只是畫面效果 */
export const FOG_FADE_SECONDS = 0.3;
