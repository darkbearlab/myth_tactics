import type { BattleView } from '../sim/battle';
import { Battle } from '../sim/battle';
import type { Command } from '../sim/commands';
import type { FormationId } from '../sim/data/formations';
import rawMap from '../sim/data/maps/p2-test.json';
import type { Team, UnitKind } from '../sim/data/units';
import { UNIT_DEFS } from '../sim/data/units';
import { formationOffsets, toWorld } from '../sim/formation/slots';
import type { Vec2 } from '../sim/math';
import { Rng } from '../sim/rng';
import { Heightfield } from '../sim/terrain/heightfield';
import { parseMap } from '../sim/terrain/mapData';
import type { UnitSpawn } from '../sim/unit';

/** P2 測試場景，不是遊戲內容。practice：24 人操作測試；stress：50 對 50 移動測試。 */
export type ScenarioId = 'practice' | 'stress';

/** 初始位置的隨機偏移（公尺）：不同種子會有不同的起始狀態 */
const JITTER = 0.15;

function kinds(counts: Readonly<Record<UnitKind, number>>): UnitKind[] {
  return (['guard', 'polearm', 'skirmisher', 'archer'] as const).flatMap((k) => new Array<UnitKind>(counts[k]).fill(k));
}

class Spawner {
  readonly spawns: UnitSpawn[] = [];
  private nextId = 1;

  constructor(private readonly rng: Rng) {}

  /** 依陣型放置一隊，回傳這一隊的編號 */
  add(team: Team, list: readonly UnitKind[], center: Vec2, facing: number, formation: FormationId, width: number | null): number[] {
    const ids: number[] = [];
    formationOffsets(formation, list.length, width).forEach((o, i) => {
      const p = toWorld(center, facing, o);
      const pos = { x: p.x + this.rng.range(-JITTER, JITTER), y: p.y + this.rng.range(-JITTER, JITTER) };
      ids.push(this.nextId);
      this.spawns.push({ id: this.nextId++, team, pos, facing, def: UNIT_DEFS[list[i]!] });
    });
    return ids;
  }
}

export function loadP2Map(): { terrain: Heightfield; map: ReturnType<typeof parseMap> } {
  const map = parseMap(rawMap);
  return { terrain: new Heightfield(map), map };
}

/** 自動下令的場景會在每一拍前呼叫 commands；只讀取狀態，只產生 Command */
export interface Driver {
  commands(view: BattleView): Command[];
}

export interface Scenario {
  readonly id: ScenarioId;
  readonly battle: Battle;
  readonly driver: Driver | null;
}

export function createScenario(id: ScenarioId, seed: number): Scenario {
  const { terrain, map } = loadP2Map();
  const spawner = new Spawner(new Rng(seed));
  const build = (): Battle => new Battle({ seed, terrain, obstacles: map.obstacles, spawns: spawner.spawns });
  if (id === 'practice') {
    // 正式原型的我方人數（SPEC §8.2）
    spawner.add('player', kinds({ guard: 8, polearm: 6, skirmisher: 4, archer: 6 }), { x: 33, y: 24 }, 0, 'line', null);
    // 測試替身：不會動也不會攻擊，只用來測試敵人擋路
    spawner.add('enemy', kinds({ guard: 12, polearm: 0, skirmisher: 0, archer: 0 }), { x: 66, y: 10 }, Math.PI, 'line', 12.1);
    return { id, battle: build(), driver: null };
  }
  const squads: Squad[] = SQUADS.map((s) => ({
    ...s,
    ids: spawner.add(s.team, kinds({ guard: 8, polearm: 7, skirmisher: 5, archer: 5 }), s.loop[s.from]!, 0, s.formation, s.width),
  }));
  return { id, battle: build(), driver: new StressDriver(squads) };
}

// ───────────── 50 對 50 移動測試 ─────────────

/** 雙方各自繞圈：從 3 m 窄口過牆，再從 7 m 開口回來。北側路線會經過山丘。 */
const SOUTH: readonly Vec2[] = [{ x: 36, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 23.5 }, { x: 36, y: 23.5 }];
const NORTH: readonly Vec2[] = [{ x: 36, y: 54 }, { x: 60, y: 54 }, { x: 60, y: 40.5 }, { x: 36, y: 40.5 }];

interface SquadPlan {
  readonly team: Team;
  readonly loop: readonly Vec2[];
  /** 從路線的第幾點開始 */
  readonly from: number;
  readonly formation: FormationId;
  readonly width: number | null;
}

interface Squad extends SquadPlan {
  readonly ids: readonly number[];
}

const SQUADS: readonly SquadPlan[] = [
  { team: 'player', loop: SOUTH, from: 0, formation: 'line', width: 7.7 },
  { team: 'player', loop: SOUTH, from: 2, formation: 'column', width: null },
  { team: 'enemy', loop: NORTH, from: 0, formation: 'line', width: 7.7 },
  { team: 'enemy', loop: NORTH, from: 2, formation: 'column', width: null },
];

/** 開始就位後，過這麼久就前往下一點，讓部隊持續移動（拍） */
const FORMING_TICKS = 60;

class StressDriver implements Driver {
  private readonly next: number[];
  private readonly formingSince: (number | null)[];

  constructor(private readonly squads: readonly Squad[]) {
    this.next = squads.map((s) => s.from);
    this.formingSince = squads.map(() => null);
  }

  commands(view: BattleView): Command[] {
    const out: Command[] = [];
    this.squads.forEach((squad, i) => {
      const group = view.groups.find((g) => squad.ids.some((id) => view.unit(id)?.groupId === g.id));
      if (group && group.phase !== 'forming') {
        this.formingSince[i] = null;
        return;
      }
      if (group) {
        const since = this.formingSince[i] ?? view.tick;
        this.formingSince[i] = since;
        if (view.tick - since < FORMING_TICKS) return;
      }
      this.formingSince[i] = null;
      this.next[i] = (this.next[i]! + 1) % squad.loop.length;
      out.push({
        type: 'move',
        team: squad.team,
        unitIds: squad.ids,
        point: squad.loop[this.next[i]!]!,
        facing: null,
        formation: squad.formation,
        width: squad.width,
      });
    });
    return out;
  }
}
