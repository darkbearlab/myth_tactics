/** 鏡頭和色塊的畫面設定。全部是【暫定】值，不影響戰鬥。 */
export const CAMERA = {
  fov: 45,
  near: 0.5,
  far: 400,
  minDistance: 14,
  maxDistance: 95,
  startDistance: 78,
  /** 俯角由縮放決定：拉近時較平、拉遠時較陡（度） */
  minPitch: 35,
  maxPitch: 60,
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
  groups: [0x3f7fd0, 0xd08a3f, 0x8a5fd0, 0xc94f5a],
  facing: 0xf4f1e6,
  hover: 0xffffff,
  order: 0xffd24a,
} as const;

/** 低角度的主光源和較弱的環境光，讓坡面有明顯的明暗差異 */
export const LIGHT = {
  sunFrom: { x: -50, y: 18, z: 24 },
  sunColor: 0xffefd0,
  sunIntensity: 4.2,
  skyColor: 0xd5e2ee,
  groundColor: 0x4a5040,
  ambientIntensity: 0.9,
} as const;
