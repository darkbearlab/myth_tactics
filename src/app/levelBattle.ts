import type { Deployment, Soldier, SoldierResult } from '../roster/roster';
import { hasMerit, soldierDef } from '../roster/roster';
import type { BattleView } from '../sim/battle';
import { Battle } from '../sim/battle';
import type { LevelDef } from '../sim/data/levels';
import type { SquadSetup } from '../sim/data/squads';
import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER, UNIT_DEFS } from '../sim/data/units';
import { formationOffsets, toWorld } from '../sim/formation/slots';
import type { Vec2 } from '../sim/math';
import { Rng } from '../sim/rng';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { Heightfield } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import { parseMap } from '../sim/terrain/mapData';
import type { UnitSpawn } from '../sim/unit';

export interface LevelBattle {
  readonly battle: Battle;
  /** 我方單位編號 → 名冊中的士兵 */
  readonly soldiers: ReadonlyMap<number, Soldier>;
}

/** 散開站立：範圍、彼此至少相隔多遠、離障礙物和地圖邊緣多遠（公尺），以及最陡的坡（法線的 z） */
const SCATTER = { radiusPerUnit: 1.5, baseRadius: 2.5, gap: 0.5, obstacleGap: 1.3, edge: 2, flatness: 0.85, tries: 80 } as const;

/**
 * 替一隊找散開的位置；找不到時使用一般陣型的位置。
 * placed 是其他人已經站的位置和半徑。只用種子亂數，所以結果固定。
 */
function scatter(
  rng: Rng,
  terrain: TerrainQuery,
  obstacles: readonly Obstacle[],
  center: Vec2,
  radii: readonly number[],
  fallback: readonly Vec2[],
  placed: { pos: Vec2; radius: number }[],
): Vec2[] {
  const range = SCATTER.baseRadius + SCATTER.radiusPerUnit * Math.sqrt(radii.length);
  const fits = (p: Vec2, r: number): boolean => {
    const edge = SCATTER.edge + r;
    if (p.x < edge || p.y < edge || p.x > terrain.width - edge || p.y > terrain.height - edge) return false;
    const corners = [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]] as const;
    if (corners.some(([dx, dy]) => terrain.normalAt(p.x + dx, p.y + dy).z < SCATTER.flatness)) return false;
    const clear = obstacles.every((o) => Math.hypot(Math.max(o.x - p.x, 0, p.x - o.x - o.w), Math.max(o.y - p.y, 0, p.y - o.y - o.h)) >= r + SCATTER.obstacleGap);
    return clear && placed.every((q) => Math.hypot(q.pos.x - p.x, q.pos.y - p.y) >= q.radius + r + SCATTER.gap);
  };
  return radii.map((r, i) => {
    for (let k = 0; k < SCATTER.tries; k++) {
      const a = rng.range(0, Math.PI * 2);
      const d = range * Math.sqrt(rng.next());
      const p = { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d };
      if (!fits(p, r)) continue;
      placed.push({ pos: p, radius: r });
      return p;
    }
    const p = fallback[i]!;
    placed.push({ pos: p, radius: r });
    return p;
  });
}

export function countKinds(kinds: Readonly<Partial<Record<UnitKind, number>>>): UnitKind[] {
  return RANK_ORDER.flatMap((k) => new Array<UnitKind>(kinds[k] ?? 0).fill(k));
}

/**
 * 建立一關的戰鬥。名冊只用來建立單位，戰鬥途中不會改變。
 */
export function createLevelBattle(level: LevelDef, deployment: Deployment, seed: number): LevelBattle {
  const map = parseMap(level.map);
  const spawns: UnitSpawn[] = [];
  const squads: SquadSetup[] = [];
  const soldiers = new Map<number, Soldier>();
  let nextId = 1;

  const terrain = new Heightfield(map);
  const rng = new Rng(seed ^ 0x5eed);
  const { center, facing, width } = level.start;
  // 名單依兵種由前排到後排排列，和站位的順序相同
  const deployed = RANK_ORDER.flatMap((k) => deployment.deployed.filter((s) => s.kind === k));
  formationOffsets('line', deployed.length, width).forEach((o, i) => {
    const soldier = deployed[i]!;
    soldiers.set(nextId, soldier);
    spawns.push({ id: nextId++, team: 'player', pos: toWorld(center, facing, o), facing, def: soldierDef(soldier) });
  });
  const placed = spawns.map((s) => ({ pos: s.pos, radius: s.def.radius }));
  for (const squad of level.enemies) {
    const kinds = countKinds(squad.kinds);
    const unitIds: number[] = [];
    const lined = formationOffsets(squad.formation, kinds.length, squad.width).map((o) => toWorld(squad.center, squad.facing, o));
    // 駐軍和巡邏隊散開站立，各自面向不同方向
    const loose = 'awareness' in squad.mission && !squad.arrival;
    const spots = loose ? scatter(rng, terrain, map.obstacles, squad.center, kinds.map((k) => UNIT_DEFS[k].radius), lined, placed) : lined;
    spots.forEach((pos, i) => {
      unitIds.push(nextId);
      spawns.push({
        id: nextId++,
        team: squad.team,
        // 增援進場時才會決定實際位置
        pos: squad.arrival ? squad.center : pos,
        facing: loose ? rng.range(-Math.PI, Math.PI) : squad.facing,
        def: UNIT_DEFS[kinds[i]!],
        pending: squad.arrival !== undefined,
      });
    });
    squads.push({ ...squad, unitIds });
  }

  const battle = new Battle({
    seed,
    terrain,
    obstacles: map.obstacles,
    spawns,
    squads,
    objectives: level.objectives,
    combat: true,
  });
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
