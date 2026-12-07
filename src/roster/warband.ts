import type { RoutTendency } from '../sim/data/bands';
import { ROUT_TENDENCIES } from '../sim/data/bands';
import type { SkillId } from '../sim/data/skills';
import { SKILL_DEFS } from '../sim/data/skills';
import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER, UNIT_DEFS } from '../sim/data/units';
import type { OfferDef, Purse } from './data/campaign';
import { STAGES, START } from './data/campaign';
import { GROWTH } from './data/growth';
import type { HeroId } from './data/heroes';
import { HERO_IDS, HEROES, RESCUE_PER_BATTLE } from './data/heroes';
import type { Soldier } from './roster';
import { promote } from './roster';

/** 戰役骨架的士兵（SPEC §18.2）：多了固定的潰散傾向 */
export interface WarSoldier extends Soldier {
  readonly rout: RoutTendency;
}

export interface WarBand {
  readonly captain: WarSoldier;
  readonly skill: SkillId;
  readonly members: readonly WarSoldier[];
}

/**
 * 第 2 版加入英雄和同行者；第 3 版起隊長只能是英雄；第 4 版第一場改成舊王都、開局只有首席騎士一組（2026-12-06）。
 * 舊版的存檔不能沿用
 */
export const WARBAND_VERSION = 4;

/** 隊伍和戰役進度；只在整備變動和接受結算時改變，戰鬥途中不存檔 */
export interface Warband {
  readonly version: number;
  /** 下一場的編號；等於 STAGES.length 代表打完了 */
  readonly stage: number;
  readonly purse: Purse;
  readonly bands: readonly WarBand[];
  /** 預備隊：不上場，整備時再分配 */
  readonly reserve: readonly WarSoldier[];
  /** 獨立的同行者（SPEC §19.2）：一定上場，不屬於任何分組 */
  readonly companions: readonly WarSoldier[];
  readonly nextId: number;
  /** 這段整備每個貨架已經買了幾個；進入下一場時清空 */
  readonly bought: Readonly<Record<string, number>>;
}

/** 新兵的潰散傾向依編號輪流【暫定】；兵種資料有固定傾向（民兵）時用固定的 */
function tendency(kind: UnitKind, id: number): RoutTendency {
  return UNIT_DEFS[kind].rout ?? ROUT_TENDENCIES[id % ROUT_TENDENCIES.length]!;
}

const recruit = (kind: UnitKind, id: number): WarSoldier => ({ id, kind, battles: 0, merits: 0, level: 0, rout: tendency(kind, id) });

/** 英雄不會潰散（隊長和同行者本來就不會），傾向只是佔位 */
const enlistHero = (hero: HeroId, id: number): WarSoldier => ({ id, kind: HEROES[hero].kind, battles: 0, merits: 0, level: 0, rout: 'join', hero });

export function newWarband(): Warband {
  let nextId = 1;
  const bands = START.bands.map((b) => ({
    captain: enlistHero(b.captain, nextId++),
    skill: b.skill,
    members: b.members.map((k) => recruit(k, nextId++)),
  }));
  const companions = START.companions.map((h) => enlistHero(h, nextId++));
  const reserve = START.reserve.map((h) => enlistHero(h, nextId++));
  return { version: WARBAND_VERSION, stage: 0, purse: START.purse, bands, reserve, companions, nextId, bought: {} };
}

/** 全部的人：分組裡的隊長、隊員、預備隊，再加上同行者 */
export const everyone = (w: Warband): WarSoldier[] => [...w.bands.flatMap((b) => [b.captain, ...b.members]), ...w.reserve, ...w.companions];

/** 英雄只當隊長或同行者，不能當隊員 */
const isHero = (w: Warband, id: number): boolean => everyone(w).some((s) => s.id === id && s.hero !== undefined);

export const finished = (w: Warband): boolean => w.stage >= STAGES.length;

/** 這段整備的貨架 */
export const market = (w: Warband): readonly OfferDef[] => STAGES[w.stage]?.market ?? [];

export const left = (w: Warband, offer: OfferDef): number => offer.stock - (w.bought[offer.id] ?? 0);

export const affordable = (purse: Purse, price: Purse): boolean => purse.gold >= price.gold && purse.renown >= price.renown;

/** 徵一名兵，放進預備隊；買不起或賣完時回傳 null */
export function buy(w: Warband, offerId: string): Warband | null {
  const offer = market(w).find((o) => o.id === offerId);
  if (!offer || left(w, offer) <= 0 || !affordable(w.purse, offer.price)) return null;
  return {
    ...w,
    purse: { gold: w.purse.gold - offer.price.gold, renown: w.purse.renown - offer.price.renown },
    reserve: [...w.reserve, recruit(offer.kind, w.nextId)],
    nextId: w.nextId + 1,
    bought: { ...w.bought, [offer.id]: (w.bought[offer.id] ?? 0) + 1 },
  };
}

/** 從分組或預備隊拿出某人；找不到時回傳 null。隊長被拿出時，那一組的隊員一起回預備隊。 */
function takeOut(w: Warband, id: number): { rest: Warband; soldier: WarSoldier } | null {
  const inReserve = w.reserve.find((s) => s.id === id);
  if (inReserve) return { rest: { ...w, reserve: w.reserve.filter((s) => s.id !== id) }, soldier: inReserve };
  for (const [i, band] of w.bands.entries()) {
    if (band.captain.id === id) {
      const bands = w.bands.filter((_, j) => j !== i);
      return { rest: { ...w, bands, reserve: [...w.reserve, ...band.members] }, soldier: band.captain };
    }
    const member = band.members.find((s) => s.id === id);
    if (member) {
      const bands = w.bands.map((b, j) => (j === i ? { ...b, members: b.members.filter((s) => s.id !== id) } : b));
      return { rest: { ...w, bands }, soldier: member };
    }
  }
  return null;
}

/** 移回預備隊；隊長移回時，那一組解散 */
export function toReserve(w: Warband, id: number): Warband {
  const out = takeOut(w, id);
  return out ? { ...out.rest, reserve: [...out.rest.reserve, out.soldier] } : w;
}

/** 分到某一組當隊員；組號是 bands 的索引 */
export function assign(w: Warband, id: number, band: number): Warband {
  const target = w.bands[band];
  if (!target || isHero(w, id) || target.captain.id === id || target.members.some((s) => s.id === id)) return w;
  const captainId = target.captain.id;
  const out = takeOut(w, id);
  if (!out) return w;
  // 拿出的是別組隊長時，組的索引會變，所以用隊長編號找回目標
  const bands = out.rest.bands.map((b) => (b.captain.id === captainId ? { ...b, members: [...b.members, out.soldier] } : b));
  return { ...out.rest, bands };
}

/** 小兵不能當隊長（設計師在 2026-12-06 決定）；只有英雄隊長可以帶一組 */
export const canLead = (s: WarSoldier): boolean => s.hero !== undefined && HEROES[s.hero].role === 'captain';

/** 把英雄設為新的隊長，在最後新增一組；小兵不能當隊長 */
export function makeCaptain(w: Warband, id: number): Warband {
  if (w.bands.some((b) => b.captain.id === id)) return w;
  const who = w.reserve.find((s) => s.id === id) ?? w.bands.flatMap((b) => b.members).find((s) => s.id === id);
  if (!who || !canLead(who)) return w;
  const out = takeOut(w, id);
  if (!out) return w;
  const skill = HEROES[out.soldier.hero!].skill;
  return { ...out.rest, bands: [...out.rest.bands, { captain: out.soldier, skill, members: [] }] };
}

/** 一名出戰士兵的戰果；band 是戰鬥結束時所在分組的索引（中途投靠後會改變），沒有分組是 null */
export interface WarResult {
  readonly id: number;
  readonly survived: boolean;
  readonly merit: boolean;
  /** 撤離時潰散，算失蹤（SPEC §17.6） */
  readonly missing: boolean;
  readonly band: number | null;
}

/** 這場有沒有活下來的草藥婦（被動「搶救」） */
function rescuers(w: Warband, results: readonly WarResult[]): number {
  const alive = new Set(results.filter((r) => r.survived && !r.missing).map((r) => r.id));
  return w.companions.filter((c) => c.hero === 'herbalist' && alive.has(c.id)).length;
}

/** 搶救：陣亡的一般士兵中，編號最小的幾名改成重傷生還（SPEC §19.4） */
export function rescued(w: Warband, results: readonly WarResult[]): number[] {
  const n = rescuers(w, results) * RESCUE_PER_BATTLE;
  if (n === 0) return [];
  const heroes = new Set(everyone(w).filter((s) => s.hero !== undefined).map((s) => s.id));
  return results
    .filter((r) => !r.survived && !r.missing && !heroes.has(r.id))
    .map((r) => r.id)
    .sort((a, b) => a - b)
    .slice(0, n);
}

/** 額外目標有沒有達成 */
export function bonusMet(w: Warband, results: readonly WarResult[]): boolean {
  const alive = new Set(results.filter((r) => r.survived && !r.missing).map((r) => r.id));
  return w.bands.length > 0 && w.bands.every((b) => alive.has(b.captain.id));
}

/** 這場勝利可以拿到的獎勵 */
export function reward(w: Warband, results: readonly WarResult[]): { base: Purse; bonus: Purse | null } {
  const stage = STAGES[w.stage];
  if (!stage) return { base: { gold: 0, renown: 0 }, bonus: null };
  return { base: stage.reward, bonus: bonusMet(w, results) ? stage.bonus.reward : null };
}

/**
 * 接受勝利（SPEC §18.3）：陣亡和失蹤的人移除；生還者結算；隊長陣亡的組解散，隊員回預備隊；
 * 中途投靠別組的人留在那一組。加上獎勵，進入下一場。
 * w 必須是開戰時的隊伍；如果目前的進度已經不是那一場（例如重複按接受），呼叫端要先檢查。
 */
/**
 * 腳本帶來的收穫（SPEC §22）：完成次要任務的金錢，以及戰鬥中加入、活到最後的人。
 * 加入的人都先放進預備隊（同行者型的英雄放進同行者），由設計師在整備時安排。
 */
export interface BattleGains {
  readonly gold: number;
  readonly joined: readonly { readonly kind: UnitKind; readonly hero?: HeroId }[];
}

export const NO_GAINS: BattleGains = { gold: 0, joined: [] };

export function settle(w: Warband, results: readonly WarResult[], gains: BattleGains = NO_GAINS): Warband {
  const { base, bonus } = reward(w, results);
  const prize = { gold: base.gold + (bonus?.gold ?? 0), renown: base.renown + (bonus?.renown ?? 0) };
  return { ...settleBattle(w, results, gains, prize, STAGES[w.stage]?.joins), stage: w.stage + 1 };
}

/**
 * 結算一場戰鬥，但不推進場次（世界地圖用，SPEC §23）：獎勵由呼叫端決定。
 * 規則和 settle 相同。
 */
export function settleBattle(
  w: Warband,
  results: readonly WarResult[],
  gains: BattleGains,
  prize: Purse,
  joins?: { readonly companions: readonly HeroId[]; readonly reserve: readonly HeroId[] },
): Warband {
  const byId = new Map(results.map((r) => [r.id, r]));
  const saved = new Set(rescued(w, results));
  const withHero = (s: WarSoldier, p: Soldier): WarSoldier => ({ ...p, rout: s.rout, ...(s.hero ? { hero: s.hero } : {}) });
  const kept = (s: WarSoldier): WarSoldier | null => {
    const r = byId.get(s.id);
    if (!r?.survived || r.missing) return null;
    return withHero(s, promote(s, r.merit));
  };
  // 被搶救的人回預備隊，這場不算有效參戰
  const rescuedSoldiers = everyone(w)
    .filter((s) => saved.has(s.id))
    .map((s) => withHero(s, promote(s, false)));
  const companions = w.companions.flatMap((c) => kept(c) ?? []);
  const fielded = w.bands.flatMap((b) => b.members);
  const bands: WarBand[] = [];
  const reserve: WarSoldier[] = [...w.reserve];
  const homeless: WarSoldier[] = [];
  // 每名隊員最後在哪一組
  const finalBand = new Map(fielded.map((s) => [s.id, byId.get(s.id)?.band ?? null]));
  const captains = w.bands.map((b) => kept(b.captain));
  w.bands.forEach((band, i) => {
    const captain = captains[i];
    if (!captain) return;
    const members = fielded.filter((s) => finalBand.get(s.id) === i).flatMap((s) => kept(s) ?? []);
    bands.push({ captain, skill: band.skill, members });
  });
  for (const s of fielded) {
    const b = finalBand.get(s.id);
    if (b !== null && b !== undefined && captains[b]) continue;
    const k = kept(s);
    if (k) homeless.push(k);
  }
  const purse = {
    gold: w.purse.gold + prize.gold + gains.gold,
    renown: w.purse.renown + prize.renown,
  };
  // 這一場之後加入的英雄
  let nextId = w.nextId;
  const newCompanions = (joins?.companions ?? []).map((h) => enlistHero(h, nextId++));
  const newReserve = (joins?.reserve ?? []).map((h) => enlistHero(h, nextId++));
  // 戰鬥中加入的人；英雄只有一位，已經在隊伍裡的不重複加入
  const known = new Set([...everyone(w), ...newCompanions, ...newReserve].flatMap((s) => (s.hero ? [s.hero] : [])));
  for (const j of gains.joined) {
    if (j.hero && known.has(j.hero)) continue;
    if (j.hero) known.add(j.hero);
    const s = j.hero ? enlistHero(j.hero, nextId++) : recruit(j.kind, nextId++);
    if (j.hero && HEROES[j.hero].role === 'companion') newCompanions.push(s);
    else newReserve.push(s);
  }
  return {
    ...w,
    purse,
    bands,
    reserve: [...reserve, ...homeless, ...rescuedSoldiers, ...newReserve],
    companions: [...companions, ...newCompanions],
    nextId,
    bought: {},
  };
}

/** 付錢；不夠時是 null（世界地圖的情報、打通道路，SPEC §23.7） */
export function pay(w: Warband, cost: Purse): Warband | null {
  if (!affordable(w.purse, cost)) return null;
  return { ...w, purse: { gold: w.purse.gold - cost.gold, renown: w.purse.renown - cost.renown } };
}

/** 付錢雇人：小兵進預備隊，同行者型的英雄進同行者；不夠錢時是 null */
export function hire(w: Warband, who: { readonly kind: UnitKind; readonly hero?: HeroId }, cost: Purse): Warband | null {
  const paid = pay(w, cost);
  if (!paid) return null;
  const s = who.hero ? enlistHero(who.hero, w.nextId) : recruit(who.kind, w.nextId);
  const companion = who.hero !== undefined && HEROES[who.hero].role === 'companion';
  return {
    ...paid,
    nextId: w.nextId + 1,
    reserve: companion ? paid.reserve : [...paid.reserve, s],
    companions: companion ? [...paid.companions, s] : paid.companions,
  };
}

// ───────────── 存檔檢查 ─────────────

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function parseSoldier(raw: unknown, nextId: number): WarSoldier | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, kind, battles, merits, level, rout, hero } = raw as Record<string, unknown>;
  const k = RANK_ORDER.find((x) => x === kind);
  const r = ROUT_TENDENCIES.find((x) => x === rout);
  const h = HERO_IDS.find((x) => x === hero);
  if (!k || !r || !isCount(id) || id < 1 || id >= nextId || !isCount(battles) || !isCount(merits) || !isCount(level)) return null;
  if (merits > battles || level > GROWTH.maxLevel || level > merits) return null;
  if (hero !== undefined && (!h || HEROES[h].kind !== k)) return null;
  return { id, kind: k, battles, merits, level, rout: r, ...(h ? { hero: h } : {}) };
}

/** 檢查存檔內容；有任何錯誤就回傳 null，不會只讀取一部分 */
export function parseWarband(raw: unknown): Warband | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { version, stage, purse, bands, reserve, companions, nextId, bought } = raw as Record<string, unknown>;
  if (version !== WARBAND_VERSION || !isCount(stage) || stage > STAGES.length || !isCount(nextId) || nextId < 1) return null;
  if (typeof purse !== 'object' || purse === null) return null;
  const { gold, renown } = purse as Record<string, unknown>;
  if (!isCount(gold) || !isCount(renown)) return null;
  if (!Array.isArray(bands) || !Array.isArray(reserve) || !Array.isArray(companions) || typeof bought !== 'object' || bought === null || Array.isArray(bought)) return null;
  const seen = new Set<number>();
  const soldier = (s: unknown): WarSoldier | null => {
    const p = parseSoldier(s, nextId);
    if (!p || seen.has(p.id)) return null;
    seen.add(p.id);
    return p;
  };
  const parsedBands: WarBand[] = [];
  for (const b of bands as unknown[]) {
    if (typeof b !== 'object' || b === null) return null;
    const { captain, skill, members } = b as Record<string, unknown>;
    const known = (Object.keys(SKILL_DEFS) as SkillId[]).find((x) => x === skill);
    if (!known || !Array.isArray(members)) return null;
    const c = soldier(captain);
    if (!c || !canLead(c)) return null;
    const list: WarSoldier[] = [];
    for (const m of members as unknown[]) {
      const p = soldier(m);
      if (!p) return null;
      list.push(p);
    }
    parsedBands.push({ captain: c, skill: known, members: list });
  }
  const parsedReserve: WarSoldier[] = [];
  for (const s of reserve as unknown[]) {
    const p = soldier(s);
    if (!p) return null;
    parsedReserve.push(p);
  }
  const parsedCompanions: WarSoldier[] = [];
  for (const s of companions as unknown[]) {
    const p = soldier(s);
    if (!p || !p.hero || HEROES[p.hero].role !== 'companion') return null;
    parsedCompanions.push(p);
  }
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(bought)) {
    if (!isCount(v)) return null;
    counts[k] = v;
  }
  return { version, stage, purse: { gold, renown }, bands: parsedBands, reserve: parsedReserve, companions: parsedCompanions, nextId, bought: counts };
}
