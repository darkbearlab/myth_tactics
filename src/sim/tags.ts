import { TICK_RATE } from './constants';
import type { CounterCategory, CounterRule, OnHitRule, TagDef, TagId } from './data/tags';
import { COUNTER_RULES, EVADE_RULES, ON_HIT_RULES, TAG_DEFS } from './data/tags';
import type { UnitDef } from './data/units';
import type { Effect } from './skills';

/**
 * 標籤與相剋的計算（SPEC §7.8）。所有讀標籤、套用相剋規則的地方都經過這裡。
 * 這些函式只讀狀態；只有 applyOnHit 和 refreshTags 會修改傳進來的人。
 */

/** 會用到標籤的單位欄位；UnitState 都有 */
export interface Tagged {
  readonly def: UnitDef;
  readonly effects: readonly Effect[];
  /** 這個人目前的標籤（兵種的，加上效果掛上的，去掉被壓制的），依代號排序 */
  tags: readonly TagId[];
}

/** 被效果壓制的標籤 */
export function suppressedTags(u: { readonly effects: readonly Effect[] }): ReadonlySet<TagId> {
  const out = new Set<TagId>();
  for (const e of u.effects) for (const t of e.suppress ?? []) out.add(t);
  return out;
}

/** 效果掛上的標籤（只取某一類） */
function grantedTags(u: { readonly effects: readonly Effect[] }, scope: TagDef['scope'], defs: Readonly<Record<TagId, TagDef>>): TagId[] {
  const out: TagId[] = [];
  for (const e of u.effects) for (const t of e.grant ?? []) if (defs[t].scope === scope) out.push(t);
  return out;
}

/**
 * 展開帶出的標籤，並去掉被壓制的。被壓制的標籤也不會帶出其他標籤。結果依代號排序。
 * defs 只有測試會換掉。
 */
export function expandTags(
  base: Iterable<TagId>,
  suppressed: ReadonlySet<TagId>,
  defs: Readonly<Record<TagId, TagDef>> = TAG_DEFS,
): TagId[] {
  const out = new Set<TagId>();
  const stack = [...base];
  while (stack.length > 0) {
    const t = stack.pop()!;
    if (suppressed.has(t) || out.has(t)) continue;
    out.add(t);
    stack.push(...(defs[t].implies ?? []));
  }
  return [...out].sort();
}

/** 依兵種和身上的效果重算這個人的標籤；效果加上、到期或移除時呼叫 */
export function refreshTags(u: Tagged): void {
  u.tags = expandTags([...(u.def.tags ?? []), ...grantedTags(u, 'unit', TAG_DEFS)], suppressedTags(u));
}

/** 兵種本身的標籤（還沒有任何效果時） */
export const baseTags = (def: UnitDef): readonly TagId[] => expandTags(def.tags ?? [], new Set());

export const hasTag = (u: { readonly tags: readonly TagId[] }, tag: TagId): boolean => u.tags.includes(tag);

/** 一種攻擊目前帶著的標籤：攻擊本身的，加上效果掛上的攻擊標籤，去掉被壓制的 */
export function attackTags(u: { readonly effects: readonly Effect[] }, attack: { readonly tags?: readonly TagId[] } | undefined): TagId[] {
  return expandTags([...(attack?.tags ?? []), ...grantedTags(u, 'attack', TAG_DEFS)], suppressedTags(u));
}

const NEUTRAL: Readonly<Record<CounterCategory, number>> = { damage: 1, defense: 0, stagger: 0 };

/** 某一類相剋規則的結果：成立的規則裡取最大；都不成立時是不影響的值（傷害 ×1、防禦和失衡 +0） */
export function counterValue(
  attack: readonly TagId[],
  target: readonly TagId[],
  category: CounterCategory,
  rules: readonly CounterRule[] = COUNTER_RULES,
): number {
  let best: number | null = null;
  for (const r of rules) {
    if (r.category !== category || !attack.includes(r.attack) || !target.includes(r.target)) continue;
    if (best === null || r.value > best) best = r.value;
  }
  return best ?? NEUTRAL[category];
}

/** 被箭碰到時閃過的機率：成立的閃躲規則取最大；沒有就是 0 */
export function evadeChance(target: readonly TagId[]): number {
  return EVADE_RULES.reduce((best, r) => (target.includes(r.tag) ? Math.max(best, r.chance) : best), 0);
}

/** 這次攻擊打中（或被擋下）時要掛到目標身上的效果 */
export function onHitRules(attack: readonly TagId[], blocked: boolean): OnHitRule[] {
  return ON_HIT_RULES.filter((r) => attack.includes(r.attack) && (!blocked || r.blocked));
}

/** 把打中時的效果掛到目標身上；同一個來源已經有效果時重新計時，不疊加 */
export function applyOnHit(target: Tagged & { effects: Effect[] }, rule: OnHitRule, tick: number): void {
  target.effects = target.effects.filter((e) => e.source !== rule.id);
  target.effects.push({ source: rule.id, mods: {}, suppress: rule.suppress, until: tick + Math.max(1, Math.round(rule.seconds * TICK_RATE)) });
  refreshTags(target);
}
