import { hasTag } from './tags';
import type { AwarenessView } from './ai/commander';
import { Commander } from './ai/commander';
import { Assaults } from './assault';
import type { BandView } from './bands';
import { Bands } from './bands';
import { CollisionSolver } from './collision';
import { Combat } from './combat/combat';
import { Engagement } from './combat/engagement';
import type { PounceWorld } from './combat/pounce';
import { Pounces } from './combat/pounce';
import type { ChargeView } from './combat/charges';
import type { ProjectileView } from './combat/projectiles';
import type { ShotPlan } from './combat/shooting';
import { planShot } from './combat/shooting';
import { canSee } from './combat/sight';
import type { CombatWorld } from './combat/world';
import type { Command, FormationCommand, MoveCommand } from './commands';
import { cloneCommand } from './commands';
import { TICK_RATE } from './constants';
import { BODY_RULES, MARCH, REFILL } from './data/movement';
import type { ObjectiveDef } from './data/objectives';
import type { SquadSetup } from './data/squads';
import { COMMANDER } from './data/squads';
import type { Team } from './data/units';
import { MAX_BODY_RADIUS } from './data/units';
import type { Outcome, RejectReason, SimEvent } from './events';
import type { GroupView } from './formation/group';
import { groupOwner, MoveGroup } from './formation/group';
import type { PlannedSlot } from './formation/slots';
import { formationOffsets, placeSlots, rankSort } from './formation/slots';
import type { Vec2 } from './math';
import { wrapAngle } from './math';
import type { MovePlan } from './movePlanner';
import { centroid, nearestTo, planMove } from './movePlanner';
import { NavGrid } from './nav/grid';
import type { PathStats } from './nav/pathService';
import { PathService } from './nav/pathService';
import type { ObjectiveView, ObjectiveWorld } from './objectives';
import { Objectives } from './objectives';
import { Rng } from './rng';
import { SpatialIndex } from './spatial';
import { StateHasher } from './stateHash';
import { Zones } from './zones';
import type { ZoneView } from './zones';
import { ZONE_DEFS } from './data/zones';
import type { BandRef, ScriptSetup, SpawnSetup } from './data/script';
import type { RoutTendency } from './data/bands';
import { bashDoor, doorToward } from './doorSiege';
import { Interactions } from './interact';
import type { ObjectView } from './objects';
import { WorldObjects } from './objects';
import type { QuestView } from './script';
import { matches, Script } from './script';
import type { TalkView } from './talk';
import { Talks } from './talk';
import { applySkillEffect, expireEffects, useSkill } from './skills';
import { SKILL_DEFS } from './data/skills';
import type { SkillDef } from './data/skills';
import { SURFACE_RULES } from './data/surface';
import { SurfaceMap } from './terrain/surface';
import { withBridges } from './terrain/bridges';
import type { FogView } from './vision';
import { inView, Vision } from './vision';
import { distance, Steering } from './steering';
import type { TerrainQuery } from './terrain/heightfield';
import type { Foliage, Obstacle, Scenery, Surface } from './terrain/mapData';
import type { FireMode, UnitSpawn, UnitState, UnitView } from './unit';
import { canShoot, createUnit, disengage, hashUnit, incapacitated, resetTravel, standHere, unitOwner, usesFirePolicy } from './unit';

export interface BattleSetup {
  readonly seed: number;
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  readonly spawns: readonly UnitSpawn[];
  /** 開啟攻擊和勝敗；移動測試場景會關閉 */
  readonly combat?: boolean;
  /** 由 AI 指揮的小隊，包括還沒進場的增援 */
  readonly squads?: readonly SquadSetup[];
  /** 關卡目標；沒有設定時，要打倒所有敵人 */
  readonly objectives?: readonly ObjectiveDef[];
  /** 開場的進入點；潰散後回入口的人往這裡跑（SPEC §17.4） */
  readonly entry?: Vec2;
  /** 開啟視野、面向和戰爭迷霧（SPEC §3.6）；關卡戰鬥使用，測試場不開 */
  readonly vision?: boolean;
  /** 植被：可以穿過，會遮蔽視線（SPEC §3.7） */
  readonly foliage?: readonly Foliage[];
  /** 地表：沼澤、河流和淺灘（SPEC §3.8） */
  readonly surfaces?: readonly Surface[];
  /** 佈景（SPEC §3.9）：規則不讀，只交給畫面 */
  readonly scenery?: readonly Scenery[];
  /** 關卡腳本（SPEC §22） */
  readonly script?: ScriptSetup;
}

/** 移動或變換陣型的結果預覽 */
export type MovePreview =
  | { readonly ok: true; readonly facing: number; readonly slots: readonly PlannedSlot[]; readonly excluded: readonly number[] }
  | { readonly ok: false; readonly reason: RejectReason };

/** 除錯用的尋路格資料；不能修改 */
export interface NavView {
  readonly cols: number;
  readonly rows: number;
  center(i: number): Vec2;
  stateAt(i: number): number;
}

/** 畫面、輸入和介面只能取得這個唯讀介面 */
export interface BattleView {
  readonly seed: number;
  readonly tick: number;
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  readonly foliage: readonly Foliage[];
  /** 佈景：只有外觀（SPEC §3.9） */
  readonly scenery: readonly Scenery[];
  /** 地表查詢 */
  readonly surface: SurfaceMap;
  /** 在場的單位，依編號由小到大排列 */
  readonly units: readonly UnitView[];
  /** 所有單位，包括陣亡和還沒進場的人 */
  readonly everyone: readonly UnitView[];
  /** 飛行中的箭和榴彈 */
  readonly arrows: readonly ProjectileView[];
  /** 還沒爆炸的炸藥 */
  readonly charges: readonly ChargeView[];
  readonly groups: readonly GroupView[];
  readonly nav: NavView;
  readonly pathStats: Readonly<PathStats>;
  readonly pathsPending: number;
  readonly outcome: Outcome | null;
  /** 沒有關卡目標時是空的 */
  readonly objectives: readonly ObjectiveView[];
  /** 分組，依編號排列；沒有分組時是空的（SPEC §17） */
  readonly bands: readonly BandView[];
  /** 暫時的地面效果（SPEC §20） */
  readonly zones: readonly ZoneView[];
  /** 可以互動的物件和門（SPEC §22） */
  readonly objects: readonly ObjectView[];
  /** 次要任務（SPEC §22），包括還沒揭露的 */
  readonly quests: readonly QuestView[];
  /** 進行中的對話（SPEC §22.10） */
  readonly talk: TalkView | null;
  /** 玩家這一方的戰爭迷霧；沒有開啟視野時是 null */
  readonly fog: FogView | null;
  /** 玩家這一方看不看得到這個單位；我方和沒有開啟視野時一律看得到 */
  visible(id: number): boolean;
  /** 敵方單位的警戒狀態；沒有警戒行為時是 null */
  awareness(id: number): AwarenessView | null;
  /** 只會找到在場的單位 */
  unit(id: number): UnitView | undefined;
  /** 預覽指令的站位。只查詢，不會改變狀態。 */
  preview(cmd: Command): MovePreview;
  /** 預覽射擊。只查詢，不會改變狀態或消耗亂數。 */
  previewShot(shooterId: number, targetId: number, mode?: FireMode): ShotPlan | null;
  /** 目前的狀態雜湊，不會改變狀態 */
  hash(): string;
}

/** 行軍時目標會慢慢移動；差距在這個範圍內，仍可使用原本找到的路（公尺） */
const MAX_GOAL_DRIFT = 3;
/** 治療者多久重新朝目標走一次（拍） */
const HEAL_RETHINK_TICKS = 15;

/** 一場模擬。外部只能用 enqueue 下指令，再用 step 推進一拍。 */
export class Battle implements BattleView {
  readonly seed: number;
  readonly terrain: TerrainQuery;
  readonly obstacles: readonly Obstacle[];
  readonly foliage: readonly Foliage[];
  readonly scenery: readonly Scenery[];
  readonly surface: SurfaceMap;
  readonly nav: NavView;
  outcome: Outcome | null = null;
  private currentTick = 0;
  private nextGroupId = 1;
  private events: SimEvent[] = [];
  private readonly combatOn: boolean;
  private readonly rng: Rng;
  private readonly grid: NavGrid;
  private readonly paths: PathService;
  private readonly index = new SpatialIndex();
  private readonly steering: Steering;
  private readonly world: CombatWorld;
  private readonly combat: Combat;
  private readonly engagement: Engagement;
  private readonly pounces: Pounces;
  private readonly assaults = new Assaults();
  private readonly commander: Commander;
  private readonly squads: readonly SquadSetup[];
  private readonly goals: Objectives;
  private readonly zoneSet = new Zones();
  private readonly bandSet: Bands;
  private readonly vision: Vision | null;
  private readonly all: UnitState[];
  private active: UnitState[];
  private readonly byId = new Map<number, UnitState>();
  private moveGroups: MoveGroup[] = [];
  private queue: Command[] = [];
  /** 還沒進場的增援 */
  private waiting: SquadSetup[];
  /** 地圖的障礙物加上關著的門；規則、視線和射擊都用這一份（SPEC §22） */
  private readonly blockers: Obstacle[];
  private readonly things: WorldObjects;
  private readonly script: Script;
  private readonly interactions = new Interactions();
  private readonly talks: Talks;
  /** 腳本要關、但門口有人而還沒關上的門 */
  private closing: string[] = [];

  constructor(setup: BattleSetup) {
    this.seed = setup.seed;
    // 橋面就是那裡的地面（SPEC §3.8）；之後所有規則都用這一份
    this.terrain = withBridges(setup.terrain, setup.surfaces ?? []);
    this.obstacles = setup.obstacles;
    this.foliage = setup.foliage ?? [];
    this.scenery = setup.scenery ?? [];
    this.surface = new SurfaceMap(setup.surfaces ?? [], setup.terrain.width, setup.terrain.height);
    this.combatOn = setup.combat ?? false;
    this.rng = new Rng(setup.seed);
    this.all = setup.spawns.map(createUnit).sort((a, b) => a.id - b.id);
    this.active = this.all.filter((u) => u.status === 'active');
    const script = setup.script ?? {};
    const spawns = script.spawns ?? [];
    // 腳本生成的敵人也交給指揮官，沒有填任務時直接進攻（SPEC §22）
    const scripted: SquadSetup[] = spawns
      .filter((g) => g.team === 'enemy')
      .map((g) => ({
        id: g.id,
        team: g.team,
        kinds: g.kinds ?? {},
        center: g.at,
        facing: g.facing,
        formation: g.formation ?? 'loose',
        width: null,
        mission: g.mission ?? { type: 'attack', delay: 0 },
        unitIds: g.unitIds,
      }));
    this.squads = [...(setup.squads ?? []), ...scripted];
    this.blockers = [...setup.obstacles];
    this.goals = new Objectives(setup.objectives ?? []);
    this.bandSet = new Bands(this.all, setup.entry ?? null);
    // 同一組共享情報；敵方同一支小隊共享；其他人整個隊伍共享
    const squadOf = new Map<number, string>();
    for (const s of this.squads) for (const id of s.unitIds) squadOf.set(id, s.id);
    const groupOf = (u: UnitState): string =>
      u.band !== null ? `b${u.band}` : squadOf.has(u.id) ? `s${squadOf.get(u.id)!}` : `t${u.team}`;
    this.vision = setup.vision ? new Vision(this.terrain, this.blockers, this.foliage, groupOf) : null;
    this.waiting = this.squads.filter((s) => s.arrival);
    this.commander = new Commander(this.squads);
    // 所有單位共用同一份尋路格，所以用這場戰鬥中最大的半徑
    const radius = this.all.reduce((r, u) => Math.max(r, u.def.radius), 0);
    const surface = this.surface;
    const grid = new NavGrid(this.terrain, setup.obstacles, radius, surface.hasDeep ? (x, y) => surface.isDeep(x, y) : null);
    this.grid = grid;
    this.nav = { cols: grid.cols, rows: grid.rows, center: (i) => grid.center(i), stateAt: (i) => grid.state[i]! };
    this.paths = new PathService(grid);
    this.things = new WorldObjects(script.objects ?? [], this.terrain, this.blockers, grid, () => this.paths.clearCooldown());
    this.script = new Script(script.quests ?? [], script.triggers ?? [], spawns);
    this.talks = new Talks(script.talks ?? []);
    this.steering = new Steering(grid, new CollisionSolver(grid, this.index), this.paths, this.index);
    this.world = this.combatWorld();
    this.combat = new Combat(this.world);
    this.combat.register(this.all);
    // 用原型繼承，tick 和 active 仍然是即時讀取，不會被複製成固定值
    const pounceWorld: PounceWorld = Object.assign(Object.create(this.world) as CombatWorld, { release: (u: UnitState) => this.release(u) });
    this.pounces = new Pounces(pounceWorld);
    this.engagement = new Engagement(this.world, this.combat, this.pounces, (u) => bashDoor(this.things, this.grid, this.combat, u));
    this.checkSpawns();
    this.goals.refresh(this.objectiveWorld());
    // 開場時先讓每個人看一次，第一拍就有迷霧和情報
    this.index.rebuild(this.active);
    this.vision?.update(0, this.active, this.index, true);
    // 開場時就知道誰站在水裡，第一拍的判斷才正確
    this.updateSurface();
  }

  private combatWorld(): CombatWorld {
    const battle = this;
    return {
      terrain: this.terrain,
      obstacles: this.blockers,
      grid: this.grid,
      index: this.index,
      rng: this.rng,
      get tick() {
        return battle.currentTick;
      },
      get active() {
        return battle.active;
      },
      find: (id) => this.find(id),
      emit: (e) => this.events.push(e),
      knows: (u, e) => this.vision === null || this.vision.knows(u, e, this.active),
      addZone: (kind, center, radius, ownerId, team) => {
        this.zoneSet.add(kind, center, radius, ownerId, team, this.currentTick);
      },
      doorPoint: (door, from) => {
        const o = this.things.find(door);
        return o?.door?.state === 'closed' ? { x: Math.min(Math.max(from.x, o.box.x), o.box.x + o.box.w), y: Math.min(Math.max(from.y, o.box.y), o.box.y + o.box.h) } : null;
      },
      hitDoor: (door, sourceId, amount, point) => {
        const o = this.things.find(door);
        if (o?.door?.state !== 'closed') return;
        this.events.push({ type: 'doorHit', object: door, sourceId, amount, point });
        if (this.things.damage(o, amount)) this.events.push({ type: 'doorChanged', object: door, change: 'broken', state: 'broken', locked: o.door.locked, byId: sourceId });
      },
    };
  }

  private checkSpawns(): void {
    for (const u of this.all) {
      if (this.byId.has(u.id)) throw new Error(`duplicate unit id ${u.id}`);
      this.byId.set(u.id, u);
    }
    this.active.forEach((u, i) => {
      if (!this.grid.isWalkable(u.pos.x, u.pos.y)) throw new Error(`unit ${u.id} cannot stand at its spawn`);
      const clash = this.active.slice(0, i).find((o) => distance(o.pos, u.pos) < o.def.radius + u.def.radius);
      if (clash) throw new Error(`units ${clash.id} and ${u.id} overlap`);
    });
  }

  get tick(): number {
    return this.currentTick;
  }

  get zones(): readonly ZoneView[] {
    return this.zoneSet.list;
  }

  get objects(): readonly ObjectView[] {
    return this.things.list;
  }

  /** 進行中的對話；沒有時是 null（SPEC §22.10） */
  get talk(): TalkView | null {
    return this.talks.view(this.active);
  }

  get quests(): readonly QuestView[] {
    return this.script.quests;
  }

  get units(): readonly UnitView[] {
    return this.active;
  }

  get everyone(): readonly UnitView[] {
    return this.all;
  }

  get arrows(): readonly ProjectileView[] {
    return this.combat.arrows;
  }

  get charges(): readonly ChargeView[] {
    return this.combat.placedCharges;
  }

  get groups(): readonly GroupView[] {
    return this.moveGroups;
  }

  get pathStats(): Readonly<PathStats> {
    return this.paths.stats;
  }

  get pathsPending(): number {
    return this.paths.pending;
  }

  get objectives(): readonly ObjectiveView[] {
    return this.goals.all;
  }

  get bands(): readonly BandView[] {
    return this.bandSet.list;
  }

  get fog(): FogView | null {
    return this.vision;
  }

  visible(id: number): boolean {
    const u = this.byId.get(id);
    if (!u || u.team === 'player' || this.vision === null) return true;
    return this.vision.teamSees('player', id, this.active);
  }

  awareness(id: number): AwarenessView | null {
    return this.commander.awareness(id, this.currentTick);
  }

  unit(id: number): UnitView | undefined {
    return this.find(id);
  }

  private find(id: number): UnitState | undefined {
    const u = this.byId.get(id);
    return u?.status === 'active' ? u : undefined;
  }

  enqueue(cmd: Command): void {
    this.queue.push(cloneCommand(cmd));
  }

  /** 推進一拍，回傳這一拍發生的事。順序見 SPEC §2.2；分出勝負後不再推進。 */
  step(): readonly SimEvent[] {
    this.events = [];
    if (this.outcome) {
      this.queue = [];
      return this.events;
    }
    const commands = this.queue;
    this.queue = [];
    for (const u of this.active) {
      u.velocity = { x: (u.pos.x - u.prevPos.x) * TICK_RATE, y: (u.pos.y - u.prevPos.y) * TICK_RATE };
      u.prevPos = u.pos;
      u.prevFacing = u.facing;
      u.yielded = 0;
    }
    // 對話中世界暫停：時間不走，只處理換句的指令和演員走路（SPEC §22.10）
    if (this.talks.active) {
      for (const c of commands) if (c.type === 'talk' && c.team === 'player') this.talks.advance(c.skip, this.talkWorld());
      this.talks.update(this.talkWorld());
      this.index.rebuild(this.active);
      this.vision?.update(this.currentTick, this.active, this.index);
      return this.events;
    }
    for (const c of commands) this.apply(c);

    if (this.combatOn) {
      this.bringReinforcements();
      const world = { tick: this.currentTick, active: this.active, grid: this.grid, find: (id: number) => this.find(id) };
      const senses = {
        ...world,
        // 開啟視野時，敵方小隊也要在面向的扇形內才看得到（SPEC §3.6）
        sees: (a: UnitState, b: UnitState, range: number) =>
          (this.vision === null || inView(a, b, this.terrain, range, this.foliage)) && canSee(a, b, this.terrain, this.blockers),
        emit: (e: SimEvent) => this.events.push(e),
      };
      for (const c of this.commander.update({ ...senses, doorToward: (from, to) => doorToward(this.things, this.grid, from, to) })) this.apply(c);
      this.bandSet.update({
        ...senses,
        // 潰散的人會四處張望找隊長，所以不看面向
        sees: (a: UnitState, b: UnitState) => canSee(a, b, this.terrain, this.blockers),
        moveAlone: (u, point) => this.moveAlone(u, point),
        settle: (u) => {
          this.release(u);
          disengage(u);
          standHere(u);
        },
      });
      this.assaults.update({
        ...world,
        release: (u) => this.release(u),
        resume: (cmd, units) => this.resumeAssault(cmd, units),
      });
    }
    for (const g of this.moveGroups) g.update(this.events);
    this.dropFinishedGroups();
    // 潰散的人不主動攻擊，也不還手（SPEC §17.4）
    if (this.combatOn) for (const u of this.active) if (!u.routed) this.engagement.update(u);
    this.interactions.update(this.interactWorld());
    this.things.update();
    this.updateIdle();
    this.deliverPaths();

    this.index.rebuild(this.active);
    this.vision?.update(this.currentTick, this.active, this.index);
    this.updateSurface();
    if (this.combatOn) this.updateWalls();
    for (const u of this.active) this.steering.step(u, this.currentTick);
    // 衝鋒中的撲倒者沿固定方向移動，撞到人就撲倒（SPEC §4.4）
    if (this.combatOn) this.pounces.move(this.active);

    if (this.combatOn) {
      for (const u of this.active) expireEffects(u, this.currentTick, (e) => this.events.push(e));
      this.updateHealing();
      this.bandSet.updateCommand(this.active);
      this.burnZones();
      this.combat.update();
      this.pounces.afterDamage(this.events);
      this.removeDead();
      this.goals.update(this.objectiveWorld());
      this.retryClosing();
      this.script.update(this.scriptWorld());
      this.checkOutcome();
    }
    this.currentTick++;
    return this.events;
  }

  // ───────────── 指令 ─────────────

  private ownUnits(cmd: Command): UnitState[] {
    // 去掉重複、不存在、陣亡、潰散和其他隊伍的編號，再依編號排序，結果就不受選取順序影響
    return [...new Set(cmd.unitIds)]
      .map((id) => this.find(id))
      .filter((u): u is UnitState => u !== undefined && u.team === cmd.team && !u.routed && u.pinnedBy === null)
      .sort((a, b) => a.id - b.id);
  }

  private reject(team: Team, reason: RejectReason): void {
    this.events.push({ type: 'commandRejected', team, reason });
  }

  private apply(cmd: Command): void {
    // 沒有對話時，換句的指令不做事
    if (cmd.type === 'talk') return;
    const units = this.ownUnits(cmd);
    if (units.length === 0) {
      this.reject(cmd.team, 'noUnits');
      return;
    }
    // 另外下令會打斷治療、互動和打門
    const settingOnly =
      cmd.type === 'useSkill' || cmd.type === 'assignBand' || cmd.type === 'setFirePolicy' || cmd.type === 'setFireMode' || cmd.type === 'setSkirmish' || (cmd.type === 'setStance' && cmd.stance !== 'hold');
    if (!settingOnly) {
      for (const u of units) {
        u.healing = null;
        u.task = null;
        u.bash = null;
      }
    }
    switch (cmd.type) {
      case 'interact': {
        const reason = this.combatOn ? this.interactions.order(this.interactWorld(), units, cmd.object) : 'badObject';
        if (reason) this.reject(cmd.team, reason);
        return;
      }
      case 'breakDoor': {
        const o = this.things.find(cmd.object);
        const melee = units.filter((u) => !canShoot(u));
        if (!this.combatOn || o?.door?.state !== 'closed' || melee.length === 0) {
          this.reject(cmd.team, 'badTarget');
          return;
        }
        for (const u of melee) {
          this.release(u);
          disengage(u);
          standHere(u);
          u.bash = o.def.id;
        }
        return;
      }
      case 'stop':
      case 'hold':
        this.applyStop(units, cmd.type === 'hold');
        return;
      case 'setStance':
        // 改成堅守時，和按堅守一樣停在原地；其他姿態不影響目前的移動
        if (cmd.stance === 'hold') this.applyStop(units, true);
        else for (const u of units) u.stance = cmd.stance;
        return;
      case 'setSkirmish': {
        const archers = units.filter((u) => u.def.ranged !== undefined);
        if (archers.length === 0) this.reject(cmd.team, 'noArchers');
        for (const u of archers) {
          u.skirmish = cmd.on;
          if (!cmd.on) u.kiting = false;
        }
        return;
      }
      case 'attack':
        this.applyAttack(cmd.team, units, cmd.targetId);
        return;
      case 'useSkill': {
        const skilled = units.filter((u) => u.skill !== null);
        if (skilled.length === 0) {
          this.reject(cmd.team, 'noSkill');
          return;
        }
        let used = 0;
        let badTarget = false;
        for (const u of skilled) {
          const def = SKILL_DEFS[u.skill!];
          // 踉蹌和倒地時不能用技能（SPEC §7.6）
          if (incapacitated(u, this.currentTick)) continue;
          if (def.area) {
            if (this.currentTick < u.skillReady) continue;
            this.applyArea(u, def);
            u.skillReady = this.currentTick + Math.round(def.cooldown * TICK_RATE);
            this.events.push({ type: 'skillUsed', unitId: u.id, skill: def.id });
            used++;
            continue;
          }
          if (def.target === 'ground') {
            const p = cmd.point;
            if (!p || !def.zone || distance(p, u.pos) > (def.range ?? 0)) {
              badTarget = true;
              continue;
            }
            if (this.currentTick < u.skillReady) continue;
            this.zoneSet.add(def.zone.kind, p, def.zone.radius, u.id, u.team, this.currentTick);
            u.skillReady = this.currentTick + Math.round(def.cooldown * TICK_RATE);
            this.events.push({ type: 'skillUsed', unitId: u.id, skill: def.id });
            used++;
            continue;
          }
          const target = def.target === 'self' ? null : this.skillTarget(u, def, cmd.targetId);
          if (def.target !== 'self' && target === null) {
            badTarget = true;
            continue;
          }
          if (useSkill(u, this.currentTick, (e) => this.events.push(e), target)) used++;
        }
        if (used === 0) this.reject(cmd.team, badTarget ? 'skillTarget' : 'skillCooling');
        return;
      }
      case 'assignBand':
        if (this.bandSet.assign(units, cmd.bandId, this.active) === 0) this.reject(cmd.team, 'badBand');
        return;
      case 'setFirePolicy':
      case 'setFireMode': {
        const archers = units.filter((u) => (cmd.type === 'setFireMode' ? u.def.ranged?.switchMode === true : usesFirePolicy(u)));
        if (archers.length === 0) this.reject(cmd.team, 'noArchers');
        for (const u of archers) {
          if (cmd.type === 'setFireMode') u.fireMode = cmd.mode;
          else u.firePolicy = cmd.policy;
          u.nextShotCheck = 0;
          // 停火時取消還沒射出的箭或還沒放好的炸藥；已經射出或放好的不受影響
          if (u.firePolicy === 'cease' && u.action && u.action.kind !== 'melee' && u.action.phase === 'windup') u.action = null;
        }
        return;
      }
      default:
        this.applyMove(cmd, units);
    }
  }

  private applyStop(units: readonly UnitState[], hold: boolean): void {
    for (const u of units) {
      // 已經在站位上的人不用重新站穩
      const keepPost = u.groupId === null && u.target === null && distance(u.pos, u.post) <= BODY_RULES.arriveDistance;
      this.release(u);
      disengage(u);
      if (!keepPost) standHere(u);
      // 停止不改變姿態；堅守會把姿態改成堅守（SPEC §5.4）
      if (hold) u.stance = 'hold';
      u.kiting = false;
    }
  }

  private applyAttack(team: Team, units: readonly UnitState[], targetId: number): void {
    const target = this.find(targetId);
    // 開啟視野時，只能攻擊這一方有人看得到的敵人
    const seen = target !== undefined && (this.vision === null || this.vision.teamSees(team, target.id, this.active));
    if (!this.combatOn || !target || target.team === team || !seen) {
      this.reject(team, 'badTarget');
      return;
    }
    // 停火不會自動解除（SPEC §5.1）；近戰單位照常攻擊
    const ready = units.filter((u) => !canShoot(u) || u.firePolicy === 'free');
    if (ready.length < units.length) this.reject(team, 'ceaseFire');
    for (const u of ready) {
      this.release(u);
      disengage(u);
      standHere(u);
      u.kiting = false;
      u.orderTarget = target.id;
      u.nextShotCheck = 0;
      u.nextNotice = 0;
    }
  }

  private applyMove(cmd: FormationCommand, units: readonly UnitState[]): void {
    const plan = this.plan(cmd, units);
    if (!plan.ok) {
      this.reject(cmd.team, plan.reason);
      return;
    }
    for (const u of units) disengage(u);
    this.startMove(cmd, plan);
    if (cmd.type === 'attackMove' && this.combatOn) this.assaults.begin(cmd, plan.units);
  }

  private startMove(cmd: FormationCommand, plan: Extract<MovePlan, { ok: true }>): void {
    for (const e of plan.excluded) {
      this.release(e.unit);
      standHere(e.unit);
      this.events.push({ type: 'unitHalted', unitId: e.unit.id, reason: e.reason });
    }
    for (const u of plan.units) this.release(u);
    this.startGroup(cmd, plan);
  }

  /** 指定目標的技能能不能用在這個人身上（SPEC §19.3、§19.4）；可以時回傳他的編號 */
  private skillTarget(u: UnitState, def: SkillDef, targetId: number | undefined): number | null {
    const t = targetId === undefined ? undefined : this.active.find((a) => a.id === targetId);
    if (!t || t === u || distance(t.pos, u.pos) > (def.range ?? 0)) return null;
    if (def.target === 'enemy') return t.team !== u.team ? t.id : null;
    return t.team === u.team && t.hp < t.def.maxHp ? t.id : null;
  }

  /**
   * 治療（SPEC §19.4）：還沒走到目標身邊就走過去，到了就停下來慢慢治療。
   * 目標治滿、離開戰場、藥草用完或自己潰散時停止；受傷和其他指令會打斷（在別處處理）。
   */
  private updateHealing(): void {
    for (const u of this.active) {
      if (u.healing === null || u.skill === null) continue;
      const heal = SKILL_DEFS[u.skill].heal;
      const t = this.active.find((a) => a.id === u.healing);
      if (!heal || !t || t.hp >= t.def.maxHp || (u.healPool ?? 0) <= 0 || u.routed) {
        u.healing = null;
        continue;
      }
      const gap = distance(t.pos, u.pos) - t.def.radius - u.def.radius;
      if (gap > heal.reach) {
        if ((this.currentTick + u.id) % HEAL_RETHINK_TICKS === 0 || u.groupId === null) this.moveAlone(u, t.pos);
        continue;
      }
      if (u.groupId !== null) this.applyStop([u], false);
      if (this.currentTick % Math.max(1, Math.round(TICK_RATE / heal.perSecond)) !== 0) continue;
      const amount = Math.min(1, u.healPool ?? 0, t.def.maxHp - t.hp);
      t.hp += amount;
      u.healPool = (u.healPool ?? 0) - amount;
      if (amount > 0) this.events.push({ type: 'healed', unitId: t.id, amount, by: 'bandage' });
    }
  }

  /** 範圍技能（SPEC §19.8）：範圍內符合條件的人掛上效果、受到衝擊、被挑釁，或潰散的人歸隊 */
  private applyArea(u: UnitState, def: SkillDef): void {
    const A = def.area!;
    if (A.rally) {
      for (const j of this.bandSet.rally(u, A.radius, this.active)) {
        this.applyStop([j], false);
        this.events.push({ type: 'joinedBand', unitId: j.id, bandId: u.band! });
      }
      return;
    }
    for (const t of this.active) {
      if (distance(t.pos, u.pos) > A.radius) continue;
      if ((A.team === 'ally') !== (t.team === u.team)) continue;
      if (A.only && !hasTag(t, A.only)) continue;
      if (A.impulse) this.combat.impulse(u, t, A.impulse.stagger, A.impulse.shove);
      if (def.duration > 0) applySkillEffect(t, def.id, this.currentTick, A.taunt ? u.id : null);
    }
  }

  /** 每秒一次：站在火裡的人受傷；到期的地面效果移除 */
  private burnZones(): void {
    this.zoneSet.expire(this.currentTick);
    if (this.currentTick % TICK_RATE !== 0) return;
    for (const u of this.active) {
      for (const z of this.zoneSet.affecting(u.pos, u.team)) this.combat.burn(z.ownerId, u, ZONE_DEFS[z.kind].damagePerSecond ?? 0);
    }
  }

  /** 潰散的人自己逃跑；走不到時不提示玩家 */
  private moveAlone(u: UnitState, point: Vec2): boolean {
    const cmd: MoveCommand = { type: 'move', team: u.team, unitIds: [u.id], point, facing: null, formation: 'line', width: null };
    const plan = this.plan(cmd, [u]);
    if (!plan.ok || plan.units.length === 0) return false;
    disengage(u);
    this.startMove(cmd, plan);
    return true;
  }

  private resumeAssault(cmd: MoveCommand, units: readonly UnitState[]): boolean {
    const plan = this.plan(cmd, units);
    if (!plan.ok) return false;
    this.startMove(cmd, plan);
    return true;
  }

  /** 離開目前的隊伍，並取消個人的尋路 */
  private release(u: UnitState): void {
    if (u.groupId !== null) {
      const g = this.moveGroups.find((m) => m.id === u.groupId);
      g?.remove(u.id);
      if (g?.phase === 'done') this.paths.cancel(groupOwner(g.id));
    }
    this.dropFinishedGroups();
    u.groupId = null;
    this.paths.cancel(unitOwner(u.id));
  }

  private dropFinishedGroups(): void {
    this.moveGroups = this.moveGroups.filter((g) => g.phase !== 'done');
  }

  private startGroup(cmd: FormationCommand, plan: Extract<MovePlan, { ok: true }>): void {
    const start = nearestTo(plan.units, centroid(plan.units)).pos;
    // 距離很近才直接走去站位；較遠時整隊朝前進方向推進，盾衛會一直在前方面對敵人
    const short =
      cmd.type === 'setFormation' ||
      (distance(start, plan.center) <= MARCH.directDistance && plan.units.every((u) => this.grid.lineWalkable(u.pos, plan.center)));
    // 不整隊行軍時，每個人各自走去站位（SPEC §6.3）
    const direct = short || !MARCH.keepFormation;
    // 短距離：放慢近的人，一起到達。較遠時大家用最慢的人的速度一起移動（設計師在 2026-12-09 決定）；全速時各走各的
    const rush = 'rush' in cmd && cmd.rush === true;
    const pacing = short ? 'arrive' : rush ? 'free' : 'slowest';
    const id = this.nextGroupId++;
    const group = new MoveGroup(id, plan.units, plan.slots, plan.offsets, plan.offsetKinds, plan.facing, !direct, start, this.grid, pacing);
    this.moveGroups.push(group);
    this.events.push({ type: 'moveStarted', unitIds: plan.units.map((u) => u.id) });
    if (direct) return;
    const request = { owner: groupOwner(id), start, goal: plan.center, reason: 'order' } as const;
    if (!this.paths.request(request, this.currentTick)) group.setPath(null, this.events);
  }

  private plan(cmd: FormationCommand, units: readonly UnitState[]): MovePlan {
    return planMove(this.grid, this.terrain, this.active, cmd, units);
  }

  preview(cmd: Command): MovePreview {
    if (!('formation' in cmd)) return { ok: false, reason: 'invalid' };
    const plan = this.plan(cmd, this.ownUnits(cmd));
    return plan.ok ? { ok: true, facing: plan.facing, slots: plan.slots, excluded: plan.excluded.map((e) => e.unit.id) } : plan;
  }

  previewShot(shooterId: number, targetId: number, mode?: FireMode): ShotPlan | null {
    const shooter = this.find(shooterId);
    const target = this.find(targetId);
    if (!shooter || !canShoot(shooter) || !target || target.team === shooter.team) return null;
    return planShot(this.world, shooter, target, mode ?? shooter.fireMode);
  }

  // ───────────── 增援、陣亡和勝敗 ─────────────

  private bringReinforcements(): void {
    if (this.waiting.length === 0) return;
    this.waiting = this.waiting.filter((squad) => !this.tryArrive(squad));
  }

  /** 條件符合、附近沒有敵人，而且所有人都有位置時才進場 */
  private tryArrive(squad: SquadSetup): boolean {
    const { afterSeconds, whenRemaining } = squad.arrival!;
    const remaining = this.active.filter((u) => u.team === squad.team).length;
    const due =
      (afterSeconds !== undefined && this.currentTick >= afterSeconds * TICK_RATE) ||
      (whenRemaining !== undefined && remaining <= whenRemaining);
    if (!due) return false;
    if (this.active.some((u) => u.team !== squad.team && distance(u.pos, squad.center) < COMMANDER.arrivalClearance)) return false;
    const units = rankSort(squad.unitIds.map((id) => this.byId.get(id)).filter((u): u is UnitState => u !== undefined));
    const offsets = formationOffsets(squad.formation, units.length, squad.width);
    const others = this.active.flatMap((u) => [u.pos, u.post]);
    const slots = placeSlots(this.grid, units.map((u) => u.def.kind), offsets, squad.center, squad.facing, others);
    if (slots.length < units.length) return false;
    units.forEach((u, i) => {
      u.status = 'active';
      u.pos = slots[i]!.pos;
      u.prevPos = u.pos;
      u.facing = squad.facing;
      u.prevFacing = squad.facing;
      standHere(u);
      u.anchor = u.pos;
    });
    this.active = this.all.filter((u) => u.status === 'active');
    this.events.push({ type: 'reinforced', team: squad.team, unitIds: units.map((u) => u.id) });
    return true;
  }

  // ───────────── 物件和腳本（SPEC §22） ─────────────

  private interactWorld(): Parameters<Interactions['update']>[0] {
    return {
      active: this.active,
      grid: this.grid,
      objects: this.things,
      emit: (e) => this.events.push(e),
      moveAlone: (u, point) => this.moveAlone(u, point),
      release: (u) => this.release(u),
      done: (u, o) => {
        const thing = this.things.find(o.def.id)!;
        if (thing.door) {
          const result = this.things.setOpen(thing, thing.door.state !== 'open', this.occupants());
          if (result === 'occupied') this.reject(u.team, 'doorBlocked');
          if (result === 'ok') this.events.push({ type: 'doorChanged', object: o.def.id, change: thing.door.state === 'open' ? 'opened' : 'closed', state: thing.door.state, locked: thing.door.locked, byId: u.id });
        } else this.things.use(thing);
        this.events.push({ type: 'interacted', unitId: u.id, object: o.def.id });
        this.script.noteInteract(u, o.def.id);
      },
    };
  }

  private occupants(): { pos: Vec2; radius: number }[] {
    return this.active.map((u) => ({ pos: u.pos, radius: u.def.radius }));
  }

  private scriptWorld(): Parameters<Script['update']>[0] {
    const battle = this;
    return {
      tick: this.currentTick,
      // 叫出新的人之後 active 會換成新的陣列，所以每次都重新讀取
      get active() {
        return battle.active;
      },
      objects: this.things,
      objectiveDone: (i) => this.goals.all[i]?.done === true,
      groupUnits: (id) => {
        const s = this.squads.find((q) => q.id === id);
        return s ? s.unitIds.map((u) => this.byId.get(u)!).filter((u) => u !== undefined) : null;
      },
      spawn: (g) => this.spawnGroup(g),
      joinBand: (units, band) => this.joinBand(units, band),
      setDoor: (o, set) => {
        const thing = this.things.find(o.def.id)!;
        const door = thing.door!;
        const before = { state: door.state, locked: door.locked };
        if (set === 'lock' || set === 'unlock') this.things.setLocked(thing, set === 'lock');
        else if (this.things.setOpen(thing, set === 'open', this.occupants()) === 'occupied') this.closing.push(o.def.id);
        // 開門時取消還在等的關門
        if (set === 'open') this.closing = this.closing.filter((id) => id !== o.def.id);
        const change = door.state !== before.state ? (door.state === 'open' ? 'opened' : 'closed') : door.locked !== before.locked ? (door.locked ? 'locked' : 'unlocked') : null;
        if (change) this.events.push({ type: 'doorChanged', object: o.def.id, change, state: door.state, locked: door.locked, byId: null });
      },
      remove: (o) => {
        if (this.things.remove(this.things.find(o.def.id)!)) this.events.push({ type: 'objectRemoved', object: o.def.id });
      },
      heal: (o, radius, fraction, who) => {
        const healed: number[] = [];
        for (const u of this.active) {
          if (u.hp >= u.def.maxHp || !matches(u, who) || distance(u.pos, o.def.pos) > radius) continue;
          const gain = Math.min(u.def.maxHp - u.hp, u.def.maxHp * fraction);
          u.hp += gain;
          healed.push(u.id);
          this.events.push({ type: 'healed', unitId: u.id, amount: gain, by: 'spring' });
        }
        this.events.push({ type: 'areaHealed', object: o.def.id, radius, unitIds: healed });
      },
      talk: (id) => this.talks.start(id, this.talkWorld()),
      talked: (id) => this.talks.finished(id),
      objective: (id) => this.goals.markScript(id),
      emit: (e) => this.events.push(e),
    };
  }

  private talkWorld(): Parameters<Talks['update']>[0] {
    return { active: this.active, grid: this.grid, release: (u) => this.release(u), emit: (e) => this.events.push(e) };
  }

  /** 腳本要關的門，等門口沒人時才關上 */
  private retryClosing(): void {
    if (this.closing.length === 0) return;
    this.closing = this.closing.filter((id) => {
      const o = this.things.find(id)!;
      const result = this.things.setOpen(o, false, this.occupants());
      if (result === 'ok') this.events.push({ type: 'doorChanged', object: id, change: 'closed', state: 'closed', locked: o.door!.locked, byId: null });
      return result === 'occupied';
    });
  }

  /** 叫出腳本生成的一群人：在指定位置附近排開；位置不夠時回傳 false，下一拍再試 */
  private spawnGroup(g: SpawnSetup): boolean {
    const units = rankSort(g.unitIds.map((id) => this.byId.get(id)).filter((u): u is UnitState => u?.status === 'pending'));
    if (units.length === 0) return true;
    const offsets = formationOffsets(g.formation ?? 'loose', units.length, null);
    const others = this.active.flatMap((u) => [u.pos, u.post]);
    const slots = placeSlots(this.grid, units.map((u) => u.def.kind), offsets, g.at, g.facing, others);
    if (slots.length < units.length) return false;
    units.forEach((u, i) => {
      u.status = 'active';
      u.pos = slots[i]!.pos;
      u.prevPos = u.pos;
      u.facing = g.facing;
      u.prevFacing = g.facing;
      standHere(u);
      u.anchor = u.pos;
      this.bandSet.arrive(u);
    });
    this.active = this.all.filter((u) => u.status === 'active');
    this.events.push({ type: 'spawned', group: g.id, team: g.team, unitIds: units.map((u) => u.id) });
    if (g.band) this.joinBand(units.filter((u) => !u.captain), g.band, g.rout);
    return true;
  }

  /** 把人加入某一組（SPEC §22）；回傳加入了幾個人 */
  private joinBand(units: readonly UnitState[], ref: BandRef, rout?: RoutTendency): number {
    const captain =
      'captain' in ref
        ? this.active.find((u) => u.captain && u.label === ref.captain)
        : this.active.find((u) => u.captain && u.band === ref.band);
    if (!captain || captain.band === null) return 0;
    const joined = this.bandSet.enlist(units.filter((u) => u.status === 'active' && u !== captain), captain.band, this.active, rout);
    for (const u of joined) this.events.push({ type: 'joinedBand', unitId: u.id, bandId: captain.band });
    return joined.length;
  }

  /** 所有傷害都結算後才移除陣亡者 */
  private removeDead(): void {
    const dead = this.active.filter((u) => u.hp <= 0);
    if (dead.length === 0) return;
    for (const u of dead) {
      this.pounces.onDeath(u, this.active);
      const inLine = u.groupId === null && !u.assaulting && u.orderTarget === null;
      this.release(u);
      disengage(u);
      u.action = null;
      u.status = 'dead';
      u.hp = 0;
      u.target = null;
      u.braced = false;
      resetTravel(u);
      this.events.push({ type: 'death', unitId: u.id });
      this.active = this.active.filter((a) => a !== u);
      if (inLine) this.refill(u);
    }
    // 同一拍陣亡的人都移除後，才讓失去隊長的人潰散
    for (const captain of dead) {
      const routed = this.bandSet.rout(captain, this.active);
      if (routed.length === 0) continue;
      for (const u of routed) {
        this.release(u);
        disengage(u);
        standHere(u);
        u.stance = 'default';
        u.kiting = false;
      }
      this.events.push({ type: 'routed', bandId: captain.band!, captainId: captain.id, unitIds: routed.map((u) => u.id) });
    }
  }

  /** 前排有人陣亡時，後方沒有敵人威脅的隊友往前補位；不重新排列整隊（SPEC §6.3） */
  private refill(fallen: UnitState): void {
    const cos = Math.cos(fallen.postFacing);
    const sin = Math.sin(fallen.postFacing);
    let best: UnitState | undefined;
    let bestD = Infinity;
    for (const u of this.active) {
      if (u.team !== fallen.team || u.routed || u.def.ranged || u.def.radius !== fallen.def.radius || u.flee || u.groupId !== null || u.foe !== null || u.action || u.returning) continue;
      if (Math.abs(wrapAngle(u.postFacing - fallen.postFacing)) > REFILL.sameFacing) continue;
      const dx = u.post.x - fallen.post.x;
      const dy = u.post.y - fallen.post.y;
      const behind = -(dx * cos + dy * sin);
      const side = Math.abs(dx * sin - dy * cos);
      if (behind < REFILL.minBehind || behind > REFILL.maxBehind || side > REFILL.maxSide) continue;
      if (this.active.some((e) => e.team !== u.team && distance(e.pos, u.pos) < REFILL.safeDistance)) continue;
      const d = behind * behind + side * side;
      if (d >= bestD) continue;
      best = u;
      bestD = d;
    }
    if (!best) return;
    best.post = fallen.post;
    best.returning = true;
    best.target = best.post;
    resetTravel(best);
  }

  /** 潰散的人不受指揮，不算占領或撤離 */
  private get commanded(): UnitState[] {
    return this.active.filter((u) => !u.routed);
  }

  private objectiveWorld(): ObjectiveWorld {
    return {
      active: this.commanded,
      squads: this.squads,
      isAlive: (id) => this.byId.has(id) && this.byId.get(id)!.status !== 'dead',
      emit: (e) => this.events.push(e),
    };
  }

  /**
   * 有關卡目標時，全部完成就獲勝；生還人數不夠撤離就失敗。
   * 沒有目標時要打倒所有敵人，包括還沒進場的增援。雙方同時全滅時算失敗（SPEC §7.6）。
   */
  private checkOutcome(): void {
    const alive = (team: Team): boolean =>
      this.active.some((u) => u.team === team) || this.waiting.some((s) => s.team === team);
    const won = this.goals.all.length > 0 ? this.goals.complete : !alive('enemy');
    // 所有隊長都陣亡時，不管還剩多少人都算失敗（SPEC §17.4）
    if (!alive('player') || this.goals.failed(this.commanded) || this.bandSet.leaderless('player', this.active)) this.outcome = 'defeat';
    else if (won) this.outcome = 'victory';
    if (this.outcome) this.events.push({ type: 'battleEnded', outcome: this.outcome });
  }

  /** 站穩的盾衛會擋住正前方的敵人，讓他們走得很慢 */
  /** 站在沼澤或河流裡：變慢、不能站穩（SPEC §3.8）；淺灘沒有影響 */
  private updateSurface(): void {
    for (const u of this.active) {
      const kind = this.surface.kindAt(u.pos.x, u.pos.y);
      u.mired = kind === 'swamp' || kind === 'river';
      u.slow = kind === 'swamp' || kind === 'river' ? SURFACE_RULES.speed[kind] : 1;
      // 積水的地面效果等於沼澤（SPEC §20）
      if (!u.mired && this.zoneSet.affecting(u.pos, u.team).some((z) => ZONE_DEFS[z.kind].mire)) {
        u.mired = true;
        u.slow = SURFACE_RULES.speed.swamp;
      }
      if (u.mired) {
        u.braced = false;
        u.stillTicks = 0;
        u.plantedTicks = 0;
      }
    }
  }

  /** 站穩的盾衛會擋住正前方的敵人；在這之前 updateSurface 已經算好地表的速度 */
  private updateWalls(): void {
    for (const g of this.active) {
      const wall = g.def.wall;
      if (!wall || !g.braced || !hasTag(g, 'wall')) continue;
      for (const e of this.index.near(g.pos.x, g.pos.y, wall.range + g.def.radius + MAX_BODY_RADIUS)) {
        if (e.team === g.team || e.status !== 'active') continue;
        const gap = distance(e.pos, g.pos) - e.def.radius - g.def.radius;
        const angle = Math.abs(wrapAngle(Math.atan2(e.pos.y - g.pos.y, e.pos.x - g.pos.x) - g.facing));
        if (gap <= wall.range && angle <= wall.halfArc) e.slow = Math.min(e.slow, wall.slow);
      }
    }
  }

  // ───────────── 待命與尋路 ─────────────

  /** 待命的人被請開或追擊後，稍等一下再走回站位 */
  private updateIdle(): void {
    for (const u of this.active) {
      // 正在走向門、打門的人由打門的規則控制（SPEC §22）
      if (u.groupId !== null || u.assaulting || u.foe !== null || u.orderTarget !== null || u.action || u.flee || u.pinnedBy !== null || u.bash !== null) continue;
      const d = distance(u.pos, u.post);
      if (u.returning) {
        u.target = u.post;
        if (d <= BODY_RULES.arriveDistance) {
          u.returning = false;
          u.target = null;
          resetTravel(u);
        } else if (u.stuckLevel >= BODY_RULES.stuckGiveUp) {
          this.paths.cancel(unitOwner(u.id));
          standHere(u);
          if (d > BODY_RULES.settleDistance) this.events.push({ type: 'unitHalted', unitId: u.id, reason: 'blocked' });
        }
        continue;
      }
      if (d <= BODY_RULES.arriveDistance) {
        u.returnDelay = 0;
        continue;
      }
      u.returnDelay++;
      // 只偏離一點點時，直接把目前位置當成站位，不用來回移動
      if (u.returnDelay < BODY_RULES.returnDelayTicks) continue;
      u.returnDelay = 0;
      if (d <= BODY_RULES.returnDistance) u.post = u.pos;
      else {
        u.returning = true;
        u.target = u.post;
        resetTravel(u);
      }
    }
  }

  private deliverPaths(): void {
    for (const r of this.paths.update(this.currentTick, () => this.occupiedCells())) {
      const g = this.moveGroups.find((m) => groupOwner(m.id) === r.owner);
      if (g) {
        g.setPath(r.path, this.events);
        continue;
      }
      const u = this.active.find((s) => unitOwner(s.id) === r.owner);
      // 等待期間已經停下，或找不到路時，維持原本的移動方式
      if (!u || !u.target || !r.path) continue;
      // 等待期間目標已經換到別處（例如交換站位），這條路就不能用了
      if (distance(r.goal, u.target) > MAX_GOAL_DRIFT) continue;
      u.route = r.path;
      u.routeIndex = 1;
      u.routeAvoidsUnits = u.stuckLevel >= BODY_RULES.stuckRepath;
    }
    this.dropFinishedGroups();
  }

  /** 站穩的人所在的格子；路徑會盡量繞開，但真的沒有別條路時仍可經過 */
  private occupiedCells(): Uint8Array {
    const out = new Uint8Array(this.grid.cols * this.grid.rows);
    for (const u of this.active) if (u.braced) this.grid.markDisc(out, u.pos.x, u.pos.y, u.def.radius * 2);
    return out;
  }

  hash(): string {
    const h = new StateHasher().num(this.seed).num(this.currentTick).num(this.rng.state).num(this.nextGroupId);
    h.str(this.outcome ?? '').bool(this.combatOn).num(this.all.length);
    for (const u of this.all) hashUnit(h, u);
    h.num(this.waiting.length);
    for (const s of this.waiting) h.str(s.id);
    h.num(this.moveGroups.length);
    for (const g of this.moveGroups) g.hashInto(h);
    this.paths.hashInto(h);
    this.combat.hashInto(h);
    this.assaults.hashInto(h);
    this.commander.hashInto(h);
    this.goals.hashInto(h);
    this.bandSet.hashInto(h);
    this.zoneSet.hashInto(h);
    this.things.hashInto(h);
    this.script.hashInto(h);
    this.talks.hashInto(h);
    h.num(this.closing.length);
    for (const id of this.closing) h.str(id);
    this.vision?.hashInto(h);
    h.num(this.queue.length);
    for (const c of this.queue) {
      h.str(c.type).str(c.team).num(c.unitIds.length);
      for (const id of c.unitIds) h.num(id);
      if ('point' in c && c.point) h.num(c.point.x).num(c.point.y);
      if (c.type === 'useSkill') h.num(c.targetId ?? -1);
      if ('formation' in c) h.str(c.formation).num(c.facing ?? -1e9).num(c.width ?? -1e9);
      if (c.type === 'attack') h.num(c.targetId);
      if (c.type === 'setFirePolicy') h.str(c.policy);
      if (c.type === 'setFireMode') h.str(c.mode);
      if (c.type === 'assignBand') h.num(c.bandId);
      if (c.type === 'interact' || c.type === 'breakDoor') h.str(c.object);
    }
    return h.digest();
  }
}
