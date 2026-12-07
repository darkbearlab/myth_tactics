import type { ChainDef, ChainId, EventDef, RoadDef, WorldNodeDef, WorldNodeId } from './data/worldMap';
import { CHAINS, WORLD_NODES, WORLD_RULES, WORLD_ROADS } from './data/worldMap';

/**
 * 世界地圖原型的規則（SPEC §23）。純資料進、純資料出，不用瀏覽器 API，也不用 Math.random：
 * 同一個種子、同樣的選擇，得到同樣的地點、時限、霧和遭遇戰。
 */

/** 一串事件現在的階段 */
export type ChainPhase = 'hidden' | 'active' | 'late' | 'done';

/** 玩家完成一串事件的結果 */
export type ChainOutcome = 'won' | 'lateWon' | 'lateSeen';

/** 老騎士怎麼了：決定屠宰場的事件會不會被蓋掉 */
export type ElderFate = 'unknown' | 'withUs' | 'dead';

export interface Rumor {
  /** 第幾天聽到的 */
  readonly day: number;
  /** 聽到時的狀況（可能已經過時） */
  readonly news: 'early' | 'urgent' | 'late' | 'done';
}

export interface WorldState {
  readonly seed: number;
  readonly day: number;
  readonly at: WorldNodeId;
  /** 每條路最後一次走過是第幾天；沒走過不在表裡 */
  readonly traveled: Readonly<Record<string, number>>;
  /** 每串事件放在哪個地點、什麼時候開始和失效（開局依種子決定） */
  readonly placed: Readonly<Record<ChainId, { readonly node: WorldNodeId; readonly appear: number; readonly expire: number | null }>>;
  readonly outcomes: Readonly<Partial<Record<ChainId, ChainOutcome>>>;
  readonly rumors: Readonly<Partial<Record<ChainId, Rumor>>>;
}

export const roadKey = (r: RoadDef): string => `${r.a}-${r.b}`;

const NODES = new Map<WorldNodeId, WorldNodeDef>(WORLD_NODES.map((n) => [n.id, n]));
export const nodeDef = (id: WorldNodeId): WorldNodeDef => NODES.get(id)!;

/** 用整數算出 [0, 1) 的亂數；同樣的輸入永遠同樣的結果 */
export function hashRandom(...parts: readonly number[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) {
    h = Math.imul(h ^ (p | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296;
}

const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))]!;

/** 開新的一輪：依種子把事件放到合適的地點，時限前後移動幾天 */
export function newWorld(seed: number): WorldState {
  const placed = {} as Record<ChainId, { node: WorldNodeId; appear: number; expire: number | null }>;
  CHAINS.forEach((c, i) => {
    const sites = WORLD_NODES.filter((n) => n.tags?.includes(c.site)).map((n) => n.id);
    const shift = (salt: number): number => Math.floor(hashRandom(seed, i, salt) * (2 * c.jitter + 1)) - c.jitter;
    placed[c.id] = {
      node: pick(sites, hashRandom(seed, i, 1)),
      appear: Math.max(WORLD_RULES.startDay, c.appear + shift(2)),
      expire: c.expire === null ? null : c.expire + shift(3),
    };
  });
  return listen({ seed, day: WORLD_RULES.startDay, at: WORLD_RULES.start, traveled: {}, placed, outcomes: {}, rumors: {} });
}

export const roadsAt = (id: WorldNodeId): RoadDef[] => WORLD_ROADS.filter((r) => r.a === id || r.b === id);
export const otherEnd = (r: RoadDef, id: WorldNodeId): WorldNodeId => (r.a === id ? r.b : r.a);

export function roadBetween(a: WorldNodeId, b: WorldNodeId): RoadDef | undefined {
  return WORLD_ROADS.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

/** 每個地點離霧心幾步（只走能走的路以外也算，霧不管路能不能走） */
const HOPS: ReadonlyMap<WorldNodeId, number> = (() => {
  const hops = new Map<WorldNodeId, number>();
  const queue = WORLD_NODES.filter((n) => n.blocked).map((n) => n.id);
  for (const id of queue) hops.set(id, 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    for (const r of roadsAt(id)) {
      const o = otherEnd(r, id);
      if (!hops.has(o)) {
        hops.set(o, hops.get(id)! + 1);
        queue.push(o);
      }
    }
  }
  return hops;
})();

/** 一條路散開霧後，過幾天會被霧蓋回：離霧心越近越快，越到後面越快 */
export function refogAfter(r: RoadDef, day: number): number {
  const R = WORLD_RULES.refog;
  const hop = Math.min(HOPS.get(r.a) ?? 9, HOPS.get(r.b) ?? 9);
  return Math.max(R.minDays, R.base + R.perHop * hop - Math.floor(day / R.shrinkEvery));
}

/** 這條路現在在不在霧裡：沒走過，或走過但太久沒人走 */
export function fogged(w: WorldState, r: RoadDef): boolean {
  const last = w.traveled[roadKey(r)];
  return last === undefined || w.day - last > refogAfter(r, w.day);
}

export const roadDays = (w: WorldState, r: RoadDef): number => r.days + (fogged(w, r) ? WORLD_RULES.fogDays : 0);

/** 為什麼不能走；可以走時是 null */
export function blockedReason(w: WorldState, r: RoadDef, renown: number): 'fogHeart' | 'renown' | 'over' | null {
  if (nodeDef(r.a).blocked || nodeDef(r.b).blocked) return 'fogHeart';
  if ((r.renown ?? 0) > renown) return 'renown';
  if (ended(w)) return 'over';
  return null;
}

export const ended = (w: WorldState): boolean => w.day > WORLD_RULES.lastDay;

export function chainDef(id: ChainId): ChainDef {
  return CHAINS.find((c) => c.id === id)!;
}

export function phase(w: WorldState, id: ChainId, day = w.day): ChainPhase {
  if (w.outcomes[id]) return 'done';
  const p = w.placed[id];
  if (day < p.appear) return 'hidden';
  if (p.expire !== null && day >= p.expire) return 'late';
  return 'active';
}

/** 老騎士怎麼了 */
export function elderFate(w: WorldState): ElderFate {
  const o = w.outcomes.manor;
  if (o === 'won') return 'withUs';
  if (o === 'lateWon' || o === 'lateSeen' || phase(w, 'manor') === 'late') return 'dead';
  return 'unknown';
}

/** 走進地點時會發生的事；沒有事時是 null */
export interface WorldHappening {
  readonly chain: ChainId;
  readonly late: boolean;
  readonly event: EventDef;
  /** 被別串的結果蓋掉時，改成哪個版本（介面依這個換文字） */
  readonly variant: 'plain' | 'withFather' | 'fatherDead';
}

export function happeningAt(w: WorldState, node: WorldNodeId): WorldHappening | null {
  for (const c of CHAINS) {
    if (w.placed[c.id].node !== node) continue;
    const ph = phase(w, c.id);
    if (ph === 'active') {
      const fate = c.id === 'butcher' ? elderFate(w) : 'unknown';
      return { chain: c.id, late: false, event: c.main, variant: fate === 'withUs' ? 'withFather' : fate === 'dead' ? 'fatherDead' : 'plain' };
    }
    if (ph === 'late' && c.late) return { chain: c.id, late: true, event: c.late, variant: 'plain' };
  }
  return null;
}

/** 傳聞：在某地點時，會聽到這個地點和相鄰地點的事（SPEC §23.3：消息是模糊的，而且會過時） */
function listen(w: WorldState): WorldState {
  const near = new Set<WorldNodeId>([w.at, ...roadsAt(w.at).map((r) => otherEnd(r, w.at))]);
  const rumors = { ...w.rumors };
  for (const c of CHAINS) {
    if (!near.has(w.placed[c.id].node)) continue;
    const ph = phase(w, c.id);
    if (ph === 'hidden') continue;
    const p = w.placed[c.id];
    const news: Rumor['news'] =
      ph === 'done' ? 'done' : ph === 'late' ? 'late' : p.expire !== null && p.expire - w.day <= WORLD_RULES.urgentDays ? 'urgent' : 'early';
    rumors[c.id] = { day: w.day, news };
  }
  return { ...w, rumors };
}

/** 出發前就決定的事：要走幾天、路上第幾天遇到遭遇戰（沒有是 null） */
export interface Trip {
  readonly road: RoadDef;
  readonly from: WorldNodeId;
  readonly to: WorldNodeId;
  readonly days: number;
  readonly encounterDay: number | null;
}

export function planTrip(w: WorldState, to: WorldNodeId, renown: number): Trip | null {
  const road = roadBetween(w.at, to);
  if (!road || blockedReason(w, road, renown) !== null) return null;
  const days = roadDays(w, road);
  const chance = fogged(w, road) ? WORLD_RULES.encounter.fog : WORLD_RULES.encounter.clear;
  const roadIndex = WORLD_ROADS.indexOf(road);
  let encounterDay: number | null = null;
  for (let i = 0; i < days && encounterDay === null; i++) {
    if (hashRandom(w.seed, w.day + i, roadIndex, 7) < chance) encounterDay = i + 1;
  }
  return { road, from: w.at, to, days, encounterDay };
}

/** 走完這一趟：時間推進、路上的霧散開、聽新的傳聞 */
export function arrive(w: WorldState, trip: Trip): WorldState {
  const day = w.day + trip.days;
  return listen({ ...w, day, at: trip.to, traveled: { ...w.traveled, [roadKey(trip.road)]: day } });
}

/** 路上的遭遇戰打輸：退回出發的地方，花掉的天數不會回來 */
export function retreat(w: WorldState, trip: Trip): WorldState {
  const day = w.day + (trip.encounterDay ?? trip.days);
  return listen({ ...w, day, at: trip.from, traveled: { ...w.traveled, [roadKey(trip.road)]: day } });
}

/** 一串事件有了結果 */
export function resolve(w: WorldState, chain: ChainId, late: boolean, won: boolean): WorldState {
  const outcome: ChainOutcome = late ? (won ? 'lateWon' : 'lateSeen') : 'won';
  return listen({ ...w, outcomes: { ...w.outcomes, [chain]: outcome } });
}
