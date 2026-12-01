import type { Deployment, Soldier, SoldierResult } from '../roster/roster';
import { hasMerit, soldierDef } from '../roster/roster';
import type { BattleView } from '../sim/battle';
import { Battle } from '../sim/battle';
import type { LevelDef } from '../sim/data/levels';
import type { Mission, SquadSetup } from '../sim/data/squads';
import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER, UNIT_DEFS } from '../sim/data/units';
import { formationOffsets, toWorld } from '../sim/formation/slots';
import { Heightfield } from '../sim/terrain/heightfield';
import { parseMap } from '../sim/terrain/mapData';
import type { UnitSpawn } from '../sim/unit';

export interface LevelBattle {
  readonly battle: Battle;
  /** 我方單位編號 → 名冊中的士兵 */
  readonly soldiers: ReadonlyMap<number, Soldier>;
}

export function countKinds(kinds: Readonly<Partial<Record<UnitKind, number>>>): UnitKind[] {
  return RANK_ORDER.flatMap((k) => new Array<UnitKind>(kinds[k] ?? 0).fill(k));
}

/**
 * 建立一關的戰鬥。名冊只用來建立單位，戰鬥途中不會改變。
 * autopilot 只給自動對戰檢查使用，會讓 AI 指揮我方。
 */
export function createLevelBattle(level: LevelDef, deployment: Deployment, seed: number, autopilot?: Mission): LevelBattle {
  const map = parseMap(level.map);
  const spawns: UnitSpawn[] = [];
  const squads: SquadSetup[] = [];
  const soldiers = new Map<number, Soldier>();
  let nextId = 1;

  const { center, facing, width } = level.start;
  // 名單依兵種由前排到後排排列，和站位的順序相同
  const deployed = RANK_ORDER.flatMap((k) => deployment.deployed.filter((s) => s.kind === k));
  formationOffsets('line', deployed.length, width).forEach((o, i) => {
    const soldier = deployed[i]!;
    soldiers.set(nextId, soldier);
    spawns.push({ id: nextId++, team: 'player', pos: toWorld(center, facing, o), facing, def: soldierDef(soldier) });
  });
  if (autopilot) {
    squads.push({
      id: 'player',
      team: 'player',
      kinds: level.strength,
      center,
      facing,
      formation: 'line',
      width,
      mission: autopilot,
      unitIds: [...soldiers.keys()],
    });
  }

  for (const squad of level.enemies) {
    const kinds = countKinds(squad.kinds);
    const unitIds: number[] = [];
    formationOffsets(squad.formation, kinds.length, squad.width).forEach((o, i) => {
      unitIds.push(nextId);
      spawns.push({
        id: nextId++,
        team: squad.team,
        // 增援進場時才會決定實際位置
        pos: squad.arrival ? squad.center : toWorld(squad.center, squad.facing, o),
        facing: squad.facing,
        def: UNIT_DEFS[kinds[i]!],
        pending: squad.arrival !== undefined,
      });
    });
    squads.push({ ...squad, unitIds });
  }

  const battle = new Battle({ seed, terrain: new Heightfield(map), obstacles: map.obstacles, spawns, squads, combat: true });
  return { battle, soldiers };
}

/** 戰鬥結束後，每名士兵的結果 */
export function soldierResults(view: BattleView, soldiers: ReadonlyMap<number, Soldier>): SoldierResult[] {
  return view.everyone.flatMap((u) => {
    const s = soldiers.get(u.id);
    if (!s) return [];
    const survived = u.status === 'active';
    return [{ id: s.id, survived, merit: survived && hasMerit(u.record) }];
  });
}
