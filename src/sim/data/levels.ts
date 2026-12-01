import type { Vec2 } from '../math';
import level1 from './maps/level-1.json';
import level2 from './maps/level-2.json';
import level3 from './maps/level-3.json';
import level4 from './maps/level-4.json';
import level5 from './maps/level-5.json';
import type { SquadDef } from './squads';
import type { UnitKind } from './units';

/**
 * 五個接續關卡。兵力、位置和時間都是【暫定】的第一版，沒有依勝率調整過。
 * 地形由 tools/makeLevels.ts 產生；顯示名稱和說明放在 src/ui/text.ts。
 */
export type LevelId = 'slope' | 'gap' | 'plateau' | 'mound' | 'pass';

export interface LevelDef {
  readonly id: LevelId;
  /** 地圖資料，使用前要經過 parseMap 檢查 */
  readonly map: unknown;
  /** 我方編制 */
  readonly strength: Readonly<Partial<Record<UnitKind, number>>>;
  readonly start: { readonly center: Vec2; readonly facing: number; readonly width: number | null };
  readonly enemies: readonly SquadDef[];
}

const EAST = 0;
const WEST = Math.PI;
const NORTH = Math.PI / 2;
const SOUTH = -Math.PI / 2;

const enemy = (s: Omit<SquadDef, 'team' | 'formation' | 'width'> & Partial<Pick<SquadDef, 'formation' | 'width'>>): SquadDef => ({
  team: 'enemy',
  formation: 'line',
  width: null,
  ...s,
});

export const LEVELS: readonly LevelDef[] = [
  {
    // 緩坡：敵人守在南北走向的長坡上，輕裝手會從側面過來
    id: 'slope',
    map: level1,
    strength: { guard: 6, polearm: 4, skirmisher: 2, archer: 4 },
    start: { center: { x: 14, y: 32 }, facing: EAST, width: null },
    enemies: [
      enemy({ id: 'ridge', kinds: { guard: 4, polearm: 3 }, center: { x: 58, y: 34 }, facing: WEST, mission: { type: 'defend', radius: 16 } }),
      enemy({ id: 'bows', kinds: { archer: 3 }, center: { x: 66, y: 34 }, facing: WEST, mission: { type: 'support', squad: 'ridge' } }),
      enemy({ id: 'side', kinds: { skirmisher: 4 }, center: { x: 82, y: 14 }, facing: WEST, mission: { type: 'attack', delay: 40 } }),
    ],
  },
  {
    // 岩壁窄口：正面只有 4 m 寬，北邊另有較寬的路
    id: 'gap',
    map: level2,
    strength: { guard: 7, polearm: 5, skirmisher: 2, grenadier: 2, archer: 4 },
    start: { center: { x: 14, y: 26 }, facing: EAST, width: null },
    enemies: [
      enemy({ id: 'gate', kinds: { guard: 5, polearm: 4 }, center: { x: 57, y: 24 }, facing: WEST, mission: { type: 'defend', radius: 14 } }),
      enemy({ id: 'bows', kinds: { grenadier: 1, archer: 3 }, center: { x: 65, y: 37 }, facing: WEST, mission: { type: 'defend', radius: 10 } }),
      enemy({ id: 'push', kinds: { polearm: 4 }, center: { x: 78, y: 24 }, facing: WEST, mission: { type: 'attack', delay: 60 } }),
      enemy({
        id: 'side',
        kinds: { skirmisher: 5 },
        center: { x: 76, y: 52 },
        facing: WEST,
        formation: 'loose',
        mission: { type: 'flank', delay: 30, route: [{ x: 54, y: 49 }, { x: 36, y: 49 }] },
      }),
    ],
  },
  {
    // 陡坡台地：西側太陡，只能從南北兩邊的緩坡上去
    id: 'plateau',
    map: level3,
    strength: { guard: 7, polearm: 5, skirmisher: 3, sapper: 1, grenadier: 2, archer: 4 },
    start: { center: { x: 12, y: 32 }, facing: EAST, width: null },
    enemies: [
      enemy({ id: 'top', kinds: { guard: 5, polearm: 4, sapper: 1 }, center: { x: 60, y: 34 }, facing: WEST, mission: { type: 'defend', radius: 15 } }),
      enemy({ id: 'bows', kinds: { grenadier: 1, archer: 5 }, center: { x: 57, y: 29 }, facing: WEST, mission: { type: 'defend', radius: 8 } }),
      enemy({ id: 'south', kinds: { guard: 4, polearm: 3 }, center: { x: 62, y: 11 }, facing: WEST, mission: { type: 'defend', radius: 14 } }),
      enemy({
        id: 'side',
        kinds: { skirmisher: 5 },
        center: { x: 82, y: 54 },
        facing: WEST,
        formation: 'loose',
        mission: { type: 'flank', delay: 50, route: [{ x: 50, y: 57 }, { x: 24, y: 52 }] },
      }),
    ],
  },
  {
    // 圓丘防守：我方從中央的圓丘開始，敵人分批從各方向進攻
    id: 'mound',
    map: level4,
    strength: { giant: 1, guard: 7, polearm: 6, skirmisher: 3, sapper: 1, grenadier: 2, archer: 4 },
    start: { center: { x: 48, y: 32 }, facing: WEST, width: 11 },
    enemies: [
      enemy({ id: 'west', kinds: { giant: 1, guard: 4, polearm: 3 }, center: { x: 8, y: 34 }, facing: EAST, mission: { type: 'attack', delay: 15 } }),
      enemy({ id: 'bows', kinds: { grenadier: 1, archer: 4 }, center: { x: 5, y: 26 }, facing: EAST, mission: { type: 'support', squad: 'west' } }),
      enemy({
        id: 'north',
        kinds: { skirmisher: 5 },
        center: { x: 70, y: 58 },
        facing: SOUTH,
        formation: 'loose',
        mission: { type: 'flank', delay: 30, route: [{ x: 72, y: 42 }] },
      }),
      enemy({ id: 'east', kinds: { guard: 4, polearm: 3, sapper: 1 }, center: { x: 88, y: 30 }, facing: WEST, mission: { type: 'attack', delay: 45 } }),
      enemy({
        id: 'south',
        kinds: { guard: 4, polearm: 3 },
        center: { x: 40, y: 4 },
        facing: NORTH,
        mission: { type: 'attack', delay: 0 },
        arrival: { afterSeconds: 150 },
      }),
      enemy({
        id: 'lateBows',
        kinds: { archer: 3 },
        center: { x: 92, y: 44 },
        facing: WEST,
        mission: { type: 'attack', delay: 0 },
        arrival: { afterSeconds: 240 },
      }),
    ],
  },
  {
    // 山口：SPEC §8.2 的 24 對 40，有窄路、山丘和北側繞路
    id: 'pass',
    map: level5,
    strength: { giant: 1, guard: 7, polearm: 6, skirmisher: 3, sapper: 1, grenadier: 2, archer: 4 },
    start: { center: { x: 12, y: 32 }, facing: EAST, width: null },
    enemies: [
      enemy({ id: 'hill', kinds: { giant: 1, guard: 4, polearm: 4 }, center: { x: 53, y: 36 }, facing: WEST, mission: { type: 'defend', radius: 15 } }),
      enemy({ id: 'bows', kinds: { grenadier: 2, archer: 4 }, center: { x: 57, y: 39 }, facing: WEST, mission: { type: 'defend', radius: 8 } }),
      enemy({ id: 'gate', kinds: { guard: 3, polearm: 3, sapper: 1 }, center: { x: 48, y: 12 }, facing: WEST, mission: { type: 'defend', radius: 13 } }),
      enemy({
        id: 'side',
        kinds: { skirmisher: 8 },
        center: { x: 74, y: 56 },
        facing: WEST,
        formation: 'loose',
        mission: { type: 'flank', delay: 40, route: [{ x: 48, y: 59 }, { x: 28, y: 56 }] },
      }),
      enemy({
        id: 'reserve',
        kinds: { guard: 3, polearm: 3, archer: 4 },
        center: { x: 91, y: 32 },
        facing: WEST,
        mission: { type: 'attack', delay: 0 },
        arrival: { afterSeconds: 300, whenRemaining: 14 },
      }),
    ],
  },
];
