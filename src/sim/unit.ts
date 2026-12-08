import type { RoutTendency } from './data/bands';
import type { PounceState } from './combat/pounce';
import type { Team, UnitDef } from './data/units';
import type { Vec2 } from './math';
import type { StateHasher } from './stateHash';
import type { SkillId } from './data/skills';
import { SKILL_DEFS } from './data/skills';
import { hashSkills } from './skills';
import type { Effect } from './skills';
import type { TagId } from './data/tags';
import { baseTags } from './tags';
import type { InteractTask } from './interact';

/** pending：還沒進場的增援；active：在場；dead：陣亡 */
export type UnitStatus = 'pending' | 'active' | 'dead';
export type FirePolicy = 'free' | 'cease';
export type FireMode = 'auto' | 'direct' | 'lob';
/**
 * 姿態（設計師在 2026-12-07 決定）：主動是看到敵人就追、打完停在原地；預設是離開站位一小段再回來；
 * 堅守是不離開站位。移動和停止都不會改變姿態。
 */
export type Stance = 'aggressive' | 'default' | 'hold';

export interface CombatAction {
  readonly kind: 'melee' | 'shoot' | 'plant';
  /** 迎擊衝過來的敵人 */
  readonly counter?: boolean;
  readonly targetId: number;
  /** 打的是門（SPEC §22）：targetId 沒有意義 */
  readonly door?: string;
  readonly phase: 'windup' | 'recovery';
  readonly ticksLeft: number;
  readonly ticksTotal: number;
}

/** 戰鬥紀錄；結算和老兵成長使用 */
export interface UnitRecord {
  readonly damageDealt: number;
  readonly damageTaken: number;
  /** 對隊友造成的傷害；不算有效參戰 */
  readonly friendlyDamage: number;
  /** 用盾擋下敵人的攻擊幾次 */
  readonly blocks: number;
  /** 被敵人的近戰攻擊打中幾次 */
  readonly meleeHitsTaken: number;
}

/** 外部可讀的單位狀態。高度一律用地形查詢取得，不另外儲存。 */
export interface UnitView {
  readonly id: number;
  readonly team: Team;
  readonly def: UnitDef;
  readonly status: UnitStatus;
  readonly hp: number;
  readonly pos: Vec2;
  readonly prevPos: Vec2;
  readonly facing: number;
  readonly prevFacing: number;
  /** 這一拍要走去的位置；null 代表不移動 */
  readonly target: Vec2 | null;
  /** 應該站的位置和面向 */
  readonly post: Vec2;
  readonly postFacing: number;
  /** 姿態：主動、預設或堅守 */
  readonly stance: Stance;
  /** 游擊：會射擊的人被近戰敵人靠近時往後退（SPEC §5.4） */
  readonly skirmish: boolean;
  /** 正在游擊後退 */
  readonly kiting: boolean;
  /** 站穩：不會被隊友推開 */
  readonly braced: boolean;
  /** 為了繞路另外找的路徑 */
  readonly route: readonly Vec2[] | null;
  readonly groupId: number | null;
  /** 正在交戰的敵人 */
  readonly foe: number | null;
  readonly action: CombatAction | null;
  readonly firePolicy: FirePolicy;
  readonly fireMode: FireMode;
  /** 剩下的榴彈或炸藥；null 代表不限，或不使用彈藥 */
  readonly ammo: number | null;
  /** 累積的失衡值；達到兵種的 poise 時踉蹌（SPEC §7.6） */
  readonly balance: number;
  /** 踉蹌到第幾拍；這之前不能移動和攻擊 */
  readonly stumbleUntil: number;
  /** 倒地：躺到第幾拍、爬起來到第幾拍；這之前不能行動，受到的傷害增加 */
  readonly downUntil: number;
  readonly riseUntil: number;
  /** 爬起來後到第幾拍之前不會再被擊倒 */
  readonly noKnockUntil: number;
  /** 所屬的分組；沒有分組或已經潰散時是 null（SPEC §17） */
  readonly band: number | null;
  /** 分組的隊長；隊長陣亡時，同組的人會潰散 */
  readonly captain: boolean;
  /** 獨立的同行者（SPEC §19.2）：自己一組、不收隊員、不會潰散，也不算隊長 */
  readonly solo: boolean;
  /** 隊長陣亡後潰散：不聽指令、不主動攻擊，依 rout 逃跑 */
  readonly routed: boolean;
  /** 潰散時往哪裡逃；不屬於分組的人是 null */
  readonly rout: RoutTendency | null;
  /** 在自己隊長的指揮範圍內（SPEC §17.4）；每拍重新計算 */
  readonly inCommand: boolean;
  /** 站在沼澤或河流裡（SPEC §3.8）；每拍重新計算 */
  readonly mired: boolean;
  /** 撲倒者的狀態（SPEC §4.4）；其他人是 null */
  readonly pounce: PounceState | null;
  /** 被哪一名撲倒者壓住；沒被壓住是 null */
  readonly pinnedBy: number | null;
  /** 隊長裝的主動技能、在哪一拍之後可以再用，以及身上的效果（SPEC §17.5） */
  readonly skill: SkillId | null;
  readonly skillReady: number;
  readonly effects: readonly Effect[];
  /** 正在治療的我方（SPEC §19.4）；沒有是 null */
  readonly healing: number | null;
  /** 這場還剩多少治療量；不會治療的人是 null */
  readonly healPool: number | null;
  /** 目前的標籤（SPEC §7.8）：兵種的，加上效果掛上的，去掉被壓制的；依代號排序 */
  readonly tags: readonly TagId[];
  readonly record: UnitRecord;
  /** 腳本名稱（SPEC §22）：英雄的代號，或腳本生成時取的名字；沒有是 null */
  readonly label: string | null;
  /** 正在做的互動（SPEC §22）；沒有是 null */
  readonly task: Readonly<InteractTask> | null;
  /** 正在打的門（敵人，SPEC §22）；沒有是 null */
  readonly bash: string | null;
}

/** 正在躲開的爆炸範圍；until 是爆炸的拍數 */
export interface FleeState {
  readonly from: Vec2;
  readonly radius: number;
  readonly until: number;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** sim 內部使用的可變狀態 */
export interface UnitState extends UnitView {
  status: UnitStatus;
  hp: number;
  pos: Vec2;
  prevPos: Vec2;
  facing: number;
  prevFacing: number;
  target: Vec2 | null;
  post: Vec2;
  postFacing: number;
  stance: Stance;
  skirmish: boolean;
  kiting: boolean;
  braced: boolean;
  route: Vec2[] | null;
  groupId: number | null;
  foe: number | null;
  action: Mutable<CombatAction> | null;
  firePolicy: FirePolicy;
  fireMode: FireMode;
  ammo: number | null;
  balance: number;
  stumbleUntil: number;
  downUntil: number;
  riseUntil: number;
  noKnockUntil: number;
  band: number | null;
  routed: boolean;
  rout: RoutTendency | null;
  inCommand: boolean;
  mired: boolean;
  pounce: PounceState | null;
  pinnedBy: number | null;
  skillReady: number;
  effects: Effect[];
  healing: number | null;
  healPool: number | null;
  tags: readonly TagId[];
  record: Mutable<UnitRecord>;
  task: InteractTask | null;
  bash: string | null;

  routeIndex: number;
  /** 路徑是為了繞過擋路的人；走完之前不改走直線 */
  routeAvoidsUnits: boolean;
  /** 維持站位和面向多久了（拍） */
  stillTicks: number;
  /** 站在原地沒有移動多久了（拍）；轉身瞄準不算移動，上限是站穩所需的拍數（屏息用，SPEC §19.8） */
  plantedTicks: number;
  /** 正在走回站位 */
  returning: boolean;
  /** 被推開後，還要等多久才走回去（拍） */
  returnDelay: number;
  /** 到目標的直線走不通多久了（拍） */
  lineBlockedTicks: number;
  /** 上次檢查有沒有前進時的位置、經過的拍數，以及連續幾次沒有前進 */
  checkPos: Vec2;
  checkTicks: number;
  stuckLevel: number;
  /** 上次往哪一側閃避（1 或 -1），避免左右來回 */
  avoidSide: number;
  /** 這一拍被隊友請開多遠；每拍重新計算 */
  yielded: number;
  /** 和隊友一起移動時的速度上限（公尺／秒）；null 代表不限 */
  pace: number | null;
  /** 上一拍的移動速度（公尺／秒）；每拍開始時更新 */
  velocity: Vec2;
  /** 這一拍被站穩的盾衛擋住時的速度倍率；每拍重新計算 */
  slow: number;

  /** 玩家或 AI 指定攻擊的敵人 */
  orderTarget: number | null;
  /** 所屬的攻擊移動指令，以及是否正在接戰 */
  assaultId: number | null;
  assaulting: boolean;
  /** 接戰時的起點，用來限制追擊距離 */
  anchor: Vec2;
  /** 站著不動時要面向的方向；null 代表使用站位的面向 */
  aimFacing: number | null;
  /** 在這一拍之前不重新計算射擊 */
  nextShotCheck: number;
  /** 在這一拍之前不重複顯示射擊提示 */
  nextNotice: number;
  /** null 代表沒有在躲爆炸 */
  flee: FleeState | null;
}

export interface UnitSpawn {
  readonly id: number;
  readonly team: Team;
  readonly pos: Vec2;
  readonly facing: number;
  readonly def: UnitDef;
  /** 開戰時還沒進場的增援 */
  readonly pending?: boolean;
  /** 所屬的分組（SPEC §17） */
  readonly band?: { readonly id: number; readonly captain: boolean; readonly rout: RoutTendency; readonly solo?: boolean };
  /** 隊長的主動技能 */
  readonly skill?: SkillId;
  /** 腳本名稱（SPEC §22） */
  readonly label?: string;
  /** 進場時的生命比例（0～1）；沒有填時是滿血。例如重傷倒在路邊的騎士（SPEC §25） */
  readonly hpFraction?: number;
}

export function createUnit(s: UnitSpawn): UnitState {
  const pos = { x: s.pos.x, y: s.pos.y };
  return {
    id: s.id,
    team: s.team,
    def: s.def,
    status: s.pending ? 'pending' : 'active',
    hp: s.hpFraction === undefined ? s.def.maxHp : Math.max(1, Math.round(s.def.maxHp * s.hpFraction)),
    pos,
    prevPos: pos,
    facing: s.facing,
    prevFacing: s.facing,
    target: null,
    post: pos,
    postFacing: s.facing,
    stance: 'default',
    skirmish: false,
    kiting: false,
    braced: false,
    route: null,
    groupId: null,
    foe: null,
    action: null,
    firePolicy: 'free',
    fireMode: 'auto',
    ammo: s.def.charge?.count ?? s.def.ranged?.ammo ?? null,
    balance: 0,
    stumbleUntil: 0,
    downUntil: 0,
    riseUntil: 0,
    noKnockUntil: 0,
    band: s.band?.id ?? null,
    captain: s.band?.captain ?? false,
    solo: s.band?.solo ?? false,
    routed: false,
    rout: s.band ? (s.def.rout ?? s.band.rout) : null,
    inCommand: false,
    mired: false,
    pounce: null,
    pinnedBy: null,
    skill: s.skill ?? null,
    skillReady: 0,
    effects: [],
    healing: null,
    healPool: s.skill ? (SKILL_DEFS[s.skill].heal?.pool ?? null) : null,
    tags: baseTags(s.def),
    record: { damageDealt: 0, damageTaken: 0, friendlyDamage: 0, blocks: 0, meleeHitsTaken: 0 },
    label: s.label ?? null,
    task: null,
    bash: null,
    routeIndex: 0,
    routeAvoidsUnits: false,
    stillTicks: 0,
    plantedTicks: 0,
    returning: false,
    returnDelay: 0,
    lineBlockedTicks: 0,
    checkPos: pos,
    checkTicks: 0,
    stuckLevel: 0,
    avoidSide: s.id % 2 === 0 ? 1 : -1,
    yielded: 0,
    pace: null,
    velocity: { x: 0, y: 0 },
    slow: 1,
    orderTarget: null,
    assaultId: null,
    assaulting: false,
    anchor: pos,
    aimFacing: null,
    nextShotCheck: 0,
    nextNotice: 0,
    flee: null,
  };
}

/** 有遠程武器，而且還有彈藥；擲彈兵用完榴彈後改用近戰 */
export const canShoot = (u: UnitView): boolean => u.def.ranged !== undefined && u.ammo !== 0;

/** 會受停火影響的單位 */
export const usesFirePolicy = (u: UnitView): boolean => u.def.ranged !== undefined || u.def.charge !== undefined;

/** 尋路佇列中代表這個單位的名稱 */
export const unitOwner = (id: number): string => `u${id}`;

/** 取消個人的繞路，並重新計算是否卡住 */
export function resetTravel(u: UnitState): void {
  u.route = null;
  u.routeIndex = 0;
  u.routeAvoidsUnits = false;
  u.lineBlockedTicks = 0;
  u.checkPos = u.pos;
  u.checkTicks = 0;
  u.stuckLevel = 0;
}

/** 以目前位置為站位，停止移動 */
export function standHere(u: UnitState): void {
  u.target = null;
  u.post = u.pos;
  u.postFacing = u.facing;
  u.returning = false;
  u.returnDelay = 0;
  resetTravel(u);
}

/** 停止交戰；恢復動作會繼續，但準備中的攻擊會取消（SPEC §4.3） */
export function disengage(u: UnitState): void {
  if (u.action?.phase === 'windup') u.action = null;
  u.foe = null;
  u.orderTarget = null;
  u.assaultId = null;
  u.assaulting = false;
  u.aimFacing = null;
  u.flee = null;
}

export function hashUnit(h: StateHasher, u: UnitState): void {
  const point = (p: Vec2 | null): void => {
    h.bool(p !== null);
    if (p) h.num(p.x).num(p.y);
  };
  h.num(u.id).str(u.team).str(u.def.kind).str(u.status).num(u.hp);
  h.num(u.def.melee.recovery).num(u.def.ranged?.spread ?? -1);
  h.num(u.facing).num(u.prevFacing).num(u.postFacing).num(u.aimFacing ?? -1e9);
  for (const p of [u.pos, u.prevPos, u.target, u.post, u.checkPos, u.anchor]) point(p);
  h.str(u.stance).bool(u.skirmish).bool(u.kiting).bool(u.braced).bool(u.returning).bool(u.routeAvoidsUnits).bool(u.assaulting);
  for (const id of [u.groupId, u.foe, u.orderTarget, u.assaultId]) h.num(id ?? -1);
  h.str(u.firePolicy).str(u.fireMode).num(u.nextShotCheck).num(u.nextNotice);
  h.num(u.ammo ?? -1).num(u.balance).bool(u.flee !== null);
  h.num(u.stumbleUntil).num(u.downUntil).num(u.riseUntil).num(u.noKnockUntil);
  h.num(u.band ?? -1).bool(u.captain).bool(u.solo).bool(u.routed).str(u.rout ?? '').bool(u.inCommand).bool(u.mired).num(u.pinnedBy ?? -1);
  const p = u.pounce;
  h.bool(p !== null);
  if (p) h.str(p.phase).num(p.targetId).num(p.dir.x).num(p.dir.y).num(p.ticks).num(p.travelled);
  if (u.flee) h.num(u.flee.from.x).num(u.flee.from.y).num(u.flee.radius).num(u.flee.until);
  h.bool(u.action !== null);
  if (u.action) h.bool(u.action.counter === true).str(u.action.kind).str(u.action.phase).num(u.action.targetId).num(u.action.ticksLeft).num(u.action.ticksTotal).str(u.action.door ?? '');
  h.bool(u.task !== null);
  if (u.task) h.str(u.task.object).num(u.task.ticksLeft ?? -1).num(u.task.hpAtStart);
  h.str(u.bash ?? '').str(u.label ?? '');
  hashSkills(h, u);
  const r = u.record;
  h.num(r.damageDealt).num(r.damageTaken).num(r.friendlyDamage).num(r.blocks).num(r.meleeHitsTaken);
  h.num(u.stillTicks).num(u.plantedTicks).num(u.returnDelay).num(u.lineBlockedTicks).num(u.checkTicks).num(u.stuckLevel).num(u.avoidSide).num(u.yielded).num(u.pace ?? -1).num(u.slow).num(u.velocity.x).num(u.velocity.y);
  h.num(u.routeIndex).num(u.route ? u.route.length : -1);
  for (const p of u.route ?? []) point(p);
}

type Balance = Pick<UnitView, 'stumbleUntil' | 'riseUntil'>;
/** 倒地中（躺著或正在爬起來）：不能行動，受到的傷害增加，盾牌、閃躲和防禦都不算（SPEC §7.6） */
export const isDown = (u: Pick<UnitView, 'riseUntil'>, tick: number): boolean => tick < u.riseUntil;
/** 踉蹌或倒地：不能移動和攻擊 */
export const incapacitated = (u: Balance, tick: number): boolean => tick < u.stumbleUntil || tick < u.riseUntil;
