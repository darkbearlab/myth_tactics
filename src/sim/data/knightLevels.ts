import type { Vec2 } from '../math';
import type { Awareness } from './squads';
import { EAST, HIDDEN, NORTH, SOUTH, WEST, at, camp, patrol, timed, wave } from './encounters';
import type { LevelLayout } from './levelLayouts';
import { LAYOUTS } from './levelLayouts';
import type { SpawnDef, TalkDef, TriggerDef } from './script';

/**
 * 騎士的系列關卡（設計師在 2026-12-08 要求，SPEC §25）：§23.8 每位騎士系列任務裡要打的那幾步，做成實際的戰鬥。
 * 先放在入口選單試玩，用測試陣容上場；世界地圖原型仍然直接結算（§23.5）。
 * 這裡是地圖大小、起點、目標、敵人和腳本；地形由 tools/makeKnightMaps.ts 依下面的幾何資料產生。
 * 所有位置、人數、時間和倍率都是【暫定】佔位值，沒有依勝率調整過。
 */
export type KnightLevelId =
  | 'youth1'
  | 'youth2'
  | 'youth3'
  | 'sun1'
  | 'sun2'
  | 'sun3'
  | 'kay2'
  | 'kay3'
  | 'bro2'
  | 'bro3'
  | 'tri1'
  | 'tri3'
  | 'wit1'
  | 'wit4';

/** 一串系列任務：哪幾位騎士、要打的是第幾步 */
export type KnightChainId = 'youth' | 'sun' | 'kay' | 'brothers' | 'tristan' | 'witness';

export interface KnightChain {
  readonly id: KnightChainId;
  /** 這一串會加入的英雄；測試陣容裡已經有他們時，這幾場不讓他們重複上場 */
  readonly heroes: readonly string[];
  /** 要打的步驟（§23.8 的步驟編號）和關卡 */
  readonly steps: readonly { readonly step: number; readonly level: KnightLevelId }[];
}

export const KNIGHT_CHAINS: readonly KnightChain[] = [
  { id: 'youth', heroes: ['youth'], steps: [{ step: 1, level: 'youth1' }, { step: 2, level: 'youth2' }, { step: 3, level: 'youth3' }] },
  { id: 'sun', heroes: ['sun'], steps: [{ step: 1, level: 'sun1' }, { step: 2, level: 'sun2' }, { step: 3, level: 'sun3' }] },
  { id: 'kay', heroes: ['steward', 'elder'], steps: [{ step: 2, level: 'kay2' }, { step: 3, level: 'kay3' }] },
  { id: 'brothers', heroes: ['pure', 'hothead'], steps: [{ step: 2, level: 'bro2' }, { step: 3, level: 'bro3' }] },
  { id: 'tristan', heroes: ['hunter', 'sail'], steps: [{ step: 1, level: 'tri1' }, { step: 3, level: 'tri3' }] },
  { id: 'witness', heroes: ['witness'], steps: [{ step: 1, level: 'wit1' }, { step: 4, level: 'wit4' }] },
];

export const KNIGHT_LEVEL_IDS: readonly KnightLevelId[] = KNIGHT_CHAINS.flatMap((c) => c.steps.map((s) => s.level));

/** 參戰限制（§23.8）：最多幾組上場；沒有列出的不限制 */
export const KNIGHT_BAND_LIMIT: Readonly<Partial<Record<KnightLevelId, number>>> = { youth2: 1 };

/** 每一場用哪一張地圖；兩場城鎮防守共用一張 */
export type KnightMapId = 'glade' | 'trail' | 'lair' | 'grave' | 'burnt' | 'roadside' | 'road' | 'town' | 'field' | 'hunt' | 'hall' | 'lake' | 'hamlet';

export const KNIGHT_MAP_OF: Readonly<Record<KnightLevelId, KnightMapId>> = {
  youth1: 'glade',
  youth2: 'trail',
  youth3: 'lair',
  sun1: 'grave',
  sun2: 'burnt',
  sun3: 'roadside',
  kay2: 'road',
  kay3: 'town',
  bro2: 'field',
  bro3: 'town',
  tri1: 'hunt',
  tri3: 'hall',
  wit1: 'lake',
  wit4: 'hamlet',
};

const BASE = LAYOUTS[0]!;

/** 騎士在戰場上：開場就和我方一起（自己一組，玩家可以指揮） */
const knight = (id: string, hero: string, pos: Vec2, facing: number, extra: Partial<SpawnDef> = {}): SpawnDef => ({
  id,
  team: 'player',
  hero,
  at: pos,
  facing,
  ...extra,
});

/** 守著自己地盤的人馬 */
const GUARD: Awareness = { sight: 24, leash: 32, call: 24 };

/** 開場叫出騎士並說一段話 */
const opening = (spawns: readonly string[], talk?: string): TriggerDef => ({
  id: 'opening',
  when: { on: 'start' },
  do: [...spawns.map((group) => ({ do: 'spawn' as const, group })), ...(talk ? [{ do: 'talk' as const, talk }] : [])],
});

/** 條件成立後說最後一段話，說完才完成目標（目標一完成戰鬥就結束） */
const ending = (when: TriggerDef['when'], talk: string, objective: string): TriggerDef[] => [
  { id: 'ending', when, do: [{ do: 'talk', talk }] },
  { id: 'done', when: { on: 'talked', talk }, do: [{ do: 'objective', id: objective }] },
];

/** 對話：每句是「說話的人：台詞代碼」，說話的人沒有填時是旁白 */
const talk = (id: string, ...lines: readonly (readonly [string | null, string])[]): TalkDef => ({
  id,
  lines: lines.map(([speaker, line]) => (speaker ? { speaker, line } : { line })),
});

/** 一群敵人的波次名稱，全部打倒才算 */
const defeatedAll = (groups: readonly string[]): TriggerDef['when'] => ({ on: 'all', of: groups.map((group) => ({ on: 'defeated' as const, group })) });

// ───────────── 林中騎士 1：林間空地 ─────────────

/** 林子中間的空地，一條小路從南邊進來 */
export const GLADE = {
  clearing: { at: at(45, 52), r: 17 },
  path: [at(45, 0), at(42, 20), at(45, 40)],
  pathWidth: 7,
} as const;

const GLADE_WAVES = ['packN', 'packE', 'packW'];

const YOUTH1: LevelLayout = {
  ...BASE,
  width: 90,
  height: 90,
  start: { center: at(43, 9), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'gladeCleared' }, { type: 'protect', labels: ['youth'] }],
  enemies: [],
  script: {
    spawns: [
      knight('youth', 'youth', at(45, 53), SOUTH),
      // 圍著騎士的怪陸續從林子裡出來，不是開場就站在他身邊（設計師在 2026-12-08 要求）
      wave('closeA', at(58, 62), { grunt: 2 }, WEST),
      wave('closeB', at(32, 46), { runner: 1, grunt: 1 }, EAST),
      wave('packN', at(45, 86), { runner: 2, grunt: 2 }, SOUTH),
      wave('packE', at(86, 55), { grunt: 3 }, WEST),
      wave('packW', at(4, 58), { runner: 2, hulk: 1 }, EAST),
    ],
    triggers: [
      opening(['youth'], 'youth1.start'),
      timed('cA', 2, 'closeA'),
      timed('cB', 6, 'closeB'),
      timed('n', 9, 'packN'),
      timed('e', 22, 'packE', 'kq.youth1.more'),
      timed('w', 34, 'packW'),
      ...ending(defeatedAll(['closeA', 'closeB', ...GLADE_WAVES]), 'youth1.end', 'gladeCleared'),
    ],
    talks: [
      talk('youth1.start', [null, 'kq.youth1.s1'], ['youth', 'kq.youth1.s2']),
      talk('youth1.end', ['youth', 'kq.youth1.e1'], ['champion', 'kq.youth1.e2'], ['youth', 'kq.youth1.e3']),
    ],
  },
};

// ───────────── 林中騎士 2：追蹤 ─────────────

/** 北邊的林子裡一條彎彎曲曲的獸徑，盡頭是巨獸的窩 */
export const TRAIL = {
  path: [at(40, 2), at(30, 30), at(48, 55), at(32, 80), at(50, 105), at(40, 135)],
  pathWidth: 6,
  clearings: [
    { at: at(40, 8), r: 8 },
    { at: at(48, 55), r: 8 },
    { at: at(32, 80), r: 7 },
    { at: at(40, 136), r: 12 },
  ],
} as const;

const YOUTH2: LevelLayout = {
  ...BASE,
  width: 80,
  height: 150,
  start: { center: at(40, 9), facing: NORTH, width: null },
  objectives: [
    { type: 'script', id: 'beastFound' },
    { type: 'escape', zone: { center: at(40, 8), radius: 7 }, minimum: 1, clear: 8 },
    { type: 'protect', labels: ['youth'] },
  ],
  enemies: [camp('trailA', at(48, 58), { grunt: 2 }), camp('reeds', at(34, 82), { pouncer: 1 }, HIDDEN), camp('trailB', at(50, 102), { runner: 2 })],
  script: {
    spawns: [
      knight('youth', 'youth', at(46, 12), NORTH),
      // 巨獸：守著自己的窩，不追太遠【暫定】
      { id: 'beast', team: 'enemy', kinds: { giant: 1 }, label: 'beast', at: at(40, 141), facing: SOUTH, toughness: 3, mission: { type: 'camp', awareness: { sight: 14, leash: 18, call: 0 } } },
      wave('chasers', at(40, 146), { runner: 3 }, SOUTH),
    ],
    triggers: [
      opening(['youth'], 'youth2.start'),
      { id: 'track1', when: { on: 'enter', area: { center: at(30, 30), radius: 8 } }, do: [{ do: 'say', line: 'kq.youth2.track1' }] },
      { id: 'track2', when: { on: 'enter', area: { center: at(32, 80), radius: 8 } }, do: [{ do: 'say', line: 'kq.youth2.track2' }] },
      { id: 'lair', when: { on: 'enter', area: { center: at(40, 122), radius: 10 } }, do: [{ do: 'spawn', group: 'beast' }, { do: 'talk', talk: 'youth2.found' }] },
      { id: 'found', when: { on: 'talked', talk: 'youth2.found' }, do: [{ do: 'objective', id: 'beastFound' }, { do: 'spawn', group: 'chasers' }] },
    ],
    talks: [
      talk('youth2.start', ['youth', 'kq.youth2.s1'], ['youth', 'kq.youth2.s2']),
      talk('youth2.found', [null, 'kq.youth2.f1'], ['youth', 'kq.youth2.f2'], ['champion', 'kq.youth2.f3']),
    ],
  },
};

// ───────────── 林中騎士 3：巨獸的窩 ─────────────

/** 兩側是岩壁的谷地，北邊盡頭是巨獸的窩 */
export const LAIR = {
  valley: [at(55, 0), at(50, 40), at(58, 70), at(55, 100)],
  valleyWidth: 44,
  den: { at: at(55, 86), r: 12 },
} as const;

const LAIR_WAVES = ['broodW', 'broodE'];

const YOUTH3: LevelLayout = {
  ...BASE,
  width: 110,
  height: 100,
  start: { center: at(54, 9), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'beastDown' }, { type: 'protect', labels: ['youth'] }],
  enemies: [camp('broodA', at(40, 46), { runner: 2, grunt: 1 }), camp('broodB', at(70, 52), { grunt: 3 }), camp('denGuard', at(55, 72), { hulk: 1, grunt: 2 })],
  script: {
    spawns: [
      knight('youth', 'youth', at(62, 12), NORTH),
      { id: 'beast', team: 'enemy', kinds: { giant: 1 }, label: 'beast', at: at(55, 89), facing: SOUTH, toughness: 4, mission: { type: 'camp', awareness: { sight: 20, leash: 30, call: 30 } } },
      wave('broodW', at(30, 92), { runner: 2, grunt: 2 }, SOUTH),
      wave('broodE', at(80, 92), { grunt: 2, hulk: 1 }, SOUTH),
    ],
    triggers: [
      opening(['youth', 'beast'], 'youth3.start'),
      { id: 'brood', when: { on: 'enter', area: { center: at(55, 62), radius: 14 } }, do: [{ do: 'spawn', group: 'broodW' }, { do: 'spawn', group: 'broodE' }, { do: 'say', line: 'kq.youth3.brood' }] },
      ...ending({ on: 'defeated', group: 'beast' }, 'youth3.end', 'beastDown'),
    ],
    talks: [
      talk('youth3.start', ['youth', 'kq.youth3.s1'], ['champion', 'kq.youth3.s2']),
      talk('youth3.end', ['youth', 'kq.youth3.e1'], [null, 'kq.youth3.e2']),
    ],
  },
};

/** 林中騎士的巨獸的波次（測試用） */
export const LAIR_WAVE_IDS = LAIR_WAVES;

// ───────────── 日盛騎士 1：墳地 ─────────────

/** 墳地：一排排的墓碑，北邊是倒塌的小禮拜堂 */
export const GRAVE = {
  yard: { x: 18, y: 26, w: 54, h: 46 },
  /** 墓碑的間距 */
  row: 5,
  chapel: { x: 36, y: 78, w: 18, h: 8 },
} as const;

const GRAVE_WAVES = ['dead1', 'dead2', 'dead3', 'dead4'];

/** 他前幾次輪迴的屍體：大劍士的數值打折，外觀是日盛騎士【暫定】 */
const corpses = (id: string, pos: Vec2, n: number, facing: number): SpawnDef => ({ id, team: 'enemy', kinds: { greatsword: n }, look: 'sun', skin: 'sunCorpse', label: 'sunDead', at: pos, facing, toughness: 0.6 });

const SUN1: LevelLayout = {
  ...BASE,
  width: 90,
  height: 90,
  start: { center: at(45, 9), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'graveQuiet' }],
  enemies: [],
  script: {
    spawns: [
      corpses('dead1', at(45, 56), 3, SOUTH),
      corpses('dead2', at(84, 50), 3, WEST),
      corpses('dead3', at(6, 54), 3, EAST),
      corpses('dead4', at(45, 74), 4, SOUTH),
      { id: 'sunAlive', team: 'player', hero: 'sun', at: at(45, 50), facing: SOUTH, hp: 0.3 },
    ],
    triggers: [
      { id: 'opening', when: { on: 'start' }, do: [{ do: 'talk', talk: 'sun1.start' }] },
      timed('d1', 4, 'dead1', 'kq.sun1.rise'),
      timed('d2', 20, 'dead2'),
      timed('d3', 34, 'dead3', 'kq.sun1.more'),
      timed('d4', 52, 'dead4'),
      // 每倒下一群，活著的他就痛一次
      ...GRAVE_WAVES.map((g, i): TriggerDef => ({ id: `pain${i + 1}`, when: { on: 'defeated', group: g }, do: [{ do: 'say', line: `kq.sun1.pain${i + 1}` }] })),
      { id: 'rise', when: defeatedAll(GRAVE_WAVES), delay: 2, do: [{ do: 'spawn', group: 'sunAlive' }, { do: 'talk', talk: 'sun1.end' }] },
      { id: 'done', when: { on: 'talked', talk: 'sun1.end' }, do: [{ do: 'objective', id: 'graveQuiet' }] },
    ],
    talks: [
      talk('sun1.start', [null, 'kq.sun1.s1'], [null, 'kq.sun1.s2']),
      talk('sun1.end', [null, 'kq.sun1.e1'], ['sun', 'kq.sun1.e2'], ['sun', 'kq.sun1.e3']),
    ],
  },
};

/** 墳地的波次（測試用） */
export const GRAVE_WAVE_IDS = GRAVE_WAVES;

// ───────────── 日盛騎士 2：怪物的巢穴 ─────────────

/** 燒毀的村子：倒塌的房子，三個怪物的巢穴 */
export const BURNT = {
  ruins: [
    { x: 30, y: 30, w: 7, h: 6 },
    { x: 70, y: 28, w: 6, h: 7 },
    { x: 46, y: 58, w: 8, h: 6 },
    { x: 16, y: 52, w: 6, h: 6 },
    { x: 84, y: 54, w: 7, h: 5 },
    { x: 62, y: 80, w: 6, h: 6 },
  ],
  nests: [at(24, 76), at(88, 78), at(58, 42)],
} as const;

const NEST_IDS = ['nestWest', 'nestEast', 'nestMiddle'];

const SUN2: LevelLayout = {
  ...BASE,
  width: 110,
  height: 100,
  start: { center: at(55, 9), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'nestsBurned' }, { type: 'protect', labels: ['sun'] }],
  enemies: [
    camp('nestWestGuard', at(28, 70), { grunt: 2, runner: 1 }),
    camp('nestEastGuard', at(84, 72), { grunt: 3 }),
    camp('nestMiddleGuard', at(58, 48), { runner: 2, grunt: 1 }),
    patrol('ash', [at(40, 40), at(75, 45), at(70, 70), at(35, 62)], { grunt: 2 }),
  ],
  script: {
    objects: NEST_IDS.map((id, i) => ({ id, kind: 'altar' as const, pos: BURNT.nests[i]!, w: 2.4, h: 2.4, height: 0.6, seconds: 4, once: true })),
    spawns: [
      knight('sun', 'sun', at(62, 12), NORTH),
      wave('fromWest', at(8, 92), { grunt: 3, runner: 1 }, EAST),
      wave('fromEast', at(104, 94), { hulk: 1, grunt: 2 }, WEST),
      wave('fromMiddle', at(58, 96), { runner: 3 }, SOUTH),
    ],
    triggers: [
      opening(['sun'], 'sun2.start'),
      { id: 'nearWest', when: { on: 'enter', area: { center: BURNT.nests[0]!, radius: 14 } }, do: [{ do: 'spawn', group: 'fromWest' }] },
      { id: 'nearEast', when: { on: 'enter', area: { center: BURNT.nests[1]!, radius: 14 } }, do: [{ do: 'spawn', group: 'fromEast' }] },
      { id: 'nearMiddle', when: { on: 'enter', area: { center: BURNT.nests[2]!, radius: 12 } }, do: [{ do: 'spawn', group: 'fromMiddle' }] },
      ...NEST_IDS.map((id): TriggerDef => ({ id: `burn-${id}`, when: { on: 'interact', object: id }, do: [{ do: 'say', line: 'kq.sun2.burn' }] })),
      ...ending({ on: 'all', of: NEST_IDS.map((id) => ({ on: 'fired' as const, trigger: `burn-${id}` })) }, 'sun2.end', 'nestsBurned'),
    ],
    talks: [
      talk('sun2.start', [null, 'kq.sun2.s1'], ['sun', 'kq.sun2.s2']),
      talk('sun2.end', ['sun', 'kq.sun2.e1'], ['sun', 'kq.sun2.e2']),
    ],
  },
};

/** 巢穴的物件代號（測試用） */
export const NEST_OBJECT_IDS = NEST_IDS;

// ───────────── 日盛騎士 3：倒在路邊 ─────────────

/** 東西向的路，兩側是樹林 */
export const ROADSIDE = {
  road: [at(0, 36), at(40, 34), at(80, 38), at(120, 35)],
  roadWidth: 7,
} as const;

const ROADSIDE_WAVES = ['east', 'north', 'south'];

const SUN3: LevelLayout = {
  ...BASE,
  width: 120,
  height: 70,
  start: { center: at(40, 34), facing: EAST, width: null },
  objectives: [{ type: 'script', id: 'sunSaved' }, { type: 'protect', labels: ['sun'] }],
  enemies: [],
  script: {
    spawns: [
      // 重傷倒在路邊：帶著 30% 生命上場（§23.8）
      knight('sun', 'sun', at(86, 36), WEST, { hp: 0.3 }),
      wave('pickers', at(100, 37), { grunt: 2 }, WEST),
      wave('east', at(117, 30), { runner: 2, grunt: 2 }, WEST),
      wave('north', at(90, 67), { grunt: 3 }, SOUTH),
      wave('south', at(84, 3), { hulk: 1, grunt: 2 }, NORTH),
    ],
    triggers: [
      opening(['sun'], 'sun3.start'),
      timed('p', 3, 'pickers'),
      timed('e', 10, 'east', 'kq.sun3.more'),
      timed('n', 22, 'north'),
      timed('s', 40, 'south', 'kq.sun3.last'),
      ...ending(defeatedAll(['pickers', ...ROADSIDE_WAVES]), 'sun3.end', 'sunSaved'),
    ],
    talks: [talk('sun3.start', [null, 'kq.sun3.s1'], ['sun', 'kq.sun3.s2']), talk('sun3.end', ['sun', 'kq.sun3.e1'], [null, 'kq.sun3.e2'])],
  },
};

// ───────────── 凱和老騎士 2：撤離 ─────────────

/** 田野中間的路；西邊是我方，東邊是老騎士帶著農民 */
export const ROAD = {
  road: [at(0, 35), at(45, 32), at(90, 38), at(130, 35)],
  roadWidth: 6,
  /** 田邊的籬笆 */
  fences: [
    { x: 30, y: 12, w: 18, h: 0.4 },
    { x: 60, y: 56, w: 20, h: 0.4 },
    { x: 96, y: 14, w: 0.4, h: 12 },
  ],
} as const;

/** 撤離區：我方出發的地方 */
const EVAC = { center: at(14, 35), radius: 9 };

const KAY2: LevelLayout = {
  ...BASE,
  width: 130,
  height: 70,
  start: { center: at(16, 35), facing: EAST, width: null },
  objectives: [{ type: 'script', id: 'evacuated' }, { type: 'protect', labels: ['elder'] }, { type: 'protect', labels: ['elderFolk'], need: 1 }],
  enemies: [camp('roadA', at(60, 30), { grunt: 3 }), camp('fieldB', at(78, 50), { runner: 2, grunt: 1 })],
  script: {
    spawns: [
      // 老騎士帶著三名農民（民兵的數值），隊長倒下時農民會亂逃【暫定】
      { id: 'elderFolk', team: 'player', hero: 'elder', kinds: { militia: 3 }, at: at(110, 36), facing: WEST, rout: 'scatter', tags: ['bait'] },
      wave('chasers', at(127, 34), { grunt: 3, runner: 2 }, WEST),
      wave('flank', at(110, 67), { hulk: 1, grunt: 2 }, SOUTH),
    ],
    triggers: [
      opening(['elderFolk'], 'kay2.start'),
      timed('c', 8, 'chasers', 'kq.kay2.chase'),
      timed('f', 26, 'flank'),
      ...ending(
        {
          on: 'all',
          of: [
            { on: 'enter', area: EVAC, who: { labels: ['elder'] } },
            { on: 'enter', area: EVAC, who: { labels: ['elderFolk'] } },
          ],
        },
        'kay2.end',
        'evacuated',
      ),
    ],
    talks: [
      talk('kay2.start', ['elder', 'kq.kay2.s1'], ['elder', 'kq.kay2.s2'], ['champion', 'kq.kay2.s3']),
      talk('kay2.end', ['elder', 'kq.kay2.e1'], ['champion', 'kq.kay2.e2']),
    ],
  },
};

// ───────────── 城鎮防守（凱和老騎士 3、兩兄弟 3） ─────────────

/** 木柵圍起來的小鎮，四面各有一道門；中間是廣場 */
export const TOWN = {
  wall: { x0: 18, y0: 18, x1: 82, y1: 82 },
  gate: 8,
  square: { at: at(50, 50), r: 10 },
  huts: [
    { x: 26, y: 26, w: 7, h: 6 },
    { x: 38, y: 24, w: 6, h: 6 },
    { x: 60, y: 25, w: 7, h: 6 },
    { x: 70, y: 28, w: 6, h: 7 },
    { x: 24, y: 60, w: 6, h: 7 },
    { x: 30, y: 70, w: 7, h: 6 },
    { x: 60, y: 68, w: 7, h: 6 },
    { x: 70, y: 60, w: 6, h: 7 },
    { x: 24, y: 38, w: 6, h: 6 },
    { x: 70, y: 38, w: 6, h: 6 },
  ],
} as const;

/** 四道門外的位置 */
const GATE_OUT = { north: at(50, 96), east: at(96, 50), south: at(50, 4), west: at(4, 50) } as const;
/** 廣場上每組的起點 */
const SQUARE_SPOTS = [at(50, 50), at(44, 46), at(56, 54), at(44, 54), at(56, 46), at(50, 42), at(50, 58), at(42, 50)];

const KAY3_WAVES = ['north1', 'east1', 'north2', 'east2', 'both'];

const KAY3: LevelLayout = {
  ...BASE,
  width: 100,
  height: 100,
  start: { center: at(50, 50), facing: NORTH, width: null, spots: SQUARE_SPOTS },
  objectives: [{ type: 'script', id: 'townHeld' }, { type: 'protect', labels: ['steward', 'elder'] }],
  enemies: [],
  script: {
    spawns: [
      knight('steward', 'steward', at(46, 58), NORTH),
      knight('elder', 'elder', at(54, 58), NORTH),
      wave('north1', GATE_OUT.north, { grunt: 4, runner: 1 }, SOUTH),
      wave('east1', GATE_OUT.east, { runner: 3, grunt: 2 }, WEST),
      wave('north2', GATE_OUT.north, { hulk: 1, grunt: 3 }, SOUTH),
      wave('east2', GATE_OUT.east, { hulk: 1, grunt: 2, pouncer: 1 }, WEST),
      wave('both', at(90, 92), { hulk: 1, runner: 3, grunt: 2 }, SOUTH),
    ],
    triggers: [
      opening(['steward', 'elder'], 'kay3.start'),
      timed('k1', 6, 'north1', 'kq.town.north'),
      timed('k2', 24, 'east1', 'kq.town.east'),
      timed('k3', 50, 'north2'),
      timed('k4', 72, 'east2'),
      timed('k5', 95, 'both', 'kq.town.last'),
      ...ending(defeatedAll(KAY3_WAVES), 'kay3.end', 'townHeld'),
    ],
    talks: [
      talk('kay3.start', ['steward', 'kq.kay3.s1'], ['elder', 'kq.kay3.s2'], ['steward', 'kq.kay3.s3']),
      talk('kay3.end', ['elder', 'kq.kay3.e1'], ['steward', 'kq.kay3.e2'], [null, 'kq.kay3.e3']),
    ],
  },
};

const BRO3_WAVES = ['west1', 'south1', 'west2', 'south2', 'both'];

const BRO3: LevelLayout = {
  ...KAY3,
  start: { center: at(50, 50), facing: WEST, width: null, spots: SQUARE_SPOTS },
  objectives: [{ type: 'script', id: 'townHeld' }, { type: 'protect', labels: ['pure', 'hothead'] }],
  script: {
    spawns: [
      knight('pure', 'pure', at(46, 58), WEST),
      knight('hothead', 'hothead', at(54, 58), WEST),
      wave('west1', GATE_OUT.west, { grunt: 4, runner: 1 }, EAST),
      wave('south1', GATE_OUT.south, { runner: 3, grunt: 2 }, NORTH),
      wave('west2', GATE_OUT.west, { hulk: 1, grunt: 3, pouncer: 1 }, EAST),
      wave('south2', GATE_OUT.south, { hulk: 1, grunt: 3 }, NORTH),
      wave('both', at(8, 10), { hulk: 2, runner: 2, grunt: 2 }, NORTH),
    ],
    triggers: [
      opening(['pure', 'hothead'], 'bro3.start'),
      timed('b1', 6, 'west1', 'kq.town.west'),
      timed('b2', 24, 'south1', 'kq.town.south'),
      timed('b3', 50, 'west2'),
      timed('b4', 72, 'south2'),
      timed('b5', 95, 'both', 'kq.town.last'),
      ...ending(defeatedAll(BRO3_WAVES), 'bro3.end', 'townHeld'),
    ],
    talks: [
      talk('bro3.start', ['hothead', 'kq.bro3.s1'], ['pure', 'kq.bro3.s2'], ['hothead', 'kq.bro3.s3'], ['pure', 'kq.bro3.s4']),
      talk('bro3.end', ['hothead', 'kq.bro3.e1'], ['pure', 'kq.bro3.e2'], [null, 'kq.bro3.e3']),
    ],
  },
};

// ───────────── 兩兄弟 2：弟弟被圍 ─────────────

/** 田地和籬笆，中間一座倒了一半的風車 */
export const FIELD = {
  mill: { x: 46, y: 64, w: 6, h: 6 },
  fences: [
    { x: 14, y: 30, w: 24, h: 0.4 },
    { x: 62, y: 30, w: 24, h: 0.4 },
    { x: 14, y: 80, w: 22, h: 0.4 },
    { x: 66, y: 78, w: 20, h: 0.4 },
    { x: 30, y: 40, w: 0.4, h: 16 },
    { x: 72, y: 42, w: 0.4, h: 14 },
  ],
} as const;

const BRO2: LevelLayout = {
  ...BASE,
  width: 100,
  height: 100,
  start: { center: at(50, 10), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'brotherSaved' }, { type: 'protect', labels: ['hothead', 'pure'] }],
  enemies: [],
  script: {
    spawns: [
      knight('hothead', 'hothead', at(50, 52), SOUTH),
      // 圍著弟弟的怪陸續出現（設計師在 2026-12-08 要求）
      wave('ringA', at(64, 58), { grunt: 2 }, WEST),
      wave('ringB', at(36, 48), { runner: 2 }, EAST),
      wave('ringC', at(50, 38), { grunt: 1, hulk: 1 }, NORTH),
      // 哥哥帶著村民趕來（村民用民兵的數值）【暫定】
      { id: 'broFolk', team: 'player', hero: 'pure', kinds: { militia: 3 }, at: at(50, 94), facing: SOUTH, rout: 'scatter' },
      wave('east', at(96, 56), { grunt: 3, runner: 1 }, WEST),
      wave('west', at(4, 60), { grunt: 2, hulk: 1 }, EAST),
    ],
    triggers: [
      opening(['hothead'], 'bro2.start'),
      timed('rA', 2, 'ringA'),
      timed('rB', 5, 'ringB'),
      timed('rC', 9, 'ringC'),
      { id: 'brother', when: { on: 'time', seconds: 7 }, do: [{ do: 'spawn', group: 'broFolk' }, { do: 'say', line: 'kq.bro2.brother' }] },
      timed('e', 16, 'east'),
      timed('w', 30, 'west', 'kq.bro2.more'),
      ...ending(defeatedAll(['ringA', 'ringB', 'ringC', 'east', 'west']), 'bro2.end', 'brotherSaved'),
    ],
    talks: [
      talk('bro2.start', [null, 'kq.bro2.s1'], ['hothead', 'kq.bro2.s2']),
      talk('bro2.end', ['pure', 'kq.bro2.e1'], ['hothead', 'kq.bro2.e2'], ['pure', 'kq.bro2.e3']),
    ],
  },
};

// ───────────── 崔斯坦 1：見人就殺的獵人 ─────────────

/** 林子中間的小丘，丘上有倒塌的瞭望台；獵人騎士在上面 */
export const HUNT = {
  hill: { at: at(55, 62), r: 15, height: 3 },
  tower: [
    { x: 50, y: 66, w: 8, h: 1 },
    { x: 50, y: 58, w: 1, h: 6 },
  ],
} as const;

const TRI1: LevelLayout = {
  ...BASE,
  width: 100,
  height: 100,
  start: { center: at(30, 10), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'hunterDriven' }, { type: 'protect', labels: ['triFolk'], need: 2 }],
  enemies: [camp('woodsA', at(22, 70), { grunt: 2 }), camp('woodsB', at(84, 76), { runner: 2 }), camp('woodsC', at(76, 36), { grunt: 2, runner: 1 })],
  script: {
    spawns: [
      // 還沒恢復理智的獵人騎士：敵方，守在小丘上不追遠【暫定】
      { id: 'hunter', team: 'enemy', hero: 'hunter', at: at(54, 62), facing: SOUTH, toughness: 1.5, mission: { type: 'camp', awareness: { sight: 32, leash: 12, call: 0 } } },
      // 逃難的村民：跟著第 1 組走，怪物會優先追他們
      { id: 'triFolk', team: 'player', kinds: { militia: 4 }, at: at(40, 30), facing: SOUTH, band: { band: 1 }, rout: 'scatter', tags: ['bait'] },
    ],
    triggers: [
      opening(['hunter', 'triFolk'], 'tri1.start'),
      { id: 'close', when: { on: 'enter', area: { center: HUNT.hill.at, radius: 30 } }, do: [{ do: 'say', line: 'kq.tri1.arrows' }] },
      // 打到剩一半就逃走（§23.8：首席打敗他，他逃走）
      ...ending({ on: 'hurt', who: { team: 'enemy', labels: ['hunter'] }, below: 0.5 }, 'tri1.end', 'hunterDriven'),
    ],
    talks: [talk('tri1.start', [null, 'kq.tri1.s1'], [null, 'kq.tri1.s2']), talk('tri1.end', ['hunter', 'kq.tri1.e1'], [null, 'kq.tri1.e2'])],
  },
};

// ───────────── 崔斯坦 3：馬克國王 ─────────────

/** 半毀的城堡：外牆圍出中庭，南邊是城門，北邊是主堡 */
export const HALL = {
  walls: { x0: 28, y0: 46, x1: 82, y1: 98 },
  gate: 10,
  keep: { x: 47, y: 90, w: 16, h: 8 },
} as const;

const TRI3: LevelLayout = {
  ...BASE,
  width: 110,
  height: 110,
  start: { center: at(55, 10), facing: NORTH, width: null },
  objectives: [{ type: 'script', id: 'markDown' }, { type: 'protect', labels: ['hunter'] }],
  enemies: [
    camp('gateWatch', at(55, 36), { militia: 3, skirmisher: 2 }, GUARD),
    camp('courtyard', at(55, 64), { guard: 3, polearm: 2 }, GUARD),
    camp('wallWest', at(36, 74), { archer: 2 }, GUARD),
    camp('wallEast', at(74, 74), { archer: 2 }, GUARD),
  ],
  script: {
    spawns: [
      knight('hunter', 'hunter', at(48, 12), NORTH),
      // 馬克國王：大劍士的數值，生命 4 倍【暫定】；外觀先用敵方的大劍士
      { id: 'mark', team: 'enemy', kinds: { greatsword: 1 }, skin: 'mark', label: 'mark', at: at(55, 84), facing: SOUTH, toughness: 4, mission: { type: 'camp', awareness: GUARD } },
      { id: 'sail', team: 'player', hero: 'sail', at: at(55, 86), facing: SOUTH },
    ],
    triggers: [
      opening(['hunter', 'mark'], 'tri3.start'),
      { id: 'inside', when: { on: 'enter', area: { center: at(55, 56), radius: 10 } }, do: [{ do: 'say', line: 'kq.tri3.inside' }] },
      { id: 'freed', when: { on: 'defeated', group: 'mark' }, delay: 1.5, do: [{ do: 'spawn', group: 'sail' }, { do: 'talk', talk: 'tri3.end' }] },
      { id: 'done', when: { on: 'talked', talk: 'tri3.end' }, do: [{ do: 'objective', id: 'markDown' }] },
    ],
    talks: [
      talk('tri3.start', ['hunter', 'kq.tri3.s1'], ['champion', 'kq.tri3.s2']),
      talk('tri3.end', [null, 'kq.tri3.e1'], ['sail', 'kq.tri3.e2'], ['hunter', 'kq.tri3.e3']),
    ],
  },
};

// ───────────── 斷手騎士 1：湖邊 ─────────────

/** 東邊是湖，西邊是林子；斷手騎士在湖岸和怪物打 */
export const LAKE = {
  lake: { at: at(92, 45), r: 24 },
  shore: 5,
} as const;

const WIT1_WAVES = ['north', 'south'];

const WIT1: LevelLayout = {
  ...BASE,
  width: 100,
  height: 90,
  start: { center: at(12, 45), facing: EAST, width: null },
  objectives: [{ type: 'script', id: 'shoreCleared' }, { type: 'protect', labels: ['witness'] }],
  enemies: [],
  script: {
    spawns: [
      knight('witness', 'witness', at(58, 45), EAST),
      // 湖岸的怪陸續出現（設計師在 2026-12-08 要求）
      wave('shoreA', at(60, 58), { grunt: 2 }, NORTH),
      wave('shoreB', at(56, 32), { runner: 2 }, SOUTH),
      wave('north', at(56, 87), { grunt: 3, hulk: 1 }, SOUTH),
      wave('south', at(52, 3), { runner: 3, grunt: 2 }, NORTH),
    ],
    triggers: [
      opening(['witness'], 'wit1.start'),
      timed('sA', 2, 'shoreA'),
      timed('sB', 6, 'shoreB'),
      timed('n', 12, 'north', 'kq.wit1.more'),
      timed('s', 28, 'south'),
      ...ending(defeatedAll(['shoreA', 'shoreB', ...WIT1_WAVES]), 'wit1.end', 'shoreCleared'),
    ],
    talks: [
      talk('wit1.start', [null, 'kq.wit1.s1'], ['witness', 'kq.wit1.s2']),
      talk('wit1.end', ['witness', 'kq.wit1.e1'], ['champion', 'kq.wit1.e2'], ['witness', 'kq.wit1.e3']),
    ],
  },
};

// ───────────── 斷手騎士 4：護著村民 ─────────────

/** 路東邊的小村子：幾間小屋圍著一塊空地 */
export const HAMLET = {
  road: [at(0, 40), at(50, 38), at(120, 42)],
  roadWidth: 6,
  huts: [
    { x: 80, y: 50, w: 6, h: 5 },
    { x: 96, y: 48, w: 5, h: 6 },
    { x: 82, y: 26, w: 6, h: 5 },
    { x: 98, y: 28, w: 5, h: 6 },
  ],
} as const;

const WIT4_WAVES = ['north', 'east', 'south', 'last'];

const WIT4: LevelLayout = {
  ...BASE,
  width: 120,
  height: 80,
  start: { center: at(14, 40), facing: EAST, width: null },
  objectives: [{ type: 'script', id: 'hamletHeld' }, { type: 'protect', labels: ['witness'] }, { type: 'protect', labels: ['witFolk'], need: 2 }],
  enemies: [],
  script: {
    spawns: [
      // 斷手騎士帶著四名村民（民兵的數值）；隊長倒下時村民會亂逃【暫定】
      { id: 'witFolk', team: 'player', hero: 'witness', kinds: { militia: 4 }, at: at(90, 40), facing: EAST, rout: 'scatter', tags: ['bait'] },
      wave('north', at(90, 77), { grunt: 3 }, SOUTH),
      wave('east', at(117, 40), { runner: 2, grunt: 2 }, WEST),
      wave('south', at(88, 3), { hulk: 1, grunt: 3 }, NORTH),
      wave('last', at(116, 72), { hulk: 1, runner: 2, grunt: 2 }, SOUTH),
    ],
    triggers: [
      opening(['witFolk'], 'wit4.start'),
      timed('n', 5, 'north'),
      timed('e', 16, 'east', 'kq.wit4.more'),
      timed('s', 32, 'south'),
      timed('l', 55, 'last', 'kq.wit4.last'),
      ...ending(defeatedAll(WIT4_WAVES), 'wit4.end', 'hamletHeld'),
    ],
    talks: [
      talk('wit4.start', [null, 'kq.wit4.s1'], ['witness', 'kq.wit4.s2']),
      talk('wit4.end', ['witness', 'kq.wit4.e1'], ['witness', 'kq.wit4.e2'], [null, 'kq.wit4.e3']),
    ],
  },
};

export const KNIGHT_LAYOUTS: Readonly<Record<KnightLevelId, LevelLayout>> = {
  youth1: YOUTH1,
  youth2: YOUTH2,
  youth3: YOUTH3,
  sun1: SUN1,
  sun2: SUN2,
  sun3: SUN3,
  kay2: KAY2,
  kay3: KAY3,
  bro2: BRO2,
  bro3: BRO3,
  tri1: TRI1,
  tri3: TRI3,
  wit1: WIT1,
  wit4: WIT4,
};
