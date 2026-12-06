import type { Vec2 } from '../math';
import type { ObjectiveDef } from './objectives';
import type { Awareness, SquadDef } from './squads';
import type { PassageRoute } from '../terrain/passages';

/**
 * 五個關卡的大小、起點、目標和敵軍分布，不包含地形。
 * tools/makeLevels.ts 也會讀取，產生岩石時才能避開這些位置。
 * 所有位置、人數和距離都是【暫定】的第一版，沒有依勝率調整過。
 */
export type LevelId = 'outposts' | 'valley' | 'heights' | 'broken' | 'longPass';

export interface LevelLayout {
  readonly id: LevelId;
  /** 地圖的東西向和南北向長度（公尺） */
  readonly width: number;
  readonly height: number;
  readonly start: { readonly center: Vec2; readonly facing: number; readonly width: number | null };
  readonly objectives: readonly ObjectiveDef[];
  readonly enemies: readonly SquadDef[];
  /** 敵人生命的倍率；沒有填代表 1（SPEC §17.3） */
  readonly enemyHp?: number;
  /** 畫面設定（SPEC §3.6）：迷霧樣式和鏡頭最遠距離；沒有填時是一般迷霧、鏡頭 45 m */
  readonly view?: LevelView;
}

/** dim：沒去過的地方看得到暗暗的地形；black：沒去過的地方全黑（地城一類） */
export type FogStyle = 'dim' | 'black';

export interface LevelView {
  readonly fog: FogStyle;
  /** 鏡頭最遠距離（公尺） */
  readonly cameraMax: number;
}

/** 開闊地圖和全黑地圖的預設畫面設定【暫定】；設計師在 2026-12-04 用滑桿選定開闊地圖 50 m */
export const OPEN_VIEW: LevelView = { fog: 'dim', cameraMax: 50 };
export const DARK_VIEW: LevelView = { fog: 'black', cameraMax: 50 };

const EAST = 0;
const WEST = Math.PI;

type Kinds = SquadDef['kinds'];

/** 一般駐軍和巡邏隊 */
const NORMAL: Awareness = { sight: 22, leash: 45, call: 26 };
/** 守在目標附近的部隊：看得比較遠，但一樣不會追太遠 */
const ALERT: Awareness = { sight: 26, leash: 45, call: 26 };

const squad = (id: string, center: Vec2, kinds: Kinds, mission: SquadDef['mission']): SquadDef => ({
  id,
  team: 'enemy',
  kinds,
  center,
  facing: WEST,
  // 平常分散站立，不排成整齊的戰線
  formation: 'loose',
  width: null,
  mission,
});

const camp = (id: string, x: number, y: number, kinds: Kinds, awareness = NORMAL): SquadDef =>
  squad(id, { x, y }, kinds, { type: 'camp', awareness });

/** 沿著路線來回繞行，從第一點開始 */
const patrol = (id: string, route: readonly [Vec2, Vec2, ...Vec2[]], kinds: Kinds): SquadDef =>
  squad(id, route[0], kinds, { type: 'patrol', route, awareness: NORMAL });

const at = (x: number, y: number): Vec2 => ({ x, y });

export const LAYOUTS: readonly LevelLayout[] = [
  {
    // 占領遠處的高地；營地之間有空隙，可以選擇要清掉哪些
    id: 'outposts',
    width: 160,
    height: 112,
    start: { center: at(16, 20), facing: EAST, width: 13 },
    objectives: [{ type: 'capture', zones: [{ center: at(134, 86), radius: 7 }], need: 1, holdSeconds: 10 }],
    enemies: [
      camp('westCamp', 50, 24, { guard: 2, skirmisher: 2 }),
      patrol('innerPatrol', [at(62, 50), at(40, 60), at(60, 78)], { skirmisher: 3 }),
      camp('southCamp', 86, 20, { guard: 2, polearm: 1, archer: 2 }),
      camp('northWestCamp', 30, 92, { polearm: 2, archer: 2 }),
      camp('middleCamp', 104, 46, { guard: 3, polearm: 2 }),
      patrol('outerPatrol', [at(120, 20), at(142, 40), at(118, 60)], { polearm: 1, skirmisher: 2 }),
      camp('northCamp', 98, 94, { guard: 2, archer: 2 }),
      camp('summit', 134, 86, { guard: 3, polearm: 2, archer: 3 }, ALERT),
    ],
  },
  {
    // 帶著隊伍穿過山谷：中間最短，敵人也最多；南北兩側較遠、敵人較少
    id: 'valley',
    width: 192,
    height: 128,
    start: { center: at(16, 64), facing: EAST, width: 13 },
    objectives: [{ type: 'escape', zone: { center: at(178, 64), radius: 10 }, minimum: 10, clear: 28 }],
    enemies: [
      camp('westGate', 60, 64, { guard: 3, polearm: 2, archer: 2 }),
      patrol('valleyPatrol', [at(78, 56), at(116, 72)], { skirmisher: 4 }),
      camp('midValley', 98, 62, { guard: 3, polearm: 3 }),
      camp('eastGate', 134, 62, { guard: 2, polearm: 2, archer: 3 }),
      camp('northWatch', 60, 106, { archer: 3 }),
      patrol('northPatrol', [at(96, 108), at(140, 104)], { guard: 1, skirmisher: 3 }),
      camp('northEast', 160, 102, { polearm: 3 }),
      camp('southWatch', 56, 20, { guard: 2, archer: 1 }),
      patrol('southPatrol', [at(80, 28), at(140, 26)], { skirmisher: 3 }),
      camp('southEast', 110, 16, { polearm: 2, grenadier: 1 }),
      camp('exitGuard', 166, 64, { guard: 3, polearm: 1, archer: 1 }, ALERT),
    ],
  },
  {
    // 三座高地任選兩座占領，可以自己決定順序和路線
    id: 'heights',
    width: 192,
    height: 128,
    start: { center: at(18, 18), facing: EAST, width: 13 },
    objectives: [
      {
        type: 'capture',
        zones: [
          { center: at(60, 102), radius: 7 },
          { center: at(106, 56), radius: 7 },
          { center: at(164, 98), radius: 7 },
        ],
        need: 2,
        holdSeconds: 12,
      },
    ],
    enemies: [
      camp('hillWest', 60, 102, { guard: 4, polearm: 2, archer: 3 }, ALERT),
      camp('hillMiddle', 106, 56, { guard: 4, polearm: 3, grenadier: 1, archer: 2 }, ALERT),
      camp('hillEast', 164, 98, { guard: 3, polearm: 2, sapper: 1, archer: 3 }, ALERT),
      camp('foothill', 50, 48, { guard: 2, skirmisher: 2 }),
      camp('westWoods', 24, 78, { polearm: 3, archer: 1 }),
      camp('saddle', 98, 96, { guard: 2, archer: 2 }),
      camp('southRoad', 84, 20, { guard: 2, polearm: 2 }),
      camp('southLookout', 136, 24, { archer: 3 }),
      camp('eastRoad', 138, 72, { guard: 2, polearm: 1 }),
      patrol('lowPatrol', [at(66, 28), at(70, 68)], { skirmisher: 3 }),
      patrol('highPatrol', [at(116, 88), at(138, 108)], { skirmisher: 3 }),
      patrol('farPatrol', [at(120, 34), at(168, 56)], { polearm: 2, skirmisher: 2 }),
    ],
  },
  {
    // 打倒兩支指定部隊；其他營地分布在中間，巡邏路線互相交錯
    id: 'broken',
    width: 224,
    height: 144,
    start: { center: at(18, 72), facing: EAST, width: 13 },
    objectives: [{ type: 'defeat', squads: ['giants', 'battery'] }],
    enemies: [
      camp('giants', 172, 84, { giant: 2, guard: 3, archer: 2 }, ALERT),
      camp('battery', 112, 116, { guard: 2, grenadier: 2, archer: 4 }, ALERT),
      camp('westCamp', 54, 72, { guard: 3, polearm: 2 }),
      camp('northWest', 56, 112, { guard: 1, archer: 3 }),
      camp('southWest', 60, 28, { polearm: 3, skirmisher: 1 }),
      camp('middleCamp', 94, 72, { guard: 3, archer: 2 }),
      camp('southMiddle', 102, 26, { guard: 2, polearm: 2, sapper: 1 }),
      camp('eastCamp', 138, 72, { guard: 3, polearm: 3 }),
      camp('southEast', 142, 28, { archer: 4 }),
      camp('northEast', 156, 124, { guard: 2, polearm: 3 }),
      camp('rearCamp', 204, 56, { guard: 2, archer: 2 }),
      patrol('westPatrol', [at(76, 50), at(78, 94)], { skirmisher: 3 }),
      patrol('midPatrol', [at(118, 46), at(122, 92)], { skirmisher: 4 }),
      patrol('eastPatrol', [at(164, 46), at(198, 98)], { polearm: 1, skirmisher: 3 }),
      patrol('northPatrol', [at(76, 132), at(138, 134)], { skirmisher: 4 }),
    ],
  },
  {
    // 先占領兩處據點，再讓所有生還者穿過山口撤離
    id: 'longPass',
    width: 256,
    height: 160,
    start: { center: at(18, 80), facing: EAST, width: 13 },
    objectives: [
      {
        type: 'capture',
        zones: [
          { center: at(98, 126), radius: 7 },
          { center: at(110, 34), radius: 7 },
        ],
        need: 2,
        holdSeconds: 12,
      },
      { type: 'escape', zone: { center: at(240, 80), radius: 11 }, minimum: 10, clear: 28 },
    ],
    enemies: [
      camp('northPost', 98, 126, { guard: 4, polearm: 3, archer: 3 }, ALERT),
      camp('southPost', 110, 34, { guard: 4, polearm: 3, grenadier: 1, archer: 2 }, ALERT),
      camp('passGuard', 166, 80, { giant: 1, guard: 4, polearm: 3, archer: 2 }, ALERT),
      camp('southGap', 168, 24, { guard: 2, polearm: 2, sapper: 1 }),
      camp('northGap', 166, 136, { guard: 2, archer: 2 }),
      camp('westCamp', 56, 80, { guard: 3, polearm: 2 }),
      camp('northWest', 52, 128, { archer: 3 }),
      camp('southWest', 60, 32, { polearm: 3 }),
      camp('middleCamp', 104, 80, { guard: 3, grenadier: 1, archer: 3 }),
      camp('northEast', 196, 112, { guard: 2, polearm: 2 }),
      camp('southEast', 200, 48, { guard: 1, archer: 3 }),
      camp('exitGuard', 226, 80, { giant: 1, guard: 3, archer: 2 }, ALERT),
      patrol('westPatrol', [at(80, 56), at(82, 104)], { skirmisher: 4 }),
      patrol('wallPatrol', [at(134, 56), at(134, 106)], { skirmisher: 4 }),
      patrol('innerPatrol', [at(190, 64), at(192, 92)], { skirmisher: 4 }),
      patrol('southPatrol', [at(214, 24), at(236, 50)], { skirmisher: 3 }),
      patrol('northPatrol', [at(210, 138), at(236, 112)], { skirmisher: 4 }),
    ],
  },
];

/**
 * 分組試驗（SPEC §17）：沿用第 1 關的地形、起點和目標。
 * 敵人約 25 名，分散成 3～5 人的小隊，生命 ×0.7【暫定】。
 * 設計師在 2026-12-04 要求減少弓手、保持總人數：弓手從 7 名減為 4 名，改成盾衛和長柄手。
 */
export const BAND_TRIAL_LAYOUT: LevelLayout = {
  ...LAYOUTS[0]!,
  enemyHp: 0.7,
  enemies: [
    // 設計師在 2026-12-05 要求加入基礎怪和撲倒者，總數仍是 26 人（SPEC §4.4）
    camp('westCamp', 50, 24, { grunt: 3 }),
    patrol('innerPatrol', [at(62, 50), at(40, 60), at(60, 78)], { runner: 2, pouncer: 1 }),
    camp('southCamp', 86, 20, { guard: 2, polearm: 1, archer: 1 }),
    camp('northWestCamp', 30, 92, { polearm: 2, archer: 1 }),
    camp('middleCamp', 104, 46, { hulk: 1, grunt: 2 }),
    patrol('outerPatrol', [at(120, 20), at(142, 40), at(118, 60)], { grunt: 2, pouncer: 1 }),
    camp('northCamp', 98, 94, { guard: 1, archer: 1, pouncer: 1 }),
    camp('summit', 134, 86, { guard: 2, polearm: 1, archer: 1 }, ALERT),
  ],
};

/**
 * 城鎮建築的樣品地圖（SPEC §3.9）：沒有敵人，走到城堡主塔前面就結束。
 * 只是給設計師看建築和火光，不是正式關卡；大小和位置都是【暫定】
 */
export const TOWN_SAMPLE_LAYOUT: LevelLayout = {
  ...LAYOUTS[0]!,
  width: 70,
  height: 70,
  start: { center: { x: 32, y: 5 }, facing: Math.PI / 2, width: null },
  objectives: [{ type: 'escape', zone: { center: { x: 32, y: 47 }, radius: 4 }, minimum: 1, clear: 10 }],
  enemies: [],
};

const NORTH = Math.PI / 2;
const SOUTH = -Math.PI / 2;

/** 固定位置的小隊：埋伏在轉角、巷底和門口的敵人（SPEC §21） */
const ambush = (id: string, kinds: Kinds, spots: readonly Vec2[], facing: number, awareness: Awareness = LONE, route?: readonly [Vec2, Vec2, ...Vec2[]]): SquadDef => ({
  id,
  team: 'enemy',
  kinds,
  center: spots[0]!,
  facing,
  formation: 'loose',
  width: null,
  mission: route ? { type: 'patrol', route, awareness } : { type: 'camp', awareness },
  spots,
});

/**
 * 城裡的埋伏各打各的（設計師在 2026-12-06 要求敵人少而零散）：通知範圍很小，一處打起來不會把整座城的怪都叫來。
 * 一般的埋伏只通知自己身邊的人；巷底的弓手看得遠，但不會離開巷口追太遠
 */
const LONE: Awareness = { sight: 22, leash: 30, call: 6 };
const WATCH: Awareness = { sight: 30, leash: 16, call: 0 };
/** 院子門口的哨兵：叫得到躲在殘牆後面的兩個人 */
const SENTRY: Awareness = { sight: 22, leash: 30, call: 16 };
/** 躲在院子裡的人靠哨兵通知，自己幾乎看不到外面 */
const HIDDEN: Awareness = { sight: 8, leash: 30, call: 0 };

/**
 * 第一關：舊王都（SPEC §21）。首席騎士帶 4 個人從南門進城，走到北門出城。
 * 格局參考 12 世紀英格蘭王都：城門進來是主街，兩旁是臨街的窄長屋地，屋後有窄巷；北邊是市集廣場，城堡在西邊自己的城牆裡。
 * 主街被燃燒的路障堵住，要從西邊屋後的長巷或東邊燒毀的院子繞一大段路（設計師在 2026-12-06 要求在城裡多繞一點）；
 * 兩條路在十字路口接回主街，離廣場還有一段街，廣場的敵人不會一轉進主街就全部衝過來。
 * 敵人少而零散，多半是埋伏。位置和人數都是【暫定】。
 */
export const CAPITAL_LAYOUT: LevelLayout = {
  ...LAYOUTS[0]!,
  width: 100,
  height: 180,
  start: { center: at(48, 24), facing: NORTH, width: null },
  objectives: [{ type: 'escape', zone: { center: at(48, 170), radius: 5 }, minimum: 1, clear: 10 }],
  enemies: [
    // 主街上兩個背對著城門、看著路障的雜兵：第一次交手
    ambush('streetPair', { grunt: 2 }, [at(46.5, 44), at(49.5, 45.5)], NORTH),
    // 西線：屋後長巷的盡頭守著弓手，面向整條巷子
    ambush('laneArcher', { archer: 1 }, [at(28.5, 78)], SOUTH, WATCH),
    // 東線：院子入口的哨兵，看到人就叫躲在殘牆後面的兩個人出來
    ambush('yardSentry', { grunt: 1 }, [at(64.5, 37.5)], WEST, SENTRY),
    ambush('yardHidden', { grunt: 2 }, [at(75, 46.5), at(77.5, 48)], SOUTH, HIDDEN),
    // 十字路口往北的主街上，躲在死巷裡的撲倒者，等人走過巷口
    ambush('alleyPouncer', { pouncer: 1 }, [at(37, 99.5)], EAST),
    // 市集廣場：壯漢和兩個雜兵，站在廣場北邊
    ambush('square', { hulk: 1, grunt: 2 }, [at(56, 134), at(52, 131), at(60, 130.5)], SOUTH),
    // 北邊街上來回跑的疾行者
    ambush('northRunners', { runner: 2 }, [at(47, 155), at(49.5, 156)], SOUTH, LONE, [at(48, 155), at(48, 146), at(40, 139), at(48, 146)]),
  ],
};

/**
 * 第一關規定的路線和寬度等級（SPEC §3.10）：產生地圖和測試時檢查。
 * 北邊街上半邊路障留下的縫是 3.5 m，算小巷。
 */
export const CAPITAL_ROUTES: readonly PassageRoute[] = [
  { name: '主街南段', kind: 'road', points: [at(48, 13), at(48, 49)] },
  { name: '主街北段', kind: 'road', points: [at(48, 53), at(48, 118)] },
  { name: '西線', kind: 'lane', points: [at(44, 31.5), at(28.5, 31.5), at(28.5, 81.5), at(44, 81.5)] },
  { name: '東線', kind: 'lane', points: [at(52, 37.5), at(66, 37.5), at(71.5, 50), at(71.5, 81.5), at(52, 81.5)] },
  { name: '撲倒者的死巷', kind: 'lane', points: [at(44, 99.5), at(33, 99.5)] },
  { name: '北街', kind: 'road', points: [at(48, 142), at(48, 149)] },
  { name: '北街路障的縫', kind: 'lane', points: [at(50.25, 149), at(50.25, 152.5)] },
  { name: '北門', kind: 'road', points: [at(48, 153), at(48, 172)] },
];
