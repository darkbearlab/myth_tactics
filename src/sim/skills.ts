import { TICK_RATE } from './constants';
import { COMMAND_RULES } from './data/bands';
import { SKILL_DEFS } from './data/skills';
import type { SkillId, StatMods } from './data/skills';
import type { OnHitId, TagId } from './data/tags';
import type { SimEvent } from './events';
import type { StateHasher } from './stateHash';
import { refreshTags } from './tags';
import type { Tagged } from './tags';

const toTicks = (seconds: number): number => Math.max(1, Math.round(seconds * TICK_RATE));

/** 效果從哪來：隊長技能，或打中時掛上的效果（SPEC §7.8） */
export type EffectSource = SkillId | OnHitId;

/** 身上的一個效果：從哪來、改了哪些數值、掛上或壓制哪些標籤、到哪一拍結束（不含） */
export interface Effect {
  readonly source: EffectSource;
  readonly mods: StatMods;
  readonly grant?: readonly TagId[];
  readonly suppress?: readonly TagId[];
  readonly until: number;
  /** 只對這名敵人有效（挑戰）；他也不能讓帶著這個效果的人失衡。挑釁時是要去打的人 */
  readonly foe?: number;
  /** 近戰打中一次就結束（重斬） */
  readonly once?: boolean;
}

const isSkill = (source: EffectSource): source is SkillId => source in SKILL_DEFS;

/** 技能需要的單位欄位；UnitState 都有 */
export interface Skilled extends Tagged {
  readonly id: number;
  /** 裝的技能；沒有裝是 null */
  readonly skill: SkillId | null;
  /** 這一拍之後才能再用（含） */
  skillReady: number;
  effects: Effect[];
  /** 正在治療的我方；沒有是 null */
  healing: number | null;
  /** 這場還剩多少治療量；不會治療的人是 null */
  healPool: number | null;
}

/**
 * 所有會被效果改變的數值都從這三個函式讀取。之後新增的效果來源（其他技能、光環、裝備）
 * 只要放進 effects，就會自動生效；要拿掉某個效果，從 effects 移除就好。
 */
export function damageMult(u: { readonly effects: readonly Effect[] }, vs: number | null = null): number {
  return u.effects.reduce((k, e) => k * (e.foe === undefined || e.foe === vs ? (e.mods.damage ?? 1) : 1), 1);
}

export function poiseBonus(u: { readonly effects: readonly Effect[] }): number {
  return u.effects.reduce((k, e) => k + (e.mods.poise ?? 0), 0);
}
/** 目前的失衡門檻（SPEC §7.6）：兵種本身，加上指揮範圍和技能的加成；不會失衡的人是 null */
export function poiseOf(u: { readonly def: { readonly poise?: number }; readonly inCommand: boolean; readonly effects: readonly Effect[] }): number | null {
  if (u.def.poise === undefined) return null;
  return u.def.poise + (u.inCommand ? COMMAND_RULES.poise : 0) + poiseBonus(u);
}
/** 技能額外造成的失衡值（SPEC §7.6）；vs 是目標，指定目標的效果只對他有效 */
export function staggerBonus(u: { readonly effects: readonly Effect[] }, vs: number | null = null): number {
  return u.effects.reduce((k, e) => k + (e.foe === undefined || e.foe === vs ? (e.mods.stagger ?? 0) : 0), 0);
}
export function damageTakenMult(u: { readonly effects: readonly Effect[] }): number {
  return u.effects.reduce((k, e) => k * (e.mods.damageTaken ?? 1), 1);
}

/** 吸血的比例（白帆）；沒有是 0 */
export function lifestealOf(u: { readonly effects: readonly Effect[] }): number {
  return u.effects.reduce((k, e) => k + (e.mods.lifesteal ?? 0), 0);
}

/** 吸血要分給誰（白帆）；沒有是 null */
export function lifestealShare(u: { readonly effects: readonly Effect[] }): { readonly label: string; readonly fraction: number } | null {
  for (const e of u.effects) if (isSkill(e.source) && SKILL_DEFS[e.source].share) return SKILL_DEFS[e.source].share!;
  return null;
}

/** 挑釁：要去打的人；沒有是 null */
export function tauntedBy(u: { readonly effects: readonly Effect[] }): number | null {
  return u.effects.find((e) => e.source === 'taunt' && e.foe !== undefined)?.foe ?? null;
}

/** 近戰打中後，移除只生效一次的效果 */
export function spendOnce(u: Skilled): void {
  if (!u.effects.some((e) => e.once)) return;
  u.effects = u.effects.filter((e) => !e.once);
  refreshTags(u);
}

/** 把技能的效果掛到某人身上（範圍技能用）；同一招再掛時重新計時 */
export function applySkillEffect(u: Skilled, skill: SkillId, tick: number, foe: number | null = null): void {
  const def = SKILL_DEFS[skill];
  u.effects = u.effects.filter((e) => e.source !== skill);
  u.effects.push({
    source: skill,
    mods: def.mods,
    until: tick + toTicks(def.duration),
    ...(def.grant ? { grant: def.grant } : {}),
    ...(foe !== null ? { foe } : {}),
  });
  refreshTags(u);
}

/** 帶著對這名敵人的挑戰效果時，他不能讓自己失衡 */
export const steadyAgainst = (u: { readonly effects: readonly Effect[] }, sourceId: number): boolean => u.effects.some((e) => e.source === 'challenge' && e.foe === sourceId);
export function defenseBonus(u: { readonly effects: readonly Effect[] }): number {
  return u.effects.reduce((k, e) => k + (e.mods.defense ?? 0), 0);
}
export function attackSpeed(u: { readonly effects: readonly Effect[] }): number {
  return u.effects.reduce((k, e) => k * (e.mods.attackSpeed ?? 1), 1);
}

/** 現在能不能使用技能 */
export const skillReady = (u: Skilled, tick: number): boolean => u.skill !== null && tick >= u.skillReady;

/**
 * 使用技能；不能用時回傳 false。同一招再次使用時，舊的效果被新的取代，不會疊加。
 * 指定目標的技能由呼叫端先檢查目標；治療只記下目標，之後每拍由 battle 處理。
 */
export function useSkill(u: Skilled, tick: number, emit: (e: SimEvent) => void, targetId: number | null = null): boolean {
  if (!skillReady(u, tick)) return false;
  const def = SKILL_DEFS[u.skill!];
  if (def.target === 'ground' || (def.target !== 'self' && targetId === null)) return false;
  if (def.heal) {
    if ((u.healPool ?? 0) <= 0) return false;
    u.healing = targetId;
    emit({ type: 'skillUsed', unitId: u.id, skill: def.id });
    return true;
  }
  u.effects = u.effects.filter((e) => e.source !== def.id);
  u.effects.push({
    source: def.id,
    mods: def.mods,
    until: tick + toTicks(def.duration),
    ...(def.target === 'enemy' && targetId !== null ? { foe: targetId } : {}),
    ...(def.grant ? { grant: def.grant } : {}),
    ...(def.once ? { once: true } : {}),
  });
  refreshTags(u);
  u.skillReady = tick + toTicks(def.cooldown);
  emit({ type: 'skillUsed', unitId: u.id, skill: def.id });
  return true;
}

/** 每拍移除到期的效果 */
export function expireEffects(u: Skilled, tick: number, emit: (e: SimEvent) => void): void {
  if (u.effects.length === 0) return;
  const ended = u.effects.filter((e) => e.until <= tick);
  if (ended.length === 0) return;
  u.effects = u.effects.filter((e) => e.until > tick);
  refreshTags(u);
  for (const e of ended) emit(isSkill(e.source) ? { type: 'skillEnded', unitId: u.id, skill: e.source } : { type: 'effectEnded', unitId: u.id, source: e.source });
}

export function hashSkills(h: StateHasher, u: Skilled): void {
  h.str(u.skill ?? '').num(u.skillReady).num(u.effects.length).num(u.healing ?? -1).num(u.healPool ?? -1);
  for (const e of u.effects) h.str(e.source).num(e.until).num(e.foe ?? -1);
}
