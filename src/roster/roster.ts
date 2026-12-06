import type { UnitDef, UnitKind } from '../sim/data/units';
import { RANK_ORDER, UNIT_DEFS } from '../sim/data/units';
import type { UnitRecord } from '../sim/unit';
import { CAPTAIN_BOOST } from './data/bands';
import type { HeroId } from './data/heroes';
import type { Strength } from './data/force';
import { RECRUITS, STARTING_FORCE } from './data/force';
import { GROWTH } from './data/growth';

/** 一名士兵。原型只顯示編號，不取名字（SPEC §9.1）。 */
export interface Soldier {
  readonly id: number;
  readonly kind: UnitKind;
  /** 參戰次數和有效參戰次數 */
  readonly battles: number;
  readonly merits: number;
  /** 成長等級；0 是新兵 */
  readonly level: number;
  /** 英雄（SPEC §19）；一般士兵沒有 */
  readonly hero?: HeroId;
}

/** 第 2 版改成固定兵力和少量補充；第 1 版會免費補滿，所以不能沿用 */
export const CAMPAIGN_VERSION = 2;

/** 戰役進度。只在接受勝利結果時改變；戰鬥途中不存檔。 */
export interface Campaign {
  readonly version: number;
  /** 下一個要打的關卡；等於關卡數量時代表全部完成 */
  readonly levelIndex: number;
  readonly soldiers: readonly Soldier[];
  readonly nextId: number;
}

/** 一場戰鬥使用的名冊複本 */
export interface Deployment {
  readonly levelIndex: number;
  /** 這場戰鬥開始前的 nextId；用來確認是否仍是同一份進度 */
  readonly nextId: number;
  readonly deployed: readonly Soldier[];
}

export interface SoldierResult {
  readonly id: number;
  readonly survived: boolean;
  readonly merit: boolean;
}

/** 加入新兵，依兵種和編號排列 */
function enlist(c: Campaign, strength: Strength): Campaign {
  let { nextId } = c;
  const recruits = RANK_ORDER.flatMap((kind) =>
    Array.from({ length: strength[kind] ?? 0 }, (): Soldier => ({ id: nextId++, kind, battles: 0, merits: 0, level: 0 })),
  );
  return { ...c, soldiers: [...c.soldiers, ...recruits], nextId };
}

export function newCampaign(): Campaign {
  return enlist({ version: CAMPAIGN_VERSION, levelIndex: 0, soldiers: [], nextId: 1 }, STARTING_FORCE);
}

/** 單獨試玩使用的標準兵力：到這一關為止都沒有陣亡，而且全部是新兵 */
export function standardCampaign(levelIndex: number): Campaign {
  const full = RECRUITS.slice(0, levelIndex + 1).reduce(enlist, newCampaign());
  return { ...full, levelIndex };
}

/** 所有生還者全部出戰。只產生複本，戰鬥途中不會改變名冊。 */
export function deploy(c: Campaign): Deployment {
  return { levelIndex: c.levelIndex, nextId: c.nextId, deployed: [...c.soldiers] };
}

/** 有效參戰（SPEC §9.3）：只看有沒有達成，不比較擊殺或傷害；誤傷不算 */
export function hasMerit(r: UnitRecord): boolean {
  return r.damageDealt > 0 || r.blocks > 0 || r.meleeHitsTaken > 0;
}

/** 生還者結算後的資料：有效參戰就升一級，最多三級 */
export function promote(s: Soldier, merit: boolean): Soldier {
  return {
    ...s,
    battles: s.battles + 1,
    merits: s.merits + (merit ? 1 : 0),
    level: merit ? Math.min(s.level + 1, GROWTH.maxLevel) : s.level,
  };
}

/**
 * 接受勝利結果：移除陣亡者、替生還者結算，再加入下一關的補充兵。
 * 補充人數固定，不會把陣亡的人補滿。
 * 如果這場戰鬥不是從目前的進度開始（例如重複點擊），就原樣回傳。
 */
export function acceptVictory(c: Campaign, d: Deployment, results: readonly SoldierResult[]): Campaign {
  if (c.levelIndex !== d.levelIndex || c.nextId !== d.nextId) return c;
  const byId = new Map(results.map((r) => [r.id, r]));
  const soldiers = d.deployed.flatMap((s) => {
    const r = byId.get(s.id);
    return r?.survived ? [promote(s, r.merit)] : [];
  });
  const levelIndex = c.levelIndex + 1;
  return enlist({ ...c, levelIndex, soldiers }, RECRUITS[levelIndex] ?? {});
}

/** 套用成長後的單位資料；生命、傷害、命中和防禦都不變 */
export function soldierDef(s: Soldier): UnitDef {
  const def = UNIT_DEFS[s.kind];
  const level = Math.min(s.level, GROWTH.maxLevel);
  if (level <= 0) return def;
  if (def.ranged) return { ...def, ranged: { ...def.ranged, spread: def.ranged.spread * (1 - GROWTH.spreadPerLevel * level) } };
  return { ...def, melee: { ...def.melee, recovery: def.melee.recovery * (1 - GROWTH.recoveryPerLevel * level) } };
}

/** 隊長是同兵種的強化版（SPEC §17.1）；不會失衡的兵種仍然不會失衡 */
export function captainDef(def: UnitDef): UnitDef {
  const B = CAPTAIN_BOOST;
  const scale = ([min, max]: readonly [number, number]): readonly [number, number] => [Math.round(min * B.damage), Math.round(max * B.damage)];
  const poise = def.poise === undefined ? {} : { poise: def.poise + B.poise };
  const ranged = def.ranged ? { ranged: { ...def.ranged, damage: scale(def.ranged.damage) } } : {};
  return {
    ...def,
    maxHp: Math.round(def.maxHp * B.hp),
    defense: def.defense + B.defense,
    melee: { ...def.melee, damage: scale(def.melee.damage), accuracy: def.melee.accuracy + B.accuracy },
    ...ranged,
    ...poise,
  };
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function parseSoldier(raw: unknown, nextId: number): Soldier | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, kind, battles, merits, level } = raw as Record<string, unknown>;
  const known = RANK_ORDER.find((k) => k === kind);
  if (!known || !isCount(id) || id < 1 || id >= nextId || !isCount(battles) || !isCount(merits) || !isCount(level)) return null;
  if (merits > battles || level > GROWTH.maxLevel || level > merits) return null;
  return { id, kind: known, battles, merits, level };
}

/** 舊版規則的存檔；內容沒有壞，但不能沿用 */
export function isOutdated(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const { version } = raw as Record<string, unknown>;
  return isCount(version) && version < CAMPAIGN_VERSION;
}

/** 檢查存檔內容；有任何錯誤就回傳 null，不會只讀取一部分 */
export function parseCampaign(raw: unknown, levelCount: number): Campaign | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { version, levelIndex, soldiers, nextId } = raw as Record<string, unknown>;
  if (version !== CAMPAIGN_VERSION || !isCount(levelIndex) || levelIndex > levelCount || !isCount(nextId) || nextId < 1) return null;
  if (!Array.isArray(soldiers)) return null;
  const parsed: Soldier[] = [];
  for (const s of soldiers as unknown[]) {
    const soldier = parseSoldier(s, nextId);
    if (!soldier || parsed.some((p) => p.id === soldier.id)) return null;
    parsed.push(soldier);
  }
  return { version, levelIndex, soldiers: parsed, nextId };
}
