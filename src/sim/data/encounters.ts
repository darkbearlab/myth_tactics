import type { Vec2 } from '../math';
import type { LevelLayout } from './levelLayouts';
import { LAYOUTS } from './levelLayouts';
import type { LevelScript, SpawnDef, TriggerDef } from './script';
import type { Awareness, SquadDef } from './squads';
import type { UnitKind } from './units';

/**
 * 遭遇戰（設計師在 2026-12-08 要求，SPEC §24）：在不同地形遭遇怪物或盜賊的普通戰鬥，先放在「試玩」。
 * 這裡是地圖大小、起點、目標、敵人和腳本；地形由 tools/makeEncounters.ts 依下面的幾何資料產生。
 * 所有位置、人數和時間都是【暫定】佔位值，沒有依勝率調整過。
 */
export type EncounterId = 'forest' | 'bridge' | 'bandits' | 'hold' | 'swamp' | 'escort' | 'night';
export const ENCOUNTER_IDS: readonly EncounterId[] = ['forest', 'bridge', 'bandits', 'hold', 'swamp', 'escort', 'night'];

export const NORTH = Math.PI / 2;
export const SOUTH = -Math.PI / 2;
export const EAST = 0;
export const WEST = Math.PI;

export const at = (x: number, y: number): Vec2 => ({ x, y });

export type Kinds = Readonly<Partial<Record<UnitKind, number>>>;

/** 單獨的怪：看得到才動，不太會叫同伴 */
export const LONE: Awareness = { sight: 22, leash: 30, call: 6 };
/** 躲在草叢裡：看得很近 */
export const HIDDEN: Awareness = { sight: 9, leash: 30, call: 0 };
/** 盜賊：互相呼應 */
const BANDIT: Awareness = { sight: 20, leash: 35, call: 30 };

export const camp = (id: string, center: Vec2, kinds: Kinds, awareness: Awareness = LONE, facing = SOUTH): SquadDef => ({
  id,
  team: 'enemy',
  kinds,
  center,
  facing,
  formation: 'loose',
  width: null,
  mission: { type: 'camp', awareness },
});

export const patrol = (id: string, route: readonly [Vec2, Vec2, ...Vec2[]], kinds: Kinds): SquadDef => ({
  ...camp(id, route[0], kinds),
  mission: { type: 'patrol', route, awareness: LONE },
});

/** 敵人一波一波進場：腳本生成，直接進攻 */
export const wave = (id: string, center: Vec2, kinds: Kinds, facing: number): SpawnDef => ({ id, team: 'enemy', kinds, at: center, facing, formation: 'loose' });

/** 第幾秒叫出哪一波，並顯示一句旁白 */
export const timed = (id: string, seconds: number, group: string, line?: string): TriggerDef => ({
  id,
  when: { on: 'time', seconds },
  do: [{ do: 'spawn', group }, ...(line ? [{ do: 'say' as const, line }] : [])],
});

/** 所有波次都被打倒後完成腳本目標 */
export const allDefeated = (id: string, groups: readonly string[], objective: string): TriggerDef => ({
  id,
  when: { on: 'all', of: groups.map((group) => ({ on: 'defeated' as const, group })) },
  do: [{ do: 'objective', id: objective }],
});

const BASE = LAYOUTS[0]!;

// ───────────── 林中突破 ─────────────

/** 林子：一條彎曲的小路和幾塊空地，其他地方是樹林（擋視線）和走不過去的密林 */
export const FOREST = {
  trail: [at(50, 2), at(42, 24), at(55, 44), at(40, 64), at(60, 84), at(48, 104), at(50, 128)],
  trailWidth: 6,
  clearings: [
    { at: at(50, 10), r: 9 },
    { at: at(30, 40), r: 8 },
    { at: at(72, 60), r: 9 },
    { at: at(34, 90), r: 8 },
    { at: at(66, 108), r: 7 },
    { at: at(50, 121), r: 9 },
  ],
} as const;

const FOREST_LAYOUT: LevelLayout = {
  ...BASE,
  width: 100,
  height: 130,
  start: { center: at(50, 9), facing: NORTH, width: null },
  objectives: [{ type: 'escape', zone: { center: at(50, 124), radius: 6 }, minimum: 1, clear: 10 }],
  enemies: [
    camp('pathA', at(40, 26), { grunt: 2 }),
    camp('clearingWest', at(30, 41), { runner: 2 }),
    camp('clearingEast', at(72, 60), { grunt: 3 }),
    camp('bushes', at(50, 70), { pouncer: 1 }, HIDDEN),
    camp('clearingNorth', at(34, 90), { hulk: 1, grunt: 1 }),
    patrol('trailRunners', [at(60, 84), at(66, 104), at(48, 104)], { runner: 2 }),
    camp('hidden', at(66, 108), { grunt: 2 }, HIDDEN),
    camp('exitGuard', at(50, 116), { hulk: 1, grunt: 2 }),
  ],
};

// ───────────── 橋上包夾 ─────────────

/** 一條南北向的深河，只有中間一座寬石橋；隊伍走到橋中間時兩岸的怪一起圍上來 */
export const BRIDGE = {
  river: { x: 60, deep: 24, shallows: 4 },
  bridge: { from: at(42, 45), to: at(78, 45), width: 14 },
} as const;

const BRIDGE_WAVES = ['east1', 'west1', 'east2', 'west2'];

const BRIDGE_SCRIPT: LevelScript = {
  spawns: [
    wave('east1', at(100, 45), { grunt: 4, runner: 2 }, WEST),
    wave('west1', at(20, 45), { grunt: 3, runner: 2 }, EAST),
    wave('east2', at(104, 30), { hulk: 1, grunt: 3 }, WEST),
    wave('west2', at(16, 60), { hulk: 1, grunt: 2, runner: 1 }, EAST),
  ],
  triggers: [
    timed('eastA', 4, 'east1', 'enc.bridge.east'),
    timed('westA', 16, 'west1', 'enc.bridge.west'),
    timed('eastB', 50, 'east2'),
    timed('westB', 62, 'west2', 'enc.bridge.more'),
    allDefeated('cleared', BRIDGE_WAVES, 'bridgeCleared'),
  ],
};

const BRIDGE_LAYOUT: LevelLayout = {
  ...BASE,
  width: 120,
  height: 90,
  // 每組站在橋上不同的位置，面向東岸；組多時排到兩岸的橋頭
  start: { center: at(60, 45), facing: EAST, width: null, spots: [60, 53, 67, 46, 74, 39, 81, 88].map((x) => at(x, 45)) },
  objectives: [{ type: 'script', id: 'bridgeCleared' }],
  enemies: [],
  script: BRIDGE_SCRIPT,
};

// ───────────── 盜賊攔路 ─────────────

/** 東西向的路穿過兩側有樹林和山脊的谷地；東邊有路障 */
export const BANDIT_ROAD = {
  road: [at(0, 44), at(30, 46), at(60, 42), at(90, 46), at(120, 44)],
  roadWidth: 7,
  barricade: { x: 84, y: 38, w: 2, h: 5 },
  ridge: { at: at(70, 70), r: 14, height: 3 },
} as const;

/**
 * 盜賊的人數隨上場人數浮動（設計師在 2026-12-08 選定）：上場人數 × 0.6～1.0，至少 4 人。
 * 兵種依比例分配，弓手站在山脊上，其他人分成路障和兩側的埋伏【暫定】
 */
export const BANDIT_RULES = {
  ratio: { min: 0.6, max: 1 },
  minimum: 4,
  /** 每個人依序是哪一種：照這個循環填 */
  cycle: ['militia', 'skirmisher', 'archer', 'militia', 'polearm', 'skirmisher', 'archer', 'militia'] as readonly UnitKind[],
} as const;

/** 盜賊人數：roll 是 0～1 的亂數 */
export function banditCount(fielded: number, roll: number): number {
  const { ratio, minimum } = BANDIT_RULES;
  return Math.max(minimum, Math.round(fielded * (ratio.min + (ratio.max - ratio.min) * roll)));
}

/** 盜賊的分隊：路障、北邊和南邊的埋伏、山脊上的弓手 */
export function banditSquads(count: number): SquadDef[] {
  const kinds = Array.from({ length: count }, (_, i) => BANDIT_RULES.cycle[i % BANDIT_RULES.cycle.length]!);
  const archers = kinds.filter((k) => k === 'archer');
  const others = kinds.filter((k) => k !== 'archer');
  const groups: UnitKind[][] = [[], [], []];
  others.forEach((k, i) => groups[i % 3]!.push(k));
  const tally = (list: readonly UnitKind[]): Kinds => {
    const out: Partial<Record<UnitKind, number>> = {};
    for (const k of list) out[k] = (out[k] ?? 0) + 1;
    return out;
  };
  const squads: SquadDef[] = [
    { ...camp('block', at(80, 42), tally(groups[0]!), BANDIT, WEST), mission: { type: 'defend', radius: 18 } },
    camp('northAmbush', at(56, 58), tally(groups[1]!), BANDIT),
    camp('southAmbush', at(62, 28), tally(groups[2]!), BANDIT, NORTH),
    camp('ridgeArchers', at(70, 68), tally(archers), BANDIT),
  ];
  return squads.filter((s) => Object.keys(s.kinds).length > 0);
}

const BANDIT_LAYOUT: LevelLayout = {
  ...BASE,
  width: 120,
  height: 90,
  start: { center: at(12, 45), facing: EAST, width: null },
  // 打倒所有盜賊；分隊由 banditSquads 依人數決定，這裡的 defeat 名單會在開戰時換掉
  objectives: [{ type: 'defeat', squads: ['block', 'northAmbush', 'southAmbush', 'ridgeArchers'] }],
  enemies: banditSquads(8),
};

/** 依上場人數換上盜賊的分隊和目標 */
export function banditLayout(count: number): LevelLayout {
  const enemies = banditSquads(count);
  return { ...BANDIT_LAYOUT, enemies, objectives: [{ type: 'defeat', squads: enemies.map((s) => s.id) }] };
}

// ───────────── 霧中守點 ─────────────

/** 地圖中間的小丘上有一座倒塌的瞭望塔；撐到天亮 */
export const HOLD = {
  hill: { at: at(50, 50), r: 18, height: 2.5 },
  /** 殘牆：圍成一圈，四個角是缺口 */
  ruins: [
    { x: 44, y: 61, w: 12, h: 1.2 },
    { x: 44, y: 37.8, w: 12, h: 1.2 },
    { x: 37.8, y: 44, w: 1.2, h: 12 },
    { x: 61, y: 44, w: 1.2, h: 12 },
  ],
  spring: at(50, 50),
} as const;

const HOLD_WAVES = ['north1', 'east1', 'south1', 'west1', 'north2', 'east2', 'west3'];

const HOLD_SCRIPT: LevelScript = {
  objects: [{ id: 'well', kind: 'spring', pos: HOLD.spring, w: 1.6, h: 1.6, height: 0.5, seconds: 3, charges: { max: 1, regenSeconds: 70 } }],
  spawns: [
    wave('north1', at(50, 96), { grunt: 4 }, SOUTH),
    wave('east1', at(96, 52), { runner: 3, grunt: 1 }, WEST),
    wave('south1', at(48, 4), { grunt: 4, runner: 1 }, NORTH),
    wave('west1', at(4, 50), { hulk: 1, grunt: 3 }, EAST),
    wave('north2', at(30, 96), { runner: 2, grunt: 3, pouncer: 1 }, SOUTH),
    wave('east2', at(96, 30), { hulk: 1, grunt: 4 }, WEST),
    wave('west3', at(4, 70), { hulk: 1, runner: 3, grunt: 2 }, EAST),
  ],
  triggers: [
    { id: 'intro', when: { on: 'time', seconds: 0.5 }, do: [{ do: 'say', line: 'enc.hold.intro' }] },
    timed('w1', 8, 'north1'),
    timed('w2', 35, 'east1'),
    timed('w3', 65, 'south1', 'enc.hold.more'),
    timed('w4', 95, 'west1'),
    timed('w5', 125, 'north2', 'enc.hold.more'),
    timed('w6', 150, 'east2'),
    timed('w7', 175, 'west3', 'enc.hold.last'),
    { id: 'well', repeat: true, when: { on: 'interact', object: 'well' }, do: [{ do: 'heal', object: 'well', radius: 10, fraction: 0.3 }] },
    // 天亮：時間到而且最後一波已經出現
    { id: 'dawn', when: { on: 'time', seconds: 210 }, do: [{ do: 'objective', id: 'dawn' }, { do: 'say', line: 'enc.hold.dawn' }] },
  ],
};

const HOLD_LAYOUT: LevelLayout = {
  ...BASE,
  width: 100,
  height: 100,
  // 前三組站在廢墟裡，其他組站在殘牆外
  start: {
    center: at(50, 50),
    facing: NORTH,
    width: null,
    spots: [at(50, 50), at(50, 55), at(50, 45), at(50, 67), at(50, 33), at(30, 50), at(70, 50), at(30, 64)],
  },
  objectives: [{ type: 'script', id: 'dawn' }],
  enemies: [],
  script: HOLD_SCRIPT,
};

/** 守點的每一波（測試用） */
export const HOLD_WAVE_IDS = HOLD_WAVES;

// ───────────── 沼澤行軍 ─────────────

/** 大片沼澤（走得慢）中間有幾條較乾的土埂和幾個深水潭 */
export const SWAMP = {
  bogs: [
    { at: at(30, 40), r: 16 },
    { at: at(70, 35), r: 15 },
    { at: at(50, 65), r: 18 },
    { at: at(25, 85), r: 14 },
    { at: at(78, 82), r: 15 },
    { at: at(50, 100), r: 12 },
  ],
  pools: [
    { at: at(36, 52), r: 5 },
    { at: at(66, 60), r: 4.5 },
    { at: at(40, 82), r: 4 },
    { at: at(72, 100), r: 4 },
  ],
  /** 土埂：比較乾，走得快 */
  dykes: [
    [at(48, 4), at(50, 30), at(58, 48), at(52, 74), at(60, 92), at(54, 116)],
    [at(20, 20), at(18, 60), at(14, 100)],
  ],
  dykeWidth: 4,
} as const;

const SWAMP_LAYOUT: LevelLayout = {
  ...BASE,
  width: 100,
  height: 120,
  start: { center: at(50, 8), facing: NORTH, width: null },
  objectives: [{ type: 'escape', zone: { center: at(52, 114), radius: 6 }, minimum: 1, clear: 10 }],
  enemies: [
    camp('reedsA', at(40, 32), { pouncer: 1 }, HIDDEN),
    camp('reedsB', at(66, 44), { pouncer: 1 }, HIDDEN),
    camp('mud', at(46, 58), { grunt: 3 }),
    patrol('waders', [at(30, 70), at(70, 70), at(70, 40)], { runner: 3 }),
    camp('reedsC', at(60, 86), { pouncer: 1, grunt: 1 }, HIDDEN),
    camp('westBank', at(20, 90), { hulk: 1, grunt: 2 }),
    camp('farSide', at(54, 104), { grunt: 2, runner: 2 }),
  ],
};

// ───────────── 護送平民 ─────────────

/** 西邊的村子到東邊的渡口，中間是開闊的田野和幾片樹林 */
export const ESCORT = {
  road: [at(0, 40), at(40, 36), at(80, 46), at(130, 40)],
  roadWidth: 6,
  village: [
    { x: 6, y: 46, w: 6, h: 5 },
    { x: 12, y: 14, w: 5, h: 6 },
    { x: 4, y: 24, w: 6, h: 5 },
  ],
  woods: [
    { at: at(50, 60), r: 10 },
    { at: at(70, 18), r: 9 },
    { at: at(100, 62), r: 9 },
    { at: at(96, 20), r: 7 },
  ],
} as const;

/** 被護送的平民的腳本名稱和人數；至少幾人要活著到達 */
export const ESCORT_RULES = { label: 'civilian', count: 5, need: 3 } as const;

const ESCORT_WAVES = ['woodsA', 'woodsB', 'chasers', 'ford'];

const ESCORT_SCRIPT: LevelScript = {
  spawns: [
    // 平民用民兵的數值，帶著「平民」標籤，怪物會優先追他們【暫定】
    { id: ESCORT_RULES.label, team: 'player', kinds: { militia: ESCORT_RULES.count }, at: at(20, 40), facing: EAST, band: { band: 1 }, rout: 'scatter', tags: ['bait'] },
    wave('woodsA', at(52, 62), { runner: 3 }, SOUTH),
    wave('woodsB', at(70, 16), { grunt: 3, runner: 1 }, NORTH),
    wave('chasers', at(4, 70), { runner: 2, grunt: 2 }, EAST),
    wave('ford', at(110, 60), { hulk: 1, grunt: 3 }, SOUTH),
  ],
  triggers: [
    { id: 'civilians', when: { on: 'start' }, do: [{ do: 'spawn', group: ESCORT_RULES.label }, { do: 'say', line: 'enc.escort.intro' }] },
    { id: 'woodsA', when: { on: 'enter', area: { center: at(40, 40), radius: 10 } }, do: [{ do: 'spawn', group: 'woodsA' }, { do: 'say', line: 'enc.escort.ambush' }] },
    { id: 'woodsB', when: { on: 'enter', area: { center: at(66, 42), radius: 10 } }, do: [{ do: 'spawn', group: 'woodsB' }] },
    timed('chasers', 40, 'chasers', 'enc.escort.behind'),
    { id: 'ford', when: { on: 'enter', area: { center: at(92, 44), radius: 12 } }, do: [{ do: 'spawn', group: 'ford' }, { do: 'say', line: 'enc.escort.ford' }] },
  ],
};

const ESCORT_LAYOUT: LevelLayout = {
  ...BASE,
  width: 130,
  height: 80,
  start: { center: at(30, 40), facing: EAST, width: null },
  objectives: [{ type: 'escort', label: ESCORT_RULES.label, zone: { center: at(122, 40), radius: 7 }, need: ESCORT_RULES.need }],
  enemies: [camp('fieldGuard', at(84, 30), { grunt: 2 })],
  script: ESCORT_SCRIPT,
};

/** 護送的每一波（測試用） */
export const ESCORT_WAVE_IDS = ESCORT_WAVES;

// ───────────── 營地夜襲 ─────────────

/** 林間空地上的營地：幾頂帳篷（小屋）和營火；四周是樹林 */
export const NIGHT = {
  camp: { at: at(45, 45), r: 16 },
  tents: [
    { x: 24, y: 58, w: 3, h: 4 },
    { x: 62, y: 60, w: 4, h: 3 },
    { x: 63, y: 26, w: 3, h: 4 },
    { x: 25, y: 28, w: 4, h: 3 },
  ],
  fires: [at(45, 45), at(30, 34), at(60, 55)],
} as const;

const NIGHT_WAVES = ['north', 'east', 'south', 'west', 'last'];

const NIGHT_SCRIPT: LevelScript = {
  spawns: [
    wave('north', at(48, 86), { grunt: 3, runner: 1 }, SOUTH),
    wave('east', at(86, 40), { runner: 3 }, WEST),
    wave('south', at(40, 4), { grunt: 3, pouncer: 1 }, NORTH),
    wave('west', at(4, 54), { hulk: 1, grunt: 2 }, EAST),
    wave('last', at(84, 80), { hulk: 1, runner: 2, grunt: 2 }, SOUTH),
  ],
  triggers: [
    { id: 'intro', when: { on: 'time', seconds: 0.5 }, do: [{ do: 'say', line: 'enc.night.intro' }] },
    timed('n1', 2, 'north'),
    timed('n2', 10, 'east'),
    timed('n3', 30, 'south', 'enc.night.more'),
    timed('n4', 55, 'west'),
    timed('n5', 90, 'last', 'enc.night.last'),
    allDefeated('cleared', NIGHT_WAVES, 'nightCleared'),
  ],
};

const NIGHT_LAYOUT: LevelLayout = {
  ...BASE,
  width: 90,
  height: 90,
  // 夜裡被摸上來時各組散在營地各處
  start: { center: at(45, 45), facing: NORTH, width: null, spots: [at(35, 45), at(55, 45), at(45, 55), at(45, 35), at(38, 52), at(52, 38), at(52, 52), at(38, 38)] },
  objectives: [{ type: 'script', id: 'nightCleared' }],
  enemies: [],
  script: NIGHT_SCRIPT,
};

export const ENCOUNTER_LAYOUTS: Readonly<Record<EncounterId, LevelLayout>> = {
  forest: FOREST_LAYOUT,
  bridge: BRIDGE_LAYOUT,
  bandits: BANDIT_LAYOUT,
  hold: HOLD_LAYOUT,
  swamp: SWAMP_LAYOUT,
  escort: ESCORT_LAYOUT,
  night: NIGHT_LAYOUT,
};

/** 夜襲用全黑迷霧（沒去過的地方完全看不到） */
export const DARK_ENCOUNTERS: readonly EncounterId[] = ['night'];
