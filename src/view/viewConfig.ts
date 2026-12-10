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

/** 單位、地圖和光線的顏色在 2026-12-06 依設計師要求改成黑暗陰沉的風格（降低彩度和亮度）【暫定】；選取、血條、分組等標記維持鮮明 */
export const COLORS = {
  /** 地圖外的區域（設計師在 2026-12-06 要求全黑） */
  sky: 0x000000,
  terrainLow: 0x4b5a42,
  terrainHigh: 0x8e8775,
  obstacle: 0x6c6b66,
  /** 小屋的牆和屋頂、矮牆、樹幹、樹冠、灌木（SPEC §3.7） */
  hutWall: 0x7f6e56,
  hutRoof: 0x4f332b,
  lowWall: 0x76746c,
  trunk: 0x3f3328,
  canopy: 0x263d2a,
  bush: 0x3c5233,
  bridge: 0x5e4b36,
  contour: 0x2f3b2a,
  team: { player: 0x3a5078, enemy: 0x7a3530 },
  /** 衣服上的跳色（滾邊、袖口、斜帶、盾的條紋）：我方藍配芥末黃，敵方紅配玉綠【暫定】 */
  accent: { player: 0xa8893a, enemy: 0x4f7a68 },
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
  chargeZone: 0xff8a2a,
  /** 暫時地面效果（SPEC §20）：火和積水 */
  fireZone: 0xff5a1f,
  floodZone: 0x5fb6e6,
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
  /** 動作條（SPEC §7.6）：準備淡金、恢復灰、踉蹌紅、倒地斜紋（暗紅底加亮紅）、被打斷時閃亮紅；遊戲標記，維持明亮 */
  action: { windup: 0xd9b46a, recovery: 0x8a857c, stumble: 0xe0483a, downDark: 0x6e1a13, flash: 0xff6a55 },
  friendly: 0xff3df2,
} as const;

/**
 * 城鎮建築的造型（SPEC §3.9），只是外觀【暫定】。顏色照陰沉風格：石頭偏灰褐、木頭和茅草偏暗。
 * 大小單位是公尺；pitch 是屋頂高度和房子深度的比例
 */
export const BUILDING = {
  colors: {
    stone: 0x6b655a,
    quoin: 0x7a7366,
    plinth: 0x48443d,
    slate: 0x45484d,
    ridge: 0x34363a,
    opening: 0x141312,
    door: 0x3a2c20,
    plaster: 0x968a72,
    beam: 0x30261d,
    thatch: 0x6a5a3d,
    thatchRidge: 0x56492f,
    ruin: 0x5a544c,
    soot: 0x221f1d,
    charred: 0x1a1714,
    wallStone: 0x6e685e,
    wallDark: 0x57534c,
    iron: 0x26272a,
    cart: 0x4a3a2a,
    wheel: 0x3a2d21,
    barrel: 0x5a4632,
    log: 0x4a3c2c,
    logTop: 0x382d21,
    bank: 0x4a4536,
    wattle: 0x5c4c35,
    post: 0x3a2e22,
  },
  roofThick: 0.22,
  merlon: { width: 0.8, gap: 0.6, height: 0.9, thick: 0.5 },
  house: { pitch: 0.55, over: 0.3 },
  timber: { pitch: 0.75, over: 0.45, postSpacing: 1.5 },
  /** 殘牆：每段寬 chunk，最矮是全高的 minHeight；頂上 soot 公尺燒黑；牆長超過 beamFrom 才架焦梁 */
  ruin: { chunk: 0.9, minHeight: 0.45, soot: 0.35, beamFrom: 3 },
  /** 路障：每台推車佔多長（公尺） */
  barricade: { cart: 3 },
  /** 木柵：每根原木的粗細、尖頂多高、牆腳土堤多高；籬笆：柱子間距和編條幾道 */
  palisade: { log: 0.34, point: 0.5, bank: 0.7 },
  fence: { postSpacing: 1.4, bands: 4 },
  /** 主塔：牆腳高、扶壁柱凸出和寬度、角塔大小和高出牆頂多少 */
  keep: { plinth: 1.6, buttress: 0.3, buttressWidth: 1.1, turret: 2.2, turretRise: 1.8 },
} as const;

/**
 * 場景裡的火（SPEC §3.9），只是外觀【暫定】。
 * particles 是每處火的粒子數：[基本, 每公尺半徑再加]；smoke 的 height 是煙柱升多高（公尺）、drift 是往下風處偏多少、
 * grow 是升到頂時變大多少；light 是給最近幾處火的點光源（數量固定，改了要重新編譯材質）
 */
export const FIRE = {
  particles: { flame: [10, 12], ember: [4, 4], smoke: [8, 4] },
  flameGlow: 1.6,
  halo: 4.5,
  smoke: { speed: 0.05, height: 16, drift: 7, grow: 6, alpha: 0.32 },
  light: { count: 4, color: 0xff8a3a, intensity: 45, height: 1.4, reach: [8, 4] },
} as const;

/** 等高線的間隔（公尺） */
export const CONTOUR_STEP = 0.5;

/** 主光源和較弱的環境光，讓坡面有明顯的明暗差異 */
export const LIGHT = {
  /** 太陽從西南偏西照過來；加入陰影後把仰角提高到約 40 度，影子才不會拉得太長 */
  sunFrom: { x: -40, y: 18, z: 36 },
  sunColor: 0xdfe0dc,
  sunIntensity: 3.4,
  skyColor: 0x9aa6b0,
  groundColor: 0x4a5040,
  ambientIntensity: 0.85,
} as const;

/**
 * 地面外觀（只影響畫面，全部是【暫定】值）。設計師在 2026-12-05 同意改善地面外觀：
 * 地表邊緣柔化、水邊濕泥、沼澤積水、水面反光、地面深淺變化、陡坡岩石色和環境遮蔽。
 */
export const GROUND_LOOK = {
  /** 地表貼圖每個像素的大小（公尺），和地表查詢格相同 */
  texel: 0.5,
  /** 地表邊緣柔化的寬度、水邊濕泥的寬度（公尺） */
  edgeBlur: 1,
  wetRing: 1.5,
  /** 水邊濕泥最暗時的亮度倍率 */
  wetDarken: 0.72,
  /** 淺灘的反光強度（深水和河流是 1） */
  shallowsSheen: 0.6,
  /** 地表顏色（SPEC §3.8）：淺灘比較淺 */
  colors: {
    river: 0x34505f,
    riverShallows: 0x6a8590,
    swamp: 0x4a4632,
    swampShallows: 0x6e6c4c,
    /** 瓦礫堆的底色：灰褐色的碎石和灰燼 */
    rubble: 0x4e4943,
    deep: 0x1c2f40,
  },
  /** 沼澤裡的積水小塊：顏色，以及雜訊大於多少算積水（越小積水越多） */
  puddle: 0x2f3d36,
  puddleThreshold: 0.56,
  /** 地面深淺：大範圍的亮度變化幅度，以及泥土小塊的顏色和比例 */
  grassVariation: 0.14,
  dirt: 0x6b5a44,
  dirtAmount: 0.45,
  /** 坡面朝上的程度低於這個範圍時漸漸變成岩石色（1 是平地） */
  rock: 0x76736a,
  rockSlope: [0.9, 0.72],
  /** 水面反光：亮度、集中程度，以及波紋的大小（公尺）和速度 */
  sheen: { strength: 0.35, shininess: 48, rippleScale: 1.6, rippleSpeed: 0.35, sky: 0x9aa6b0, fresnel: 0.2 },
  /** 環境遮蔽：取樣距離（公尺）、整體強度、樹林和灌木底下變暗的比例 */
  ao: { steps: [1, 2, 3, 5, 8], strength: 0.9, trees: 0.35, bushes: 0.2 },
} as const;

/** 蘆葦叢（只是外觀，規則不受影響）：每叢的間距（公尺）、出現的比例、高度和顏色 */
export const REEDS = { spacing: 1.6, chance: 0.4, height: 1.3, color: 0x646c40 } as const;

/** 陰影：偏移量避免地面出現條紋 */
export const SHADOW = { bias: -0.0004, normalBias: 0.06 } as const;

/** 畫質分級：low 沒有陰影和調色；medium 和 high 的陰影解析度不同，畫面倍率上限也不同 */
export type Quality = 'low' | 'medium' | 'high';
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];
export const QUALITY: Readonly<Record<Quality, { readonly shadowSize: number; readonly post: boolean; readonly maxPixelRatio: number }>> = {
  low: { shadowSize: 0, post: false, maxPixelRatio: 1 },
  medium: { shadowSize: 2048, post: true, maxPixelRatio: 1.5 },
  high: { shadowSize: 4096, post: true, maxPixelRatio: 2 },
};

/**
 * 動態解析度：最近一段時間平均每幀超過 slowMs 就降低畫面倍率，
 * 低於 fastMs 並維持一段時間才升回去；每降一次，下次升回前要等更久。
 */
export const DYNAMIC_RESOLUTION = { window: 30, slowMs: 21.5, fastMs: 17.4, step: 0.1, min: 0.6, waitFrames: 120, maxWaitFrames: 1920 } as const;

/** 調色（只在 medium 和 high）：暗部偏青、亮部偏暖、輕微 S 曲線和暈影 */
export const GRADE = { shadowTint: [0.95, 1.0, 1.06], highlightTint: [1.05, 1.0, 0.94], contrast: 0.14, saturation: 0.85, vignette: 0.32 } as const;

/**
 * 厚塗濾鏡（設定，預設關閉，SPEC §10.2，設計師在 2026-12-10 決定）。只在中、高畫質套用。【暫定】
 * 世界和人物分開畫：世界（地面、植物、建築、霧、地上的血跡）只在鏡頭移動或每隔 worldInterval 秒才重畫一次筆觸；
 * 人物和飛行中的東西每幀都畫，筆觸的雜訊每隔 movingInterval 秒換一次。遊戲標記不套濾鏡。
 * radius：1080 高的畫面上筆觸的半徑（像素），畫面更高時等比例放大，最大 PAINT_MAX_RADIUS；
 * sharpness：越大越只採用顏色最平均的方向（筆觸越硬，不會變成模糊）；
 * noise：濾鏡前先加的明暗雜訊（讓平滑的地方也長出筆觸）；noiseSize：色塊一塊多大（世界是公尺、人物是 1080 高時的像素）；
 * bleed：每一塊色塊從多遠的地方取色（1080 高時的像素），色塊會超出物件的邊緣；tint：藏色那幾塊換色的程度（0～1，亮度不變）；share：幾成的色塊藏色；
 * 其他欄位見 PaintStyle。
 */
export interface PaintBrush {
  readonly radius: number;
  readonly sharpness: number;
  readonly noise: number;
  readonly noiseSize: number;
  readonly bleed: number;
  readonly tint: number;
  readonly share: number;
}

export interface PaintStyle {
  /**
   * 用哪一套做法：filter 是我們自己的（雜訊 → 方向性 Kuwahara）；
   * heckel 照 Maxime Heckel《On Crafting Painterly Shaders》的流程（不加雜訊，結構張量 → 方向性 Kuwahara → 明暗分階、兩點對映、加飽和、ACES、紙紋）；
   * painterlyPass 用外部套件 painterly-pass（MIT）：筆觸貼在各表面的平面上，跟著表面走。
   */
  readonly engine: 'filter' | 'heckel' | 'painterlyPass' | 'none';
  /** 方向性 Kuwahara 的拉長程度（Heckel 的 alpha）：越大越接近圓形，1 是論文的值 */
  readonly anisotropy: number;
  /** 紙紋的深淺（Heckel 版最後疊上的紙張質感），0 是沒有 */
  readonly paper: number;
  /** 視野外的立體霧片要不要套濾鏡；false 時霧片照原樣畫在畫好的世界上 */
  readonly paintFog: boolean;
  /** painterly-pass 的設定（只有 engine 是 painterlyPass 時用到）：筆觸格子大小（CSS 像素）、計算解析度、彩度、筆觸長寬、畫布織紋 */
  readonly painterly?: { readonly strokeSize: number; readonly resolutionScale: number; readonly saturation: number; readonly strokeLength: number; readonly strokeWidth: number; readonly canvas: number };
  /** 世界的筆觸；stretch：沿筆觸方向拉長幾倍；direction：筆觸在畫面上的角度（弧度，0 是水平，跟著鏡頭轉） */
  readonly world: PaintBrush & { readonly stretch: number; readonly direction: number };
  /** 人物的筆觸；radius 是 0 時人物不套濾鏡（和關閉時一樣清楚） */
  readonly moving: PaintBrush;
  /** 平滑的地方筆觸最少拉長多少（0 是圓的色塊，越接近 1 越細長） */
  readonly flowStretch: number;
  /** 藏色的彩度倍數：轉到色環三角另外兩色後，彩度放大幾倍（原色接近灰時才看得出來） */
  readonly hiddenChroma: number;
  /** 畫布紋理的深淺和一格幾個像素（1080 高時，固定在畫面上） */
  readonly grain: number;
  readonly grainScale: number;
  /** 顏料的厚度：筆觸邊緣朝左上的一側亮、另一側暗（刮刀和厚塗的立體感），0 是沒有 */
  readonly impasto: number;
  /** 人物朝左上的邊緣提亮、顏色稍微飽和（目標 C 的「畫出盔甲」），0 是沒有 */
  readonly unitEdge: number;
}

/**
 * 厚塗濾鏡的幾種風格（設計師在 2026-12-10 要求照參考圖各做一版，等設計師挑選）。【暫定】
 * blocks：目前的色塊版（強烈、象徵性的筆觸，人物也被畫成幾塊色塊，帶三角藏色）；
 * light：照目標 A（輕度厚塗）：大片柔和的橫向刷痕、明顯的畫布織紋，人物不套；
 * knife：照目標 B（重度刮刀）：大塊平塗、邊緣溶進筆觸、刮刀的立體邊緣，人物不套；
 * close：照目標 C（人物特寫）：細長的橫向厚塗筆觸和顏料厚度，人物不套、邊緣提亮；
 * heckel：照 Maxime Heckel 的教學從頭做一遍（規格文件第八節），人物也套；
 * painterly：外部套件 painterly-pass 的預設值（規格文件第八節），人物不套。
 */
export const PAINT_STYLES = {
  blocks: {
    world: { radius: 9, sharpness: 8, noise: 0.22, noiseSize: 1.4, stretch: 1.6, direction: 0.6, bleed: 8, tint: 0.3, share: 0.35 },
    moving: { radius: 4.5, sharpness: 8, noise: 0.16, noiseSize: 8, bleed: 3, tint: 0.3, share: 0.3 },
    flowStretch: 0.35, hiddenChroma: 2, grain: 0.03, grainScale: 3, impasto: 0, unitEdge: 0,
    engine: 'filter', anisotropy: 1, paper: 0, paintFog: true,
  },
  light: {
    world: { radius: 9, sharpness: 6, noise: 0.18, noiseSize: 3, stretch: 5, direction: -0.25, bleed: 2, tint: 0.15, share: 0.3 },
    moving: { radius: 0, sharpness: 8, noise: 0, noiseSize: 8, bleed: 0, tint: 0, share: 0 },
    flowStretch: 0.75, hiddenChroma: 2, grain: 0.1, grainScale: 3, impasto: 0.4, unitEdge: 0,
    engine: 'filter', anisotropy: 1, paper: 0, paintFog: true,
  },
  knife: {
    world: { radius: 13, sharpness: 14, noise: 0.2, noiseSize: 2.2, stretch: 2.5, direction: -0.15, bleed: 10, tint: 0.25, share: 0.4 },
    moving: { radius: 0, sharpness: 8, noise: 0, noiseSize: 8, bleed: 0, tint: 0, share: 0 },
    flowStretch: 0.55, hiddenChroma: 2, grain: 0.12, grainScale: 3, impasto: 1.5, unitEdge: 0.2,
    engine: 'filter', anisotropy: 1, paper: 0, paintFog: true,
  },
  close: {
    world: { radius: 10, sharpness: 8, noise: 0.3, noiseSize: 0.7, stretch: 7, direction: 0.1, bleed: 3, tint: 0.15, share: 0.3 },
    moving: { radius: 0, sharpness: 8, noise: 0, noiseSize: 8, bleed: 0, tint: 0, share: 0 },
    flowStretch: 0.85, hiddenChroma: 2, grain: 0.09, grainScale: 3, impasto: 1.2, unitEdge: 0.8,
    engine: 'filter', anisotropy: 1, paper: 0, paintFog: true,
  },
  heckel: {
    world: { radius: 8, sharpness: 8, noise: 0, noiseSize: 1, stretch: 1, direction: 0, bleed: 0, tint: 0, share: 0 },
    moving: { radius: 3, sharpness: 8, noise: 0, noiseSize: 8, bleed: 0, tint: 0, share: 0 },
    flowStretch: 0, hiddenChroma: 2, grain: 0, grainScale: 3, impasto: 0, unitEdge: 0,
    engine: 'heckel', anisotropy: 25, paper: 0.08, paintFog: false,
  },
  painterly: {
    world: { radius: 1, sharpness: 8, noise: 0, noiseSize: 1, stretch: 1, direction: 0, bleed: 0, tint: 0, share: 0 },
    moving: { radius: 0, sharpness: 8, noise: 0, noiseSize: 8, bleed: 0, tint: 0, share: 0 },
    flowStretch: 0, hiddenChroma: 2, grain: 0, grainScale: 3, impasto: 0, unitEdge: 0,
    engine: 'painterlyPass', anisotropy: 1, paper: 0, paintFog: true,
    painterly: { strokeSize: 7, resolutionScale: 0.7, saturation: 1.15, strokeLength: 1, strokeWidth: 1, canvas: 0.035 },
  },
} as const satisfies Record<string, PaintStyle>;

export type PaintStyleId = keyof typeof PAINT_STYLES;
export const PAINT_STYLE_IDS = Object.keys(PAINT_STYLES) as PaintStyleId[];
/** 厚塗濾鏡的設定：關閉或其中一種風格 */
export type PaintChoice = 'off' | PaintStyleId;

/** 世界不套濾鏡、只有人物套的時候，世界用這組（照原樣，不加任何效果） */
export const PAINT_PLAIN_WORLD: PaintStyle = {
  world: { radius: 1, sharpness: 8, noise: 0, noiseSize: 1, stretch: 1, direction: 0, bleed: 0, tint: 0, share: 0 },
  moving: { radius: 0, sharpness: 8, noise: 0, noiseSize: 8, bleed: 0, tint: 0, share: 0 },
  flowStretch: 0, hiddenChroma: 2, grain: 0, grainScale: 3, impasto: 0, unitEdge: 0,
  engine: 'none', anisotropy: 1, paper: 0, paintFog: true,
};

/** 人物的濾鏡（可以和世界分開選，設計師在 2026-12-10 要求）：筆觸、邊緣提亮、要不要套 Heckel 的顏色處理 */
export interface PaintUnitStyle {
  readonly moving: PaintBrush;
  readonly unitEdge: number;
  readonly heckel: boolean;
  readonly hiddenChroma: number;
  readonly anisotropy: number;
}

/** none：人物不套；blocks：色塊版的人物；heckel：Heckel 教學版的人物 */
export const PAINT_UNIT_STYLES = {
  none: { moving: PAINT_STYLES.light.moving, unitEdge: 0, heckel: false, hiddenChroma: 2, anisotropy: 1 },
  blocks: { moving: PAINT_STYLES.blocks.moving, unitEdge: 0, heckel: false, hiddenChroma: PAINT_STYLES.blocks.hiddenChroma, anisotropy: 1 },
  heckel: { moving: PAINT_STYLES.heckel.moving, unitEdge: 0, heckel: true, hiddenChroma: 2, anisotropy: PAINT_STYLES.heckel.anisotropy },
} as const satisfies Record<string, PaintUnitStyle>;

export type PaintUnitId = keyof typeof PAINT_UNIT_STYLES;
export const PAINT_UNIT_IDS = Object.keys(PAINT_UNIT_STYLES) as PaintUnitId[];
/** 人物的濾鏡設定：跟著世界的風格，或另外選一種 */
export type PaintUnitChoice = 'world' | PaintUnitId;

/** 每種風格共用的節奏 */
export const PAINT = {
  worldInterval: 0.25,
  movingInterval: 0.15,
  /** 筆觸方向先平滑多少（像素） */
  flowBlur: 3,
} as const;
/** 濾鏡迴圈的最大半徑（像素）：著色器的迴圈上限必須是常數 */
export const PAINT_MAX_RADIUS = 14;
/** 畫厚塗時分開的三層（three.js layers）：世界、人物和飛行中的東西、遊戲標記 */
export const PAINT_LAYER = { world: 0, moving: 1, marks: 2, fog: 3 } as const;

/** 迷霧裡的顏色：除了變暗，也褪色並偏向灰藍色，避免深色地形被看成迷霧（SPEC §3.6） */
export const FOG_TINT = 0x6f7a86;
/** 迷霧越濃，褪色得越多；這個值乘上「1 − 亮度」 */
export const FOG_DESATURATE = 1.6;
/** 最多褪到這個程度，迷霧裡仍看得出河流、沼澤和草地的顏色 */
export const FOG_TINT_MAX = 0.65;

/** 戰爭迷霧的地形亮度：沒去過、去過但現在看不到、看得到（SPEC §3.6） */
export const FOG_SHADE = [0.35, 0.6, 1] as const;
/** 全黑迷霧：沒去過的地方幾乎全黑 */
export const FOG_SHADE_BLACK = [0.02, 0.6, 1] as const;
/** 迷霧亮度變化所需的時間（秒）；只是畫面效果 */
export const FOG_FADE_SECONDS = 0.3;

/**
 * 立體的迷霧（設計師在 2026-12-05 選擇「邊界線＋兩層霧片」）【暫定】：
 * - 地面上目前視野的邊界內側亮一點、外側暗一點，看得出「霧牆」在哪（邊界白線先關掉）；
 * - 視野外疊兩層順著地形、緩慢飄動的半透明霧片（離地 low、high 公尺），越靠近視野越淡。
 * 只是畫面，不改變誰看得到誰。
 */
export const FOG_VOLUME = {
  /** line：要不要畫邊界的白線（設計師在 2026-12-05 要求先關掉，只留內亮外暗） */
  edge: { line: false, color: 0xf2e8c8, alpha: 0.55, pixels: 1.6, inner: 0.05, outer: 0.06 },
  /**
   * 每層霧片的濃度：visible 是看得到的地方（只有貼地的那層有，當作魔霧的氣氛；設計師在 2026-12-06 要求），
   * seen 是去過但看不到，unexplored 是沒去過【暫定】
   */
  layers: [
    { height: 0.25, density: { visible: 0.1, seen: 0.26, unexplored: 0.36 }, scale: 0.2, drift: [0.22, -0.08] },
    { height: 0.6, density: { visible: 0, seen: 0.2, unexplored: 0.34 }, scale: 0.11, drift: [0.35, 0.12] },
    { height: 2.2, density: { visible: 0, seen: 0.13, unexplored: 0.26 }, scale: 0.06, drift: [-0.2, 0.25] },
  ],
  /** 迷霧貼圖模糊幾次；越多次，視野和迷霧的交界越柔和（設計師在 2026-12-06 要求柔化）【暫定】 */
  blurPasses: 6,
  color: 0x8e979e,
  /** 樹冠自己蓋的薄霧濃度（樹冠比霧片高，霧片蓋不到；2026-12-06）：seen 是去過，unexplored 是沒去過【暫定】 */
  veil: { seen: 0.25, unexplored: 0.35 },
} as const;

/**
 * 建築擋住鏡頭時的處理（SPEC §10）【暫定】：挖洞和剪影，只影響畫面。
 * - unitRadius、cursorRadius：我方的人、滑鼠指到的地面周圍挖多大的洞（公尺）；
 * - depthMargin：建築要比那一點近這麼多（公尺）才會被挖，人背後貼著的牆不挖；
 * - soft：洞從半徑的多少比例開始淡出；strength：洞中心挖掉多少（1 = 全部）；
 * - silhouette：被擋住的人的剪影顏色和不透明度。
 */
export const OCCLUSION = {
  maxHoles: 32,
  unitRadius: 2.2,
  cursorRadius: 3.2,
  depthMargin: 0.8,
  soft: 0.45,
  strength: 0.92,
  silhouette: { player: 0x8fd6ff, enemy: 0xff7a5c },
  silhouetteOpacity: 0.55,
} as const;

/**
 * 瓦礫堆的模型（只是外觀，規則和沼澤一樣）【暫定】：每隔 spacing 公尺有 chance 的機會放一堆，
 * 一堆有 stones 塊碎石（邊長 stone 公尺之間）和 beamChance 的機會放一根焦木。
 */
export const RUBBLE = {
  spacing: 0.9,
  chance: 0.75,
  stones: [2, 5],
  stone: [0.12, 0.45],
  beamChance: 0.12,
  beam: { length: [1.2, 2.6], thick: 0.18 },
  colors: [0x6a645b, 0x5a554e, 0x7b7468, 0x4a4540, 0x6e5a48],
  charred: 0x1c1915,
} as const;
