import type { KnightQuestDef, QuestHint, QuestId, QuestStepDef, WorldNodeId } from './data/worldMap';
import { KNIGHT_QUESTS, WORLD_ROADS } from './data/worldMap';
import { hashRandom } from './hashRandom';

/**
 * 騎士的系列任務（SPEC §23.8）。純資料進、純資料出：同一個種子、同樣的選擇，
 * 每一步出現在同樣的地點和天數。所有騎士共用這套規則，差別只在 KNIGHT_QUESTS 的資料。
 */

/** open：還在進行；joined：全部完成，騎士加入；lost：錯過太多次，騎士永遠不會加入 */
export type QuestStatus = 'open' | 'joined' | 'lost';

export interface QuestState {
  /** 現在是第幾步（從 0 開始） */
  readonly step: number;
  readonly node: WorldNodeId;
  /** 第幾天開始開放（含） */
  readonly opens: number;
  /** 這一天起就算錯過 */
  readonly closes: number;
  /** 已經錯過幾次 */
  readonly misses: number;
  readonly status: QuestStatus;
  /** 玩家知不知道這一步在哪裡：第一步靠傳聞，之後騎士會說下次在哪裡會合 */
  readonly known: boolean;
  /** 這一步錯過後換過地點（介面說明用） */
  readonly moved: boolean;
}

export type QuestStates = Readonly<Record<QuestId, QuestState>>;

export const questDef = (id: QuestId): KnightQuestDef => KNIGHT_QUESTS.find((q) => q.id === id)!;

const neighbors = (id: WorldNodeId): WorldNodeId[] => WORLD_ROADS.filter((r) => r.a === id || r.b === id).map((r) => (r.a === id ? r.b : r.a));

/** 從 from 出發，reach 步以內的地點（不含 from） */
function within(from: WorldNodeId, reach: number): WorldNodeId[] {
  const seen = new Set<WorldNodeId>([from]);
  let edge = [from];
  for (let i = 0; i < reach; i++) {
    edge = edge.flatMap(neighbors).filter((id) => !seen.has(id));
    edge.forEach((id) => seen.add(id));
  }
  seen.delete(from);
  return [...seen];
}

/** 這一步怎麼讓玩家知道 */
export const hintOf = (def: KnightQuestDef, step: number): QuestHint => def.steps[step]?.hint ?? (step === 0 ? 'near' : 'told');

const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))]!;

/** 挑這一步的地點和天數：避開上一個地點，能的話也避開它的鄰居（地點不是順著路走下去的） */
function placeStep(
  seed: number,
  quest: number,
  stepIndex: number,
  step: QuestStepDef,
  avoid: WorldNodeId | null,
  from: number,
  delay: readonly [number, number],
  salt: number,
): Pick<QuestState, 'node' | 'opens' | 'closes'> {
  const near = avoid === null ? [] : [avoid, ...neighbors(avoid)];
  const close = avoid !== null && step.around !== undefined ? step.sites.filter((s) => within(avoid, step.around!).includes(s)) : [];
  const far = step.sites.filter((s) => !near.includes(s));
  const other = step.sites.filter((s) => s !== avoid);
  const pool = close.length > 0 ? close : far.length > 0 && step.around === undefined ? far : other.length > 0 ? other : step.sites;
  const node = pick(pool, hashRandom(seed, 200 + quest, stepIndex, salt, 1));
  const [lo, hi] = delay;
  const opens = from + lo + Math.floor(hashRandom(seed, 200 + quest, stepIndex, salt, 2) * (hi - lo + 1));
  return { node, opens, closes: opens + step.open };
}

/** 開局：每位騎士的第一步依種子放好 */
export function newQuests(seed: number, startDay: number): QuestStates {
  const out = {} as Record<QuestId, QuestState>;
  KNIGHT_QUESTS.forEach((def, i) => {
    const first = def.steps[0]!;
    out[def.id] = { step: 0, misses: 0, status: 'open', known: false, moved: false, ...placeStep(seed, i, 0, first, null, startDay, first.after, 0) };
  });
  return out;
}

/** 時間過去：錯過的步驟延後並換地點；錯過太多次，騎士就不會加入了 */
export function tickQuests(seed: number, day: number, quests: QuestStates): QuestStates {
  const out = { ...quests } as Record<QuestId, QuestState>;
  KNIGHT_QUESTS.forEach((def, i) => {
    let q = out[def.id];
    while (q.status === 'open' && day >= q.closes) {
      const misses = q.misses + 1;
      if (misses > def.patience || def.steps[q.step]!.lastChance) {
        q = { ...q, misses, status: 'lost' };
        break;
      }
      const placed = placeStep(seed, i, q.step, def.steps[q.step]!, q.node, q.closes, [def.retry, def.retry], misses);
      // 騎士親口說的會留下記號；靠傳聞的要重新打聽
      q = { ...q, ...placed, misses, moved: true, known: hintOf(def, q.step) === 'told' };
    }
    out[def.id] = q;
  });
  return out;
}

/** 聽到附近的消息：靠附近傳聞的步驟開放後，在附近就會知道 */
export function hearQuests(quests: QuestStates, near: ReadonlySet<WorldNodeId>, day: number): QuestStates {
  const out = { ...quests } as Record<QuestId, QuestState>;
  for (const def of KNIGHT_QUESTS) {
    const q = out[def.id];
    if (hintOf(def, q.step) === 'near' && q.status === 'open' && !q.known && near.has(q.node) && day >= q.opens) out[def.id] = { ...q, known: true };
  }
  return out;
}

/** 酒館裡還沒聽過的傳聞：靠城鎮傳聞的步驟開放後，任何收復的城鎮都聽得到 */
export function townNews(quests: QuestStates, day: number): QuestId[] {
  return KNIGHT_QUESTS.filter((def) => {
    const q = quests[def.id];
    return hintOf(def, q.step) === 'town' && q.status === 'open' && !q.known && day >= q.opens;
  }).map((def) => def.id);
}

/** 在酒館聽了傳聞 */
export function hearTown(quests: QuestStates, day: number): QuestStates {
  const out = { ...quests } as Record<QuestId, QuestState>;
  for (const id of townNews(quests, day)) out[id] = { ...out[id], known: true };
  return out;
}

/** 這個地點今天開放的步驟 */
export function questAt(quests: QuestStates, node: WorldNodeId, day: number): QuestId | null {
  for (const def of KNIGHT_QUESTS) {
    const q = quests[def.id];
    if (q.status === 'open' && q.node === node && day >= q.opens && day < q.closes) return def.id;
  }
  return null;
}

/** 這一步打贏了：放下一步，或全部完成讓騎士加入 */
export function completeStep(seed: number, day: number, quests: QuestStates, id: QuestId): QuestStates {
  const def = questDef(id);
  const i = KNIGHT_QUESTS.indexOf(def);
  const q = quests[id];
  const next = q.step + 1;
  if (next >= def.steps.length) return { ...quests, [id]: { ...q, step: next, status: 'joined' } };
  const step = def.steps[next]!;
  const placed = placeStep(seed, i, next, step, q.node, day, step.after, q.misses);
  return { ...quests, [id]: { ...q, ...placed, step: next, known: hintOf(def, next) === 'told', moved: false } };
}
