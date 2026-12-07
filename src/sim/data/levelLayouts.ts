import type { Vec2 } from '../math';
import type { ObjectiveDef } from './objectives';
import type { Awareness, SquadDef } from './squads';
import type { PassageRoute } from '../terrain/passages';
import type { LevelScript } from './script';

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
  /** spots：分組制每組各自的起點（依組號輪流；超過時往後排），沒有填時排在 center 兩側（SPEC §24） */
  readonly start: { readonly center: Vec2; readonly facing: number; readonly width: number | null; readonly spots?: readonly Vec2[] };
  readonly objectives: readonly ObjectiveDef[];
  readonly enemies: readonly SquadDef[];
  /** 敵人生命的倍率；沒有填代表 1（SPEC §17.3） */
  readonly enemyHp?: number;
  /** 畫面設定（SPEC §3.6）：迷霧樣式和鏡頭最遠距離；沒有填時是一般迷霧、鏡頭 45 m */
  readonly view?: LevelView;
  /** 關卡腳本（SPEC §22） */
  readonly script?: LevelScript;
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
 * 2026-12-06 依設計師要求改成鬆散的小市鎮：房子之間都有空隙，廢墟可以進出，路線不再只有一條。
 * 主街被燃燒的路障堵住，可以從房子之間往西繞過菜園，或往東經過燒毀的客棧。
 * 敵人少而零散，躲在房子後面、廢墟裡和看不清楚的地方。位置和人數都是【暫定】。
 */
export const CAPITAL_LAYOUT: LevelLayout = {
  ...LAYOUTS[0]!,
  width: 100,
  height: 160,
  start: { center: at(48, 24), facing: NORTH, width: null },
  objectives: [{ type: 'escape', zone: { center: at(48, 155.5), radius: 4 }, minimum: 1, clear: 10 }],
  enemies: [
    // 主街上兩個背對著城門、看著路障的雜兵：第一次交手
    ambush('streetPair', { grunt: 2 }, [at(46.5, 49), at(49.5, 50.5)], NORTH),
    // 西邊：燒毀小屋旁的弓手，看著整片菜園
    ambush('croftArcher', { archer: 1 }, [at(19.5, 77)], SOUTH, WATCH),
    // 東邊：客棧缺口外的哨兵，看到人就叫躲在隔間牆後面的兩個人出來
    ambush('yardSentry', { grunt: 1 }, [at(73.5, 48.5)], WEST, SENTRY),
    ambush('yardHidden', { grunt: 2 }, [at(85, 51), at(87.5, 52.5)], SOUTH, HIDDEN),
    // 主街西側兩棟房子之間的空隙裡，撲倒者等人走過
    ambush('gapPouncer', { pouncer: 1 }, [at(40.5, 89)], EAST),
    // 市集廣場：壯漢和兩個雜兵，站在廣場北邊
    ambush('square', { hulk: 1, grunt: 2 }, [at(60, 120), at(56, 117.5), at(64, 117)], SOUTH),
    // 北邊街上來回跑的疾行者
    ambush('northRunners', { runner: 2 }, [at(49, 146), at(51, 147)], SOUTH, LONE, [at(50, 146), at(50, 132), at(40, 124), at(50, 132)]),
  ],
};

/**
 * 第一關規定的路線和寬度等級（SPEC §3.10）：產生地圖和測試時檢查。
 * 除了這些，房子之間到處都有 3 m 以上的空隙可以走。
 */
export const CAPITAL_ROUTES: readonly PassageRoute[] = [
  { name: '主街南段', kind: 'road', points: [at(48, 12), at(48, 53)] },
  { name: '主街北段', kind: 'road', points: [at(48, 57), at(48, 139)] },
  { name: '北街路障的縫', kind: 'gap', points: [at(50.25, 139.5), at(50.25, 144)] },
  { name: '北門', kind: 'road', points: [at(48, 146), at(48, 158)] },
  { name: '西邊繞路', kind: 'lane', points: [at(44, 50), at(23, 50), at(23, 63), at(44, 63)] },
  { name: '東邊繞路', kind: 'lane', points: [at(52, 50), at(72, 50), at(72, 63), at(52, 63)] },
  { name: '撲倒者躲的空隙', kind: 'lane', points: [at(44, 89), at(30, 89)] },
];

/**
 * 腳本樣品（設計師在 2026-12-07 要求，SPEC §22）：示範次要任務、互動、門、腳本生成和觸發器，不是正式關卡。
 * 中間是用木柵圍起來的農莊，南邊大門上鎖、要去西邊轉絞盤；北邊有後門。東北是教堂廢墟。
 * 位置、耐久和時間都是【暫定】。
 */
export const FARM = { x0: 28, x1: 52, y0: 30, y1: 50, wall: 1.2, gate: 4, back: 3 } as const;
const FARM_MID = (FARM.x0 + FARM.x1) / 2;

const SAMPLE_SCRIPT: LevelScript = {
  objects: [
    { id: 'farmGate', kind: 'door', pos: at(FARM_MID, FARM.y0), w: FARM.gate, h: 0.5, height: 3.2, seconds: 1.5, door: { hp: 240, locked: true } },
    { id: 'farmBack', kind: 'door', pos: at(FARM_MID, FARM.y1), w: FARM.back, h: 0.5, height: 2.6, seconds: 1, door: { hp: 160 } },
    { id: 'winch', kind: 'lever', pos: at(23.5, 31.5), w: 0.8, h: 0.8, height: 1.2, seconds: 3, once: true },
    { id: 'cellar', kind: 'hatch', pos: at(34, 45), w: 1.6, h: 1.2, height: 0.2, seconds: 4, once: true },
    { id: 'supplies', kind: 'chest', pos: at(47, 34), w: 1, h: 0.6, height: 0.7, seconds: 2, once: true },
    { id: 'altar', kind: 'altar', pos: at(64, 68), w: 1.6, h: 0.8, height: 1, seconds: 3 },
  ],
  quests: [
    { id: 'cellar', hidden: true, gold: 60 },
    { id: 'sunKnight', gold: 40, when: { on: 'interact', object: 'altar', who: { labels: ['champion'] } } },
  ],
  spawns: [
    { id: 'volunteers', team: 'player', kinds: { militia: 3 }, at: at(35, 42), facing: SOUTH },
    { id: 'sun', team: 'player', hero: 'sun', at: at(64, 65), facing: SOUTH },
    { id: 'raiders', team: 'enemy', kinds: { hulk: 1, grunt: 4 }, at: at(70, 76), facing: SOUTH, mission: { type: 'attack', delay: 0 } },
  ],
  triggers: [
    { id: 'intro', when: { on: 'start' }, do: [{ do: 'say', line: 'sample.intro' }] },
    { id: 'winch', when: { on: 'interact', object: 'winch' }, do: [{ do: 'door', object: 'farmGate', set: 'unlock' }, { do: 'door', object: 'farmGate', set: 'open' }, { do: 'say', line: 'sample.winch' }] },
    { id: 'yard', when: { on: 'enter', area: { center: at(FARM_MID, 40), radius: 9 } }, do: [{ do: 'quest', quest: 'cellar', set: 'reveal' }, { do: 'say', line: 'sample.yard' }] },
    {
      id: 'cellar',
      when: { on: 'interact', object: 'cellar' },
      do: [
        { do: 'spawn', group: 'volunteers' },
        { do: 'joinBand', group: 'volunteers', band: { captain: 'champion' } },
        { do: 'quest', quest: 'cellar', set: 'done' },
        { do: 'say', line: 'sample.cellar' },
      ],
    },
    { id: 'supplies', when: { on: 'interact', object: 'supplies' }, do: [{ do: 'say', line: 'sample.supplies' }] },
    // 不同的人走進教堂，說不同的話
    { id: 'chapelKnight', when: { on: 'enter', area: { center: at(64, 66), radius: 5 }, who: { labels: ['champion'] } }, do: [{ do: 'say', line: 'sample.chapelKnight' }] },
    { id: 'chapelArcher', when: { on: 'enter', area: { center: at(64, 66), radius: 5 }, who: { kinds: ['archer'] } }, do: [{ do: 'say', line: 'sample.chapelArcher' }] },
    { id: 'chapelMilitia', when: { on: 'enter', area: { center: at(64, 66), radius: 5 }, who: { kinds: ['militia'] } }, do: [{ do: 'say', line: 'sample.chapelMilitia' }] },
    // 首席騎士查看祭壇才會叫出日盛騎士；其他人去只會得到一句話
    {
      id: 'altarKnight',
      when: { on: 'interact', object: 'altar', who: { labels: ['champion'] } },
      do: [{ do: 'spawn', group: 'sun' }, { do: 'enable', object: 'altar', on: false }, { do: 'say', line: 'sample.sunJoins' }],
    },
    { id: 'altarOther', repeat: true, when: { on: 'interact', object: 'altar', who: { labels: ['sun', 'witness', 'pure', 'hunter', 'elder', 'hothead', 'steward', 'youth'] } }, do: [{ do: 'say', line: 'sample.altarOther' }] },
    { id: 'altarSoldier', repeat: true, when: { on: 'interact', object: 'altar', who: { captain: false } }, do: [{ do: 'say', line: 'sample.altarOther' }] },
    // 騎士出現 20 秒後，或有人走到北邊，敵人從東北角來
    {
      id: 'raid',
      delay: 20,
      when: { on: 'any', of: [{ on: 'fired', trigger: 'altarKnight' }, { on: 'enter', area: { center: at(40, 68), radius: 8 } }] },
      do: [{ do: 'spawn', group: 'raiders' }, { do: 'say', line: 'sample.raid' }],
    },
    { id: 'doorBroken', when: { on: 'any', of: [{ on: 'door', object: 'farmGate', state: 'broken' }, { on: 'door', object: 'farmBack', state: 'broken' }] }, do: [{ do: 'say', line: 'sample.doorBroken' }] },
    { id: 'raidersBeaten', when: { on: 'defeated', group: 'raiders' }, do: [{ do: 'say', line: 'sample.raidersBeaten' }] },
  ],
};

export const SCRIPT_SAMPLE_LAYOUT: LevelLayout = {
  ...LAYOUTS[0]!,
  width: 80,
  height: 80,
  start: { center: at(40, 8), facing: NORTH, width: null },
  objectives: [{ type: 'escape', zone: { center: at(40, 77), radius: 4 }, minimum: 1, clear: 10 }],
  enemies: [ambush('chapelGuard', { grunt: 2 }, [at(61, 69), at(67, 70)], SOUTH)],
  script: SAMPLE_SCRIPT,
};

/**
 * 地城樣品「林中迷路」（設計師在 2026-12-07 要求，SPEC §22.13）：示範障眼法的樹林、多個機關、恢復泉和對話，不是正式關卡。
 * 隊伍在老法師的霧裡迷路：林子是走不過去的密林，只有空地和小路可以走。
 * 解除三塊符石後，北邊障眼法的樹林消失，走到湖邊找到湖的化身就結束。位置、人數和時間都是【暫定】。
 * 地圖工具（npm run map:wood）把 WOOD 的空地和小路以外的地方都填滿密林。
 */
export const WOOD = {
  /** 密林的格子大小（公尺）：空地和小路以外的格子都是密林 */
  cell: 4,
  /** 空地：中心和半徑 */
  rooms: [
    { name: '起點', at: at(50, 10), r: 9 },
    { name: '岔路', at: at(50, 30), r: 6 },
    { name: '西邊的泉水', at: at(26, 30), r: 7 },
    { name: '西邊的符石', at: at(18, 56), r: 10 },
    { name: '中間的空地', at: at(50, 52), r: 9 },
    { name: '東邊的符石', at: at(82, 48), r: 10 },
    { name: '旅人的遺物', at: at(82, 20), r: 6 },
    { name: '北邊的符石', at: at(32, 84), r: 10 },
    { name: '死路', at: at(70, 78), r: 7 },
    { name: '障眼法前', at: at(56, 94), r: 7 },
    { name: '湖岸', at: at(56, 112), r: 10 },
    { name: '湖', at: at(52, 122), r: 15 },
  ],
  /** 小路：折線和寬度（公尺） */
  paths: [
    { points: [at(50, 10), at(50, 30)], width: 7 },
    { points: [at(50, 30), at(38, 27), at(26, 30)], width: 6 },
    { points: [at(26, 30), at(20, 42), at(18, 56)], width: 6 },
    { points: [at(50, 30), at(53, 41), at(50, 52)], width: 6 },
    { points: [at(50, 52), at(66, 45), at(82, 48)], width: 6 },
    { points: [at(82, 48), at(87, 34), at(82, 20)], width: 5 },
    { points: [at(50, 52), at(44, 66), at(36, 74), at(32, 84)], width: 6 },
    { points: [at(18, 56), at(15, 70), at(24, 80), at(32, 84)], width: 5 },
    { points: [at(32, 84), at(52, 85), at(70, 78)], width: 6 },
    { points: [at(82, 48), at(85, 64), at(70, 78)], width: 5 },
    { points: [at(52, 85), at(56, 94)], width: 6 },
    { points: [at(56, 94), at(56, 112)], width: 6 },
  ],
  /** 障眼法的樹林擋住的地方：橫跨往湖岸的小路 */
  veil: { at: at(56, 101), w: 12, h: 4 },
  /** 湖：深水和淺灘的中心、半徑 */
  lake: { at: at(52, 124), deep: 8, shallows: 11 },
} as const;

const WOOD_STONE = (id: string, p: Vec2) => ({ id, kind: 'stone' as const, pos: p, w: 0.9, h: 0.7, height: 1.8, seconds: 4, once: true });
const STONES = ['stoneWest', 'stoneEast', 'stoneNorth'] as const;
const SHORE = { center: at(56, 110), radius: 6 };

const WOOD_SCRIPT: LevelScript = {
  objects: [
    { id: 'veil', kind: 'thicket', pos: WOOD.veil.at, w: WOOD.veil.w, h: WOOD.veil.h, height: 7, seconds: 0 },
    WOOD_STONE('stoneWest', at(15, 60)),
    WOOD_STONE('stoneEast', at(86, 51)),
    WOOD_STONE('stoneNorth', at(29, 88)),
    // 西邊的泉水只能用一次；中間空地的泉水用過後會慢慢恢復（守點可以用）
    { id: 'springOnce', kind: 'spring', pos: at(23, 33), w: 1.6, h: 1.6, height: 0.5, seconds: 3, charges: { max: 1 } },
    { id: 'springSlow', kind: 'spring', pos: at(53, 55), w: 1.6, h: 1.6, height: 0.5, seconds: 3, charges: { max: 2, regenSeconds: 60 } },
    { id: 'relic', kind: 'chest', pos: at(84, 19), w: 0.9, h: 0.6, height: 0.6, seconds: 2, once: true },
  ],
  quests: [{ id: 'relic', hidden: true, gold: 30 }],
  spawns: [
    // 定時從林子深處冒出來、朝隊伍來的怪；出現在旁邊的空地，不會出現在眼前
    { id: 'prowl1', team: 'enemy', kinds: { runner: 2 }, at: at(82, 22), facing: WEST },
    { id: 'prowl2', team: 'enemy', kinds: { grunt: 3 }, at: at(70, 78), facing: SOUTH },
    { id: 'prowl3', team: 'enemy', kinds: { runner: 2, grunt: 1 }, at: at(15, 72), facing: SOUTH },
    { id: 'prowl4', team: 'enemy', kinds: { hulk: 1, grunt: 2 }, at: at(56, 94), facing: SOUTH },
    // 解除符石時被驚動的怪，從旁邊的小路來
    { id: 'wakeWest', team: 'enemy', kinds: { grunt: 2, runner: 1 }, at: at(15, 70), facing: SOUTH },
    { id: 'wakeEast', team: 'enemy', kinds: { grunt: 2, runner: 1 }, at: at(87, 34), facing: NORTH },
    { id: 'wakeNorth', team: 'enemy', kinds: { grunt: 2, runner: 1 }, at: at(52, 85), facing: WEST },
    // 湖的化身：走到湖岸才出現
    { id: 'lady', team: 'player', hero: 'maiden', at: at(57, 115), facing: SOUTH },
  ],
  triggers: [
    { id: 'intro', when: { on: 'time', seconds: 0.5 }, do: [{ do: 'talk', talk: 'lost' }] },
    { id: 'prowlA', when: { on: 'time', seconds: 60 }, do: [{ do: 'spawn', group: 'prowl1' }, { do: 'say', line: 'wood.prowl' }] },
    { id: 'prowlB', when: { on: 'time', seconds: 140 }, do: [{ do: 'spawn', group: 'prowl2' }, { do: 'say', line: 'wood.prowl' }] },
    { id: 'prowlC', when: { on: 'time', seconds: 220 }, do: [{ do: 'spawn', group: 'prowl3' }, { do: 'say', line: 'wood.prowl' }] },
    { id: 'prowlD', when: { on: 'time', seconds: 300 }, do: [{ do: 'spawn', group: 'prowl4' }, { do: 'say', line: 'wood.prowl' }] },
    // 每塊符石：解除時驚動附近的怪
    { id: 'stoneWest', when: { on: 'interact', object: 'stoneWest' }, do: [{ do: 'spawn', group: 'wakeWest' }] },
    { id: 'stoneEast', when: { on: 'interact', object: 'stoneEast' }, do: [{ do: 'spawn', group: 'wakeEast' }] },
    { id: 'stoneNorth', when: { on: 'interact', object: 'stoneNorth' }, do: [{ do: 'spawn', group: 'wakeNorth' }] },
    // 解除幾塊了：任一、任兩、全部
    { id: 'oneStone', when: { on: 'any', of: STONES.map((s) => ({ on: 'fired' as const, trigger: s })) }, do: [{ do: 'say', line: 'wood.stone1' }] },
    {
      id: 'twoStones',
      when: {
        on: 'any',
        of: [
          { on: 'all', of: [{ on: 'fired', trigger: 'stoneWest' }, { on: 'fired', trigger: 'stoneEast' }] },
          { on: 'all', of: [{ on: 'fired', trigger: 'stoneWest' }, { on: 'fired', trigger: 'stoneNorth' }] },
          { on: 'all', of: [{ on: 'fired', trigger: 'stoneEast' }, { on: 'fired', trigger: 'stoneNorth' }] },
        ],
      },
      do: [{ do: 'say', line: 'wood.stone2' }],
    },
    { id: 'allStones', when: { on: 'all', of: STONES.map((s) => ({ on: 'fired' as const, trigger: s })) }, do: [{ do: 'remove', object: 'veil' }, { do: 'talk', talk: 'veil' }] },
    // 恢復泉：一次性的和會恢復的
    { id: 'springOnce', when: { on: 'interact', object: 'springOnce' }, do: [{ do: 'heal', object: 'springOnce', radius: 10, fraction: 0.6 }, { do: 'say', line: 'wood.springOnce' }] },
    { id: 'springSlow', repeat: true, when: { on: 'interact', object: 'springSlow' }, do: [{ do: 'heal', object: 'springSlow', radius: 10, fraction: 0.35 }, { do: 'say', line: 'wood.springSlow' }] },
    // 支線：東南角旅人的遺物
    { id: 'relicSeen', when: { on: 'enter', area: { center: at(82, 22), radius: 7 } }, do: [{ do: 'quest', quest: 'relic', set: 'reveal' }] },
    { id: 'relic', when: { on: 'interact', object: 'relic' }, do: [{ do: 'quest', quest: 'relic', set: 'done' }, { do: 'say', line: 'wood.relic' }] },
    // 走到湖岸：湖的化身出現，對話後結束
    { id: 'shore', when: { on: 'enter', area: SHORE }, do: [{ do: 'spawn', group: 'lady' }, { do: 'talk', talk: 'lake' }] },
    { id: 'found', when: { on: 'talked', talk: 'lake' }, do: [{ do: 'objective', id: 'findLady' }] },
  ],
  talks: [
    {
      id: 'lost',
      lines: [
        { line: 'wood.lost.1' },
        { speaker: 'champion', line: 'wood.lost.2', moves: [{ actor: 'champion', to: at(50, 15) }] },
        { speaker: 'archer', line: 'wood.lost.3' },
        { speaker: 'guard', line: 'wood.lost.4' },
        { speaker: 'champion', line: 'wood.lost.5' },
        { line: 'wood.lost.6' },
      ],
    },
    { id: 'veil', lines: [{ line: 'wood.veil.1' }, { speaker: 'champion', line: 'wood.veil.2' }, { line: 'wood.veil.3' }] },
    {
      id: 'lake',
      lines: [
        { line: 'wood.lake.1' },
        { speaker: 'maiden', line: 'wood.lake.2', moves: [{ actor: 'maiden', to: at(56, 112.5) }] },
        { speaker: 'champion', line: 'wood.lake.3' },
        { speaker: 'maiden', line: 'wood.lake.4' },
        { speaker: 'champion', line: 'wood.lake.5' },
        { speaker: 'maiden', line: 'wood.lake.6' },
        { line: 'wood.lake.7' },
      ],
    },
  ],
};

export const WOOD_LAYOUT: LevelLayout = {
  ...LAYOUTS[0]!,
  width: 100,
  height: 140,
  start: { center: at(50, 9), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'findLady' }],
  enemies: [
    ambush('westGuard', { grunt: 3 }, [at(17, 63), at(13, 57), at(21, 61)], SOUTH, LONE),
    ambush('eastGuard', { hulk: 1, grunt: 2 }, [at(84, 54), at(80, 51), at(88, 47)], WEST, LONE),
    ambush('northGuard', { runner: 2, grunt: 2 }, [at(30, 90), at(26, 86), at(35, 88), at(33, 80)], SOUTH, LONE),
    // 中間空地的樹叢裡躲著兩個，平常看不遠
    ambush('glade', { grunt: 2 }, [at(44, 57), at(57, 58)], SOUTH, HIDDEN),
    // 死路盡頭的撲倒者
    ambush('deadEnd', { pouncer: 1 }, [at(72, 81)], SOUTH, LONE),
  ],
  script: WOOD_SCRIPT,
};
