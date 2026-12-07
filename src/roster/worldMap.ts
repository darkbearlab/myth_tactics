import type { UnitKind } from '../sim/data/units';
import type { HeroId } from './data/heroes';
import type { ChainDef, ChainId, CompanionOffer, Difficulty, EventDef, RoadDef, StoryId, TownDef, TownId, WorldNodeDef, WorldNodeId } from './data/worldMap';
import { CHAINS, SPECIAL_CAPS, STORIES, TOWNS, WORLD_COMPANIONS, WORLD_NODES, WORLD_RULES, WORLD_ROADS } from './data/worldMap';
import type { QuestId } from './data/worldMap';
import { hashRandom } from './hashRandom';
import type { QuestStates, QuestWorld } from './knightQuests';
import { completeStep, hearQuests, hearTown, newQuests, questAt, roadQuests, tickQuests, townNews } from './knightQuests';

export { hashRandom };

/**
 * 世界地圖原型的規則（SPEC §23）。純資料進、純資料出，不用瀏覽器 API，也不用 Math.random：
 * 同一個種子、同樣的選擇，得到同樣的地點、時限、霧和遭遇戰。
 */

/** 一串事件現在的階段 */
export type ChainPhase = 'hidden' | 'active' | 'late' | 'done';

/** 玩家完成一串事件的結果 */
export type ChainOutcome = 'won' | 'lateWon' | 'lateSeen';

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
  /** 收復了的城鎮（SPEC §23.7）；不在表裡就是陷落 */
  readonly retaken: Readonly<Partial<Record<TownId, true>>>;
  /** 花名聲打通的路 */
  readonly opened: Readonly<Record<string, true>>;
  /** 花名聲整修的路，少走幾天 */
  readonly improved: Readonly<Record<string, number>>;
  /** 整場戰役已經買了幾個特殊兵種（有上限，死了也不會補回來） */
  readonly hired: Readonly<Partial<Record<UnitKind, number>>>;
  /** 已經加入的隨行人員 */
  readonly recruited: readonly HeroId[];
  /** 每位隨行人員在哪座城鎮（開局依種子決定） */
  readonly companionAt: Readonly<Partial<Record<HeroId, TownId>>>;
  /** 幫過幾次平民（結局用） */
  readonly helped: number;
  /** 騎士的系列任務（SPEC §23.8） */
  readonly quests: QuestStates;
}

export const roadKey = (r: RoadDef): string => `${r.a}-${r.b}`;

const NODES = new Map<WorldNodeId, WorldNodeDef>(WORLD_NODES.map((n) => [n.id, n]));
export const nodeDef = (id: WorldNodeId): WorldNodeDef => NODES.get(id)!;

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
  return listen({
    seed,
    day: WORLD_RULES.startDay,
    at: WORLD_RULES.start,
    traveled: {},
    placed,
    outcomes: {},
    rumors: {},
    retaken: {},
    opened: {},
    improved: {},
    hired: {},
    recruited: [],
    companionAt: Object.fromEntries(WORLD_COMPANIONS.map((c, i) => [c.hero, pick(c.towns, hashRandom(seed, 100 + i))])),
    helped: 0,
    quests: newQuests(seed, WORLD_RULES.startDay),
  });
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

/** 這條路現在要走幾天：基本天數減掉整修，在霧裡再加上霧的天數 */
export const roadDays = (w: WorldState, r: RoadDef): number => baseDays(w, r) + (fogged(w, r) ? WORLD_RULES.fogDays : 0);

export const baseDays = (w: WorldState, r: RoadDef): number => Math.max(WORLD_RULES.roadWork.minDays, r.days - (w.improved[roadKey(r)] ?? 0));

/** 為什麼不能走；可以走時是 null。要名聲的路要先花名聲打通 */
export function blockedReason(w: WorldState, r: RoadDef): 'fogHeart' | 'renown' | 'over' | null {
  if (nodeDef(r.a).blocked || nodeDef(r.b).blocked) return 'fogHeart';
  if (r.renown && !w.opened[roadKey(r)]) return 'renown';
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

/** 走進地點時會發生的事；沒有事時是 null */
export interface WorldHappening {
  readonly chain: ChainId;
  readonly late: boolean;
  readonly event: EventDef;
}

export function happeningAt(w: WorldState, node: WorldNodeId): WorldHappening | null {
  for (const c of CHAINS) {
    if (w.placed[c.id].node !== node) continue;
    const ph = phase(w, c.id);
    if (ph === 'active') return { chain: c.id, late: false, event: c.main };
    if (ph === 'late' && c.late) return { chain: c.id, late: true, event: c.late };
  }
  return null;
}

/** 從 from 出發，reach 步以內的地點（霧不管路能不能走） */
function within(from: WorldNodeId, reach: number): Set<WorldNodeId> {
  const seen = new Set<WorldNodeId>([from]);
  let edge = [from];
  for (let i = 0; i < reach; i++) {
    edge = edge.flatMap((id) => roadsAt(id).map((r) => otherEnd(r, id))).filter((id) => !seen.has(id));
    edge.forEach((id) => seen.add(id));
  }
  return seen;
}

/** 傳聞：在某地點時，會聽到這個地點和相鄰地點的事（SPEC §23.3：消息是模糊的，而且會過時）；買情報可以聽得更遠 */
function listen(w: WorldState, reach = 1): WorldState {
  const near = within(w.at, reach);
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
  return { ...w, rumors, quests: hearQuests(w.quests, near, w.day) };
}

/** 路上遇到的事：敵對的遭遇戰、平民的故事，或路上遇到的騎士（SPEC §23.8） */
export type Encounter =
  | { readonly day: number; readonly kind: 'hostile' }
  | { readonly day: number; readonly kind: 'story'; readonly story: StoryId; readonly difficulty: Difficulty; readonly battle: boolean }
  | { readonly day: number; readonly kind: 'quest'; readonly quest: QuestId };

/** 出發前就決定的事：要走幾天、路上第幾天遇到什麼（沒有是 null） */
export interface Trip {
  readonly road: RoadDef;
  readonly from: WorldNodeId;
  readonly to: WorldNodeId;
  readonly days: number;
  readonly encounter: Encounter | null;
}

export function planTrip(w: WorldState, to: WorldNodeId): Trip | null {
  const road = roadBetween(w.at, to);
  if (!road || blockedReason(w, road) !== null) return null;
  const days = roadDays(w, road);
  const fog = fogged(w, road);
  const E = WORLD_RULES.encounter;
  const hostile = fog ? E.hostile.fog : E.hostile.clear;
  const story = fog ? E.story.fog : E.story.clear;
  const roadIndex = WORLD_ROADS.indexOf(road);
  for (let i = 0; i < days; i++) {
    const r = hashRandom(w.seed, w.day + i, roadIndex, 7);
    if (r < hostile) return { road, from: w.at, to, days, encounter: { day: i + 1, kind: 'hostile' } };
    if (r < hostile + story) {
      // 路上的騎士和平民的故事同一個池子；走的路靠近他時優先遇到
      const knights = roadQuests(w.quests, w.day + i, [road.a, road.b]);
      if (knights.near.length > 0) return { road, from: w.at, to, days, encounter: { day: i + 1, kind: 'quest', quest: knights.near[0]! } };
      const at = Math.floor(hashRandom(w.seed, w.day + i, roadIndex, 8) * (STORIES.length + knights.far.length));
      if (at >= STORIES.length) return { road, from: w.at, to, days, encounter: { day: i + 1, kind: 'quest', quest: knights.far[Math.min(knights.far.length - 1, at - STORIES.length)]! } };
      const s = STORIES[at]!;
      return { road, from: w.at, to, days, encounter: { day: i + 1, kind: 'story', story: s.id, difficulty: s.difficulty, battle: s.battle } };
    }
  }
  return { road, from: w.at, to, days, encounter: null };
}

/** 走完這一趟：時間推進、路上的霧散開、聽新的傳聞 */
export function arrive(w: WorldState, trip: Trip): WorldState {
  const day = w.day + trip.days;
  return listen({ ...w, day, at: trip.to, traveled: { ...w.traveled, [roadKey(trip.road)]: day }, quests: tickQuests(w.seed, day, w.quests, questWorld(w)) });
}

/** 路上的遭遇戰打輸：退回出發的地方，花掉的天數不會回來 */
export function retreat(w: WorldState, trip: Trip): WorldState {
  const day = w.day + (trip.encounter?.day ?? trip.days);
  return listen({ ...w, day, at: trip.from, traveled: { ...w.traveled, [roadKey(trip.road)]: day }, quests: tickQuests(w.seed, day, w.quests, questWorld(w)) });
}

/** 一串事件有了結果 */
export function resolve(w: WorldState, chain: ChainId, late: boolean, won: boolean): WorldState {
  const outcome: ChainOutcome = late ? (won ? 'lateWon' : 'lateSeen') : 'won';
  return listen({ ...w, outcomes: { ...w.outcomes, [chain]: outcome } });
}

// ───────────── 城鎮、名聲和情報（SPEC §23.7） ─────────────

export const townDef = (id: WorldNodeId): TownDef | undefined => TOWNS.find((t) => t.id === id);

export const isRetaken = (w: WorldState, id: TownId): boolean => w.retaken[id] === true;

export function retake(w: WorldState, id: TownId): WorldState {
  const next = { ...w, retaken: { ...w.retaken, [id]: true as const } };
  return { ...next, quests: tickQuests(w.seed, w.day, w.quests, questWorld(next)) };
}

/** 幫了一次平民 */
export const helped = (w: WorldState): WorldState => ({ ...w, helped: w.helped + 1 });

/** 打通要名聲的路；名聲由呼叫端扣 */
export function openRoad(w: WorldState, r: RoadDef): WorldState {
  return { ...w, opened: { ...w.opened, [roadKey(r)]: true } };
}

/** 還能不能整修：已經是最少天數就不行 */
export const canImprove = (w: WorldState, r: RoadDef): boolean => baseDays(w, r) > WORLD_RULES.roadWork.minDays;

export function improveRoad(w: WorldState, r: RoadDef): WorldState {
  const key = roadKey(r);
  return { ...w, improved: { ...w.improved, [key]: (w.improved[key] ?? 0) + WORLD_RULES.roadWork.days } };
}

/** 這個特殊兵種整場戰役還能買幾個 */
export const specialLeft = (w: WorldState, kind: UnitKind): number => Math.max(0, (SPECIAL_CAPS[kind] ?? 0) - (w.hired[kind] ?? 0));

export function hireSpecial(w: WorldState, kind: UnitKind): WorldState {
  return { ...w, hired: { ...w.hired, [kind]: (w.hired[kind] ?? 0) + 1 } };
}

export const hasRecruited = (w: WorldState, hero: HeroId): boolean => w.recruited.includes(hero);

/** 這座城鎮可以請到的隨行人員 */
export const companionsAt = (w: WorldState, town: TownId): CompanionOffer[] => WORLD_COMPANIONS.filter((c) => w.companionAt[c.hero] === town);

export function recruitCompanion(w: WorldState, hero: HeroId): WorldState {
  return { ...w, recruited: [...w.recruited, hero] };
}

/** 買情報：這一次聽得到更遠的消息 */
export const buyIntel = (w: WorldState): WorldState => listen(w, WORLD_RULES.intel.reach);

// ───────────── 騎士的系列任務（SPEC §23.8） ─────────────

/** 系列任務要看的世界狀況：收復的城鎮照收復的順序 */
const questWorld = (w: WorldState): QuestWorld => ({ retaken: Object.keys(w.retaken) as TownId[] });

/** 在原地等幾天（例如等騎士約好的那一天） */
export function wait(w: WorldState, days: number): WorldState {
  const day = w.day + days;
  return listen({ ...w, day, quests: tickQuests(w.seed, day, w.quests, questWorld(w)) });
}

/** 這裡今天有沒有騎士在等 */
export const questHere = (w: WorldState): QuestId | null => questAt(w.quests, w.at, w.day);

/** 和騎士一起打贏了這一步 */
export const finishQuestStep = (w: WorldState, id: QuestId): WorldState => listen({ ...w, quests: completeStep(w.seed, w.day, w.quests, id, questWorld(w)) });

/** 酒館裡有沒有還沒聽過的傳聞（進城的按鈕畫紅點） */
export const tavernNews = (w: WorldState): QuestId[] => townNews(w.quests, w.day);

/** 在收復的城鎮聽酒館的傳聞 */
export function hearTavern(w: WorldState): WorldState {
  if (!w.retaken[w.at as TownId]) return w;
  return { ...w, quests: hearTown(w.quests, w.day) };
}
