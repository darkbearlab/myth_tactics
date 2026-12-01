import type { UnitDef, UnitKind } from '../sim/data/units';
import { RANK_ORDER, UNIT_DEFS } from '../sim/data/units';
import type { UnitRecord } from '../sim/unit';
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
}

export const CAMPAIGN_VERSION = 1;

/** 戰役進度。只在接受勝利結果時改變；戰鬥途中不存檔。 */
export interface Campaign {
  readonly version: number;
  /** 下一個要打的關卡；等於關卡數量時代表全部完成 */
  readonly levelIndex: number;
  readonly soldiers: readonly Soldier[];
  readonly nextId: number;
}

/** 沒有填的兵種就是 0 人 */
export type Strength = Readonly<Partial<Record<UnitKind, number>>>;

/** 一場戰鬥使用的名冊複本 */
export interface Deployment {
  readonly levelIndex: number;
  /** 這場戰鬥開始前的 nextId；用來確認是否仍是同一份進度 */
  readonly baseId: number;
  readonly deployed: readonly Soldier[];
  readonly nextId: number;
}

export interface SoldierResult {
  readonly id: number;
  readonly survived: boolean;
  readonly merit: boolean;
}

export function newCampaign(): Campaign {
  return { version: CAMPAIGN_VERSION, levelIndex: 0, soldiers: [], nextId: 1 };
}

/**
 * 依關卡編制安排出場名單：等級較高的生還者優先，空缺由新兵補齊。
 * 只產生複本；新兵要等玩家接受勝利結果後，才會加入名冊。
 */
export function deploy(c: Campaign, strength: Strength): Deployment {
  const deployed: Soldier[] = [];
  let nextId = c.nextId;
  for (const kind of RANK_ORDER) {
    const count = strength[kind] ?? 0;
    const veterans = c.soldiers
      .filter((s) => s.kind === kind)
      .sort((a, b) => b.level - a.level || b.merits - a.merits || a.id - b.id)
      .slice(0, count);
    deployed.push(...veterans);
    for (let i = veterans.length; i < count; i++) deployed.push({ id: nextId++, kind, battles: 0, merits: 0, level: 0 });
  }
  return { levelIndex: c.levelIndex, baseId: c.nextId, deployed, nextId };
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
 * 接受勝利結果：移除陣亡者、替生還者結算，並前往下一關。
 * 如果這場戰鬥不是從目前的進度開始（例如重複點擊），就原樣回傳。
 */
export function acceptVictory(c: Campaign, d: Deployment, results: readonly SoldierResult[]): Campaign {
  if (c.levelIndex !== d.levelIndex || c.nextId !== d.baseId) return c;
  const byId = new Map(results.map((r) => [r.id, r]));
  const fought = new Set(d.deployed.map((s) => s.id));
  const reserve = c.soldiers.filter((s) => !fought.has(s.id));
  const survivors = d.deployed.flatMap((s) => {
    const r = byId.get(s.id);
    return r?.survived ? [promote(s, r.merit)] : [];
  });
  return {
    version: c.version,
    levelIndex: c.levelIndex + 1,
    soldiers: [...reserve, ...survivors].sort((a, b) => a.id - b.id),
    nextId: d.nextId,
  };
}

/** 套用成長後的單位資料；生命、傷害、命中和防禦都不變 */
export function soldierDef(s: Soldier): UnitDef {
  const def = UNIT_DEFS[s.kind];
  const level = Math.min(s.level, GROWTH.maxLevel);
  if (level <= 0) return def;
  if (def.ranged) return { ...def, ranged: { ...def.ranged, spread: def.ranged.spread * (1 - GROWTH.spreadPerLevel * level) } };
  return { ...def, melee: { ...def.melee, recovery: def.melee.recovery * (1 - GROWTH.recoveryPerLevel * level) } };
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
