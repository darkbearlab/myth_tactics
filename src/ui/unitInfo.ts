import { TICK_RATE } from '../sim/constants';
import type { TagId } from '../sim/data/tags';
import { attackTags, baseTags, expandTags, suppressedTags } from '../sim/tags';
import type { UnitView } from '../sim/unit';
import { isDown } from '../sim/unit';
import { poiseOf } from '../sim/skills';
import { POISE_RULES } from '../sim/data/combat';
import { TEXT } from './text';

/**
 * 一個人的標籤和數值（SPEC §7.8）：單位卡下方的標籤，以及游標停在人身上時的說明。
 * 只讀公開狀態。
 */

/** 卡片和說明上顯示的一個標籤；被壓制時 seconds 是還剩幾秒 */
export interface TagChip {
  readonly id: TagId;
  readonly suppressed: boolean;
  readonly seconds: number;
}

/** 兵種本身和各種攻擊原本帶的標籤（不管有沒有被壓制） */
function ownTags(u: UnitView): TagId[] {
  const none = new Set<TagId>();
  const attacks = [u.def.melee, u.def.ranged, u.def.ranged?.blast, u.def.charge?.blast];
  return expandTags([...baseTags(u.def), ...attacks.flatMap((a) => a?.tags ?? [])], none);
}

/** 這個人目前的標籤：人和攻擊的都列出，被壓制的也列出並標明剩幾秒 */
export function tagChips(u: UnitView, tick: number): TagChip[] {
  const active = new Set<TagId>([
    ...u.tags,
    ...attackTags(u, u.def.melee),
    ...attackTags(u, u.def.ranged),
    ...attackTags(u, u.def.ranged?.blast),
    ...attackTags(u, u.def.charge?.blast),
  ]);
  const suppressed = suppressedTags(u);
  const all = [...new Set([...ownTags(u), ...active])].sort();
  return all.map((id) => {
    if (!suppressed.has(id)) return { id, suppressed: false, seconds: 0 };
    const until = Math.max(...u.effects.filter((e) => e.suppress?.includes(id)).map((e) => e.until));
    return { id, suppressed: true, seconds: Math.max(0, (until - tick) / TICK_RATE) };
  });
}

const chipText = (c: TagChip): string => (c.suppressed ? TEXT.tagInfo.suppressed(TEXT.tags[c.id], c.seconds) : TEXT.tags[c.id]);

const range = (r: readonly [number, number]): string => (r[0] === r[1] ? String(r[0]) : `${r[0]}～${r[1]}`);
const round1 = (n: number): number => Math.round(n * 10) / 10;
const percent = (k: number): string => `${Math.round(k * 100)}%`;

/**
 * 游標停在人身上時顯示的說明；第一行是名字。
 * 騎士（英雄）就是他自己，不寫沿用的兵種（設計師在 2026-12-09 要求）。
 */
export function unitLines(u: UnitView, name: string, tick: number, hero = false): string[] {
  const T = TEXT.tagInfo;
  const d = u.def;
  const lines = [
    T.title(name, hero ? name : TEXT.kinds[d.kind], u.team === 'player', u.captain),
    T.health(Math.ceil(Math.max(0, u.hp)), d.maxHp, d.speed),
    T.melee(range(d.melee.damage), d.melee.reach, percent(d.melee.accuracy), percent(d.defense)),
  ];
  if (d.ranged) lines.push(T.ranged(range(d.ranged.damage), u.ammo));
  if (d.charge) lines.push(T.charge(range(d.charge.damage), u.ammo));
  if (d.shield) lines.push(T.shield(percent(d.shield.melee), percent(d.shield.projectile)));
  if (d.evade) lines.push(T.evade(percent(d.evade.projectile)));
  const poise = poiseOf(u);
  const state = isDown(u, tick) ? 'down' : tick < u.stumbleUntil ? 'stumble' : '';
  lines.push(poise === null ? T.noPoise : T.poise(round1(u.balance), round1(poise), round1(poise * POISE_RULES.knockRatio), state));
  const chips = tagChips(u, tick);
  lines.push(chips.length > 0 ? T.tags(chips.map(chipText).join('、')) : T.noTags);
  for (const e of u.effects) {
    const left = Math.max(0, (e.until - tick) / TICK_RATE);
    lines.push(T.effect(e.source in TEXT.skills ? TEXT.skills[e.source as keyof typeof TEXT.skills] : TEXT.effects[e.source as keyof typeof TEXT.effects], left));
  }
  return lines;
}
