import type { BandDef } from '../roster/data/bands';
import { HEROES } from '../roster/data/heroes';
import type { HeroDef, HeroId } from '../roster/data/heroes';
import type { Deployment, Soldier, SoldierResult } from '../roster/roster';
import { hasMerit, soldierDef } from '../roster/roster';
import type { BattleView } from '../sim/battle';
import { Battle } from '../sim/battle';
import type { LevelDef } from '../sim/data/levels';
import type { RoutTendency } from '../sim/data/bands';
import type { SkillId } from '../sim/data/skills';
import type { SquadSetup } from '../sim/data/squads';
import type { UnitDef, UnitKind } from '../sim/data/units';
import type { LevelScript, SpawnDef, SpawnSetup } from '../sim/data/script';
import { RANK_ORDER, UNIT_DEFS } from '../sim/data/units';
import { formationOffsets, toWorld } from '../sim/formation/slots';
import type { Vec2 } from '../sim/math';
import { Rng } from '../sim/rng';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { Heightfield } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import { parseMap } from '../sim/terrain/mapData';
import { withBridges } from '../sim/terrain/bridges';
import type { UnitSpawn, UnitStatus, UnitView } from '../sim/unit';

export interface LevelBattle {
  readonly battle: Battle;
  /** 我方單位編號 → 名冊中的士兵 */
  readonly soldiers: ReadonlyMap<number, Soldier>;
  /** 腳本生成的我方（SPEC §22）：單位編號 → 暫時的士兵資料，只用來顯示名字和立繪；不在名冊裡 */
  readonly recruits: ReadonlyMap<number, Soldier>;
  /** 借英雄外觀的敵人（SPEC §25）：單位編號 → 英雄代號；只給畫面用 */
  readonly looks: ReadonlyMap<number, HeroId>;
  /** 劇情指定的模型（SPEC §10.4）：單位編號 → 模型代號；只給畫面用 */
  readonly skins: ReadonlyMap<number, string>;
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
  const spawns: UnitSpawn[] = [];
  const soldiers = new Map<number, Soldier>();
  const { center, facing, width } = level.start;
  // 名單依兵種由前排到後排排列，和站位的順序相同
  const deployed = RANK_ORDER.flatMap((k) => deployment.deployed.filter((s) => s.kind === k));
  formationOffsets('line', deployed.length, width).forEach((o, i) => {
    const soldier = deployed[i]!;
    const id = spawns.length + 1;
    soldiers.set(id, soldier);
    spawns.push({ id, team: 'player', pos: toWorld(center, facing, o), facing, def: soldierDef(soldier) });
  });
  return { ...withEnemies(level, spawns, seed), soldiers };
}

/** 分組之間的距離（公尺）【暫定】 */
const BAND_SPACING = 7;
/** 一排最多幾組；更多組時往後再排一排【暫定】 */
const BANDS_PER_ROW = 4;
/** 排與排之間的距離（公尺）【暫定】 */
const BAND_ROW_SPACING = 6;

/** 一名上場的人：兵種、潰散傾向，以及名冊上的士兵（沒有時當成新兵，編號和單位編號相同） */
export interface SetupMember {
  readonly kind: UnitKind;
  readonly rout: RoutTendency;
  readonly soldier?: Soldier;
  /** 試驗關的英雄隊長（還沒有名冊上的士兵） */
  readonly hero?: HeroId;
}

/** 一個上場的分組 */
export interface BandSetup {
  readonly captain: SetupMember;
  readonly skill?: SkillId;
  readonly members: readonly SetupMember[];
  /** 獨立的同行者（SPEC §19.2）：自己一組，沒有隊員，不會潰散 */
  readonly solo?: boolean;
}

/** 試驗關的固定編組：隊長是英雄，用英雄自己的技能；潰散傾向一律是投靠（隊長本人不會潰散） */
export const fromBandDefs = (bands: readonly BandDef[]): BandSetup[] =>
  bands.map((b) => ({ captain: { kind: HEROES[b.captain].kind, rout: 'join', hero: b.captain }, skill: HEROES[b.captain].skill, members: b.members }));

/**
 * 建立分組制的戰鬥（SPEC §17、§18）：每組在起點附近排成一列，隊長和隊員同組；超過一排的組數時往後排。
 * 單位編號從 1 開始，依分組和兵種排列；組號是 bands 的索引加 1。
 */
export function createSetupBattle(level: LevelDef, bands: readonly BandSetup[], seed: number): LevelBattle {
  const spawns: UnitSpawn[] = [];
  const soldiers = new Map<number, Soldier>();
  const { center, facing } = level.start;
  const left = { x: -Math.sin(facing), y: Math.cos(facing) };
  const back = { x: -Math.cos(facing), y: -Math.sin(facing) };
  const spots = level.start.spots;
  bands.forEach((band, b) => {
    // 關卡指定每組的起點時（夜襲、橋上），依組號輪流放，超過時往後排
    const perRow = spots?.length ?? BANDS_PER_ROW;
    const row = Math.floor(b / perRow);
    const inRow = Math.min(perRow, bands.length - row * perRow);
    const shift = ((b % perRow) - (inRow - 1) / 2) * BAND_SPACING;
    const depth = row * BAND_ROW_SPACING;
    const base = spots ? spots[b % spots.length]! : center;
    const side = spots ? 0 : shift;
    const middle = { x: base.x + left.x * side + back.x * depth, y: base.y + left.y * side + back.y * depth };
    const people = [{ ...band.captain, captain: true }, ...band.members.map((m) => ({ ...m, captain: false }))];
    const ordered = RANK_ORDER.flatMap((k) => people.filter((p) => p.kind === k));
    formationOffsets('line', ordered.length, null).forEach((o, i) => {
      const p = ordered[i]!;
      const id = spawns.length + 1;
      const soldier: Soldier = p.soldier ?? { id, kind: p.kind, battles: 0, merits: 0, level: 0, ...(p.hero ? { hero: p.hero } : {}) };
      // 小兵不能當隊長（設計師在 2026-12-06 決定）
      if (p.captain && !soldier.hero) throw new Error(`band ${b + 1}: captain must be a hero`);
      soldiers.set(id, soldier);
      // 英雄的數值另外定（SPEC §19.1）
      const def = soldier.hero ? HEROES[soldier.hero].def : soldierDef(soldier);
      spawns.push({
        id,
        team: 'player',
        pos: toWorld(middle, facing, o),
        facing,
        def,
        band: { id: b + 1, captain: p.captain, rout: p.rout, ...(band.solo ? { solo: true } : {}) },
        ...(p.captain && band.skill ? { skill: band.skill } : {}),
        // 英雄的腳本名稱是英雄代號（SPEC §22）
        ...(soldier.hero ? { label: soldier.hero } : {}),
      });
    });
  });
  return { ...withEnemies(level, spawns, seed), soldiers };
}

/** 分組試驗：固定編組，全部是新兵 */
export const createBandBattle = (level: LevelDef, bands: readonly BandDef[], seed: number): LevelBattle => createSetupBattle(level, fromBandDefs(bands), seed);

/**
 * 腳本生成的人（SPEC §22）：開戰時就建立，先不進場。
 * 英雄是隊長時自己帶一組（kinds 是他的隊員），是同行者時自己一組；組號接在已有的分組後面。
 */
function scriptSpawns(
  script: LevelScript,
  firstId: number,
  firstBand: number,
  enemyDef: (k: UnitKind) => UnitDef,
): { spawns: UnitSpawn[]; groups: SpawnSetup[]; recruits: Map<number, Soldier>; looks: Map<number, HeroId>; skins: Map<number, string> } {
  const spawns: UnitSpawn[] = [];
  const groups: SpawnSetup[] = [];
  const recruits = new Map<number, Soldier>();
  const looks = new Map<number, HeroId>();
  const skins = new Map<number, string>();
  let id = firstId;
  let band = firstBand;
  const recruit = (unitId: number, kind: UnitKind, hero?: HeroId): void => {
    recruits.set(unitId, { id: unitId, kind, battles: 0, merits: 0, level: 0, ...(hero ? { hero } : {}) });
  };
  const heroOf = (key: string | undefined, g: SpawnDef): HeroDef | undefined => {
    if (key === undefined) return undefined;
    const h = HEROES[key as HeroId];
    if (!h) throw new Error(`script spawn ${g.id}: bad hero ${key}`);
    return h;
  };
  for (const g of script.spawns ?? []) {
    const unitIds: number[] = [];
    const base = { pos: g.at, facing: g.facing, pending: true, ...(g.hp !== undefined ? { hpFraction: g.hp } : {}) } as const;
    const hero = heroOf(g.hero, g);
    const look = heroOf(g.look, g);
    // 敵方的強化（首領、巨獸）【暫定】
    const tough = (d: UnitDef): UnitDef => (g.toughness === undefined ? d : { ...d, maxHp: Math.round(d.maxHp * g.toughness) });
    if (hero && g.team === 'enemy') {
      // 還沒恢復理智的騎士：英雄的數值和外觀，沒有分組
      unitIds.push(id);
      spawns.push({ ...base, id, team: 'enemy', def: tough(hero.def), label: g.label ?? hero.id });
      looks.set(id++, hero.id);
    }
    const heroBand = hero && g.team === 'player' ? band++ : null;
    if (hero && g.team === 'player') {
      if (hero.role === 'companion' && countKinds(g.kinds ?? {}).length > 0) throw new Error(`script spawn ${g.id}: companions lead no one`);
      unitIds.push(id);
      spawns.push({ ...base, id, team: 'player', def: hero.def, skill: hero.skill, label: g.label ?? hero.id, band: { id: heroBand!, captain: true, rout: 'join', ...(hero.role === 'companion' ? { solo: true } : {}) } });
      recruit(id++, hero.kind, hero.id);
    }
    for (const kind of countKinds(g.kinds ?? {})) {
      unitIds.push(id);
      const plain = g.team === 'enemy' ? tough(enemyDef(kind)) : UNIT_DEFS[kind];
      const def = g.tags ? { ...plain, tags: [...(plain.tags ?? []), ...g.tags] } : plain;
      // 英雄帶的人一開始就在他那一組；其他我方等腳本加入分組
      const inBand = heroBand !== null ? { band: { id: heroBand, captain: false, rout: g.rout ?? 'join' } } : {};
      spawns.push({ ...base, id, team: g.team, def, ...inBand, label: g.label ?? g.id });
      if (g.team === 'player') recruit(id, kind);
      if (look) looks.set(id, look.id);
      if (g.skin) skins.set(id, g.skin);
      id++;
    }
    groups.push({ ...g, unitIds });
  }
  return { spawns, groups, recruits, looks, skins };
}

/** 加入敵軍並建立戰鬥；players 是已經站好的我方 */
function withEnemies(
  level: LevelDef,
  players: readonly UnitSpawn[],
  seed: number,
): { battle: Battle; recruits: ReadonlyMap<number, Soldier>; looks: ReadonlyMap<number, HeroId>; skins: ReadonlyMap<number, string> } {
  const map = parseMap(level.map);
  const spawns = [...players];
  const squads: SquadSetup[] = [];
  let nextId = spawns.length + 1;
  // 和戰鬥同一份地形：有橋時加上橋面（SPEC §3.8）
  const terrain = withBridges(new Heightfield(map), map.surfaces);
  const rng = new Rng(seed ^ 0x5eed);
  const hp = level.enemyHp ?? 1;
  const enemyDef = (k: UnitKind) => (hp === 1 ? UNIT_DEFS[k] : { ...UNIT_DEFS[k], maxHp: Math.round(UNIT_DEFS[k].maxHp * hp) });
  const placed = spawns.map((s) => ({ pos: s.pos, radius: s.def.radius }));
  for (const squad of level.enemies) {
    const kinds = countKinds(squad.kinds);
    const unitIds: number[] = [];
    const lined = formationOffsets(squad.formation, kinds.length, squad.width).map((o) => toWorld(squad.center, squad.facing, o));
    // 駐軍和巡邏隊散開站立，各自面向不同方向
    const loose = 'awareness' in squad.mission && !squad.arrival && !squad.spots;
    const fixed = squad.spots ? kinds.map((_, i) => squad.spots![i] ?? squad.center) : null;
    if (fixed) fixed.forEach((pos, i) => placed.push({ pos, radius: UNIT_DEFS[kinds[i]!].radius }));
    const spots = fixed ?? (loose ? scatter(rng, terrain, map.obstacles, squad.center, kinds.map((k) => UNIT_DEFS[k].radius), lined, placed) : lined);
    spots.forEach((pos, i) => {
      unitIds.push(nextId);
      spawns.push({
        id: nextId++,
        team: squad.team,
        // 增援進場時才會決定實際位置
        pos: squad.arrival ? squad.center : pos,
        facing: loose ? rng.range(-Math.PI, Math.PI) : squad.facing,
        def: enemyDef(kinds[i]!),
        pending: squad.arrival !== undefined,
      });
    });
    squads.push({ ...squad, unitIds });
  }
  const firstBand = players.reduce((m, p) => Math.max(m, p.band?.id ?? 0), 0) + 1;
  const scripted = level.script
    ? scriptSpawns(level.script, nextId, firstBand, enemyDef)
    : { spawns: [], groups: [], recruits: new Map<number, Soldier>(), looks: new Map<number, HeroId>(), skins: new Map<number, string>() };
  spawns.push(...scripted.spawns);

  const battle = new Battle({
    seed,
    terrain,
    obstacles: map.obstacles,
    foliage: map.foliage,
    surfaces: map.surfaces,
    scenery: map.scenery,
    spawns,
    squads,
    objectives: level.objectives,
    entry: level.start.center,
    combat: true,
    vision: true,
    ...(level.script ? { script: { ...level.script, spawns: scripted.groups } } : {}),
  });
  return { battle, recruits: scripted.recruits, looks: scripted.looks, skins: scripted.skins };
}

/** 戰鬥結束後，每名士兵的結果 */
/** 腳本加入的人（SPEC §22）：已經出場的才算，陣亡的 survived 為 false；還沒出場的不列出 */
export function recruitResults(
  view: { readonly everyone: readonly { readonly id: number; readonly status: UnitStatus }[] },
  recruits: ReadonlyMap<number, Soldier>,
): { soldier: Soldier; survived: boolean }[] {
  return view.everyone.flatMap((u) => {
    const s = recruits.get(u.id);
    if (!s || u.status === 'pending') return [];
    return [{ soldier: s, survived: u.status === 'active' }];
  });
}

export function soldierResults(view: BattleView, soldiers: ReadonlyMap<number, Soldier>): SoldierResult[] {
  return view.everyone.flatMap((u) => {
    const s = soldiers.get(u.id);
    if (!s) return [];
    const survived = u.status === 'active';
    return [{ id: s.id, survived, merit: survived && hasMerit(u.record) }];
  });
}

/**
 * 敵方的騎士（還沒恢復理智的騎士，例如獵人騎士）：腳本生成時標記成英雄的代號。
 * 只借外觀的人（例如日盛騎士的屍體）標記不同，不算。
 */
export function enemyHero(u: Pick<UnitView, 'team' | 'label'>): HeroId | undefined {
  return u.team === 'enemy' && u.label !== null && u.label in HEROES ? (u.label as HeroId) : undefined;
}
