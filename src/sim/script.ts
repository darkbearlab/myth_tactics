import { TICK_RATE } from './constants';
import type { Action, BandRef, Condition, QuestDef, SpawnSetup, TriggerDef, Who } from './data/script';
import type { QuestState, SimEvent } from './events';
import type { ObjectView, WorldObjects } from './objects';
import type { StateHasher } from './stateHash';
import { distance } from './steering';
import type { UnitState, UnitView } from './unit';

/** 外部可讀的次要任務 */
export interface QuestView {
  readonly def: QuestDef;
  readonly state: QuestState;
}

interface QuestMut extends QuestView {
  state: QuestState;
}

/** 腳本需要的戰場資料和動作；改變戰場的事一律交給 battle 處理 */
export interface ScriptWorld {
  readonly tick: number;
  readonly active: readonly UnitState[];
  readonly objects: WorldObjects;
  /** 主要目標完成了沒有 */
  objectiveDone(index: number): boolean;
  /** 一群人（腳本生成的群或敵軍小隊）的單位；沒有這一群時是 null */
  groupUnits(id: string): readonly UnitView[] | null;
  /** 叫出一群人；位置被擋住時回傳 false，下一拍再試 */
  spawn(group: SpawnSetup): boolean;
  /** 把人加入某一組；回傳加入了幾個人 */
  joinBand(units: readonly UnitState[], band: BandRef): number;
  /** 腳本開關門 */
  setDoor(o: ObjectView, set: 'open' | 'close' | 'lock' | 'unlock'): void;
  /** 移除物件（障眼法的樹林） */
  remove(o: ObjectView): void;
  /** 以物件為中心恢復生命 */
  heal(o: ObjectView, radius: number, fraction: number, who: Who | undefined): void;
  /** 開始對話；已經有對話在進行時排在後面 */
  talk(id: string): void;
  /** 這段對話已經結束 */
  talked(id: string): boolean;
  /** 完成腳本目標 */
  objective(id: string): void;
  emit(e: SimEvent): void;
}

/** 這個人符不符合篩選條件；隊伍沒有填時是我方 */
export function matches(u: UnitView, who: Who | undefined): boolean {
  if (u.team !== (who?.team ?? 'player')) return false;
  if (!who) return true;
  if (who.kinds && !who.kinds.includes(u.def.kind)) return false;
  if (who.labels && (u.label === null || !who.labels.includes(u.label))) return false;
  if (who.captain !== undefined && u.captain !== who.captain) return false;
  return true;
}

/**
 * 關卡腳本（SPEC §22）：依清單順序檢查次要任務和觸發器，條件成立就依序執行動作。
 * 只看戰場的狀態和這一拍發生的互動，不用亂數，所以結果固定。
 */
export class Script {
  readonly quests: readonly QuestMut[];
  private readonly triggers: readonly TriggerDef[];
  private readonly spawns: ReadonlyMap<string, SpawnSetup>;
  private readonly fired = new Set<string>();
  /** 進入區域的觸發器：上一拍在區域裡的人 */
  private readonly inside = new Map<string, Set<number>>();
  /** 已經叫出、還在等位置的群 */
  private waiting: string[] = [];
  private readonly arrived = new Set<string>();
  /** 這一拍完成的互動；檢查完就清掉 */
  private interacted: { readonly unit: UnitState; readonly object: string }[] = [];
  /** 條件已經成立、等時間到才執行的觸發器 */
  private later: { readonly trigger: string; readonly at: number }[] = [];

  constructor(quests: readonly QuestDef[], triggers: readonly TriggerDef[], spawns: readonly SpawnSetup[]) {
    this.quests = quests.map((def) => ({ def, state: def.hidden ? 'hidden' : 'active' }));
    this.triggers = triggers;
    this.spawns = new Map(spawns.map((s) => [s.id, s]));
  }

  /** 這群人已經叫出來了 */
  spawned(group: string): boolean {
    return this.arrived.has(group);
  }

  /** battle 在互動完成時呼叫 */
  noteInteract(unit: UnitState, object: string): void {
    this.interacted.push({ unit, object });
  }

  update(w: ScriptWorld): void {
    this.retrySpawns(w);
    for (const q of this.quests) {
      if ((q.state === 'active' || q.state === 'hidden') && q.def.when && this.holds(w, q.def.when, null)) this.setQuest(w, q.def.id, 'done');
    }
    // 延後的觸發器時間到了就執行
    const due = this.later.filter((l) => l.at <= w.tick);
    this.later = this.later.filter((l) => l.at > w.tick);
    for (const l of due) this.fire(w, this.triggers.find((t) => t.id === l.trigger)!);
    for (const t of this.triggers) {
      if (this.fired.has(t.id) && !t.repeat) continue;
      if (this.later.some((l) => l.trigger === t.id)) continue;
      if (!this.holds(w, t.when, t)) continue;
      if (t.delay) this.later.push({ trigger: t.id, at: w.tick + Math.max(1, Math.round(t.delay * TICK_RATE)) });
      else this.fire(w, t);
    }
    this.interacted = [];
  }

  private fire(w: ScriptWorld, t: TriggerDef): void {
    this.fired.add(t.id);
    w.emit({ type: 'triggerFired', trigger: t.id });
    for (const a of t.do) this.run(w, a);
  }

  private holds(w: ScriptWorld, c: Condition, t: TriggerDef | null): boolean {
    switch (c.on) {
      case 'start':
        return true;
      case 'time':
        return w.tick >= Math.round(c.seconds * TICK_RATE);
      case 'enter': {
        const now = w.active.filter((u) => !u.routed && matches(u, c.who) && distance(u.pos, c.area.center) <= c.area.radius);
        const need = c.count ?? 1;
        // 可以重複的觸發器：有新的人進去，而且人數夠才觸發
        if (t?.repeat) {
          // 同一個觸發器可能有幾個區域條件，用區域中心分開記
          const key = `${t.id}@${c.area.center.x},${c.area.center.y}`;
          const before = this.inside.get(key) ?? new Set<number>();
          this.inside.set(key, new Set(now.map((u) => u.id)));
          return now.length >= need && now.some((u) => !before.has(u.id));
        }
        return now.length >= need;
      }
      case 'interact':
        return this.interacted.some((i) => i.object === c.object && matches(i.unit, c.who));
      case 'door':
        return w.objects.find(c.object)?.door?.state === c.state;
      case 'quest':
        return this.quests.find((q) => q.def.id === c.quest)?.state === c.state;
      case 'objective':
        return w.objectiveDone(c.index);
      case 'defeated': {
        const units = w.groupUnits(c.group);
        if (!units || units.length === 0) return false;
        // 腳本的群要先叫出來；全部陣亡才算
        if (this.spawns.has(c.group) && !this.arrived.has(c.group)) return false;
        return units.every((u) => u.status === 'dead');
      }
      case 'hurt':
        return w.active.some((u) => matches(u, c.who) && u.hp < u.def.maxHp * c.below);
      case 'fired':
        return this.fired.has(c.trigger);
      case 'talked':
        return w.talked(c.talk);
      case 'every': {
        const period = Math.max(1, Math.round(c.seconds * TICK_RATE));
        return w.tick > 0 && w.tick % period === 0;
      }
      // 每一項都要檢查（不提早結束），進入區域的紀錄才會每拍更新
      case 'any':
        return c.of.map((x) => this.holds(w, x, t)).some(Boolean);
      case 'all':
        return c.of.map((x) => this.holds(w, x, t)).every(Boolean);
    }
  }

  private run(w: ScriptWorld, a: Action): void {
    switch (a.do) {
      case 'spawn': {
        const g = this.spawns.get(a.group);
        if (!g || this.arrived.has(g.id) || this.waiting.includes(g.id)) return;
        if (w.spawn(g)) this.arrived.add(g.id);
        else this.waiting.push(g.id);
        return;
      }
      case 'joinBand': {
        const units = this.unitsOf(w, a.group);
        if (units.length > 0) w.joinBand(units, a.band);
        return;
      }
      case 'door': {
        const o = w.objects.find(a.object);
        if (o?.door) w.setDoor(o, a.set);
        return;
      }
      case 'enable': {
        const o = w.objects.find(a.object);
        if (o) o.enabled = a.on;
        return;
      }
      case 'quest':
        this.setQuest(w, a.quest, a.set === 'reveal' ? 'active' : a.set === 'done' ? 'done' : 'failed');
        return;
      case 'say':
        w.emit({ type: 'scriptSay', line: a.line });
        return;
      case 'remove': {
        const o = w.objects.find(a.object);
        if (o) w.remove(o);
        return;
      }
      case 'heal': {
        const o = w.objects.find(a.object);
        if (o) w.heal(o, a.radius, a.fraction, a.who);
        return;
      }
      case 'talk':
        w.talk(a.talk);
        return;
      case 'objective':
        w.objective(a.id);
        return;
    }
  }

  /** 群的編號，或有這個腳本名稱、還在場的人 */
  private unitsOf(w: ScriptWorld, group: string): UnitState[] {
    const g = this.spawns.get(group);
    if (g) return w.active.filter((u) => g.unitIds.includes(u.id));
    return w.active.filter((u) => u.label === group);
  }

  /** 揭露只對還沒揭露的任務有效；完成和失敗之後不再改變 */
  private setQuest(w: ScriptWorld, id: string, state: QuestState): void {
    const q = this.quests.find((x) => x.def.id === id);
    if (!q || q.state === 'done' || q.state === 'failed') return;
    if (state === 'active' && q.state !== 'hidden') return;
    q.state = state;
    w.emit({ type: 'questChanged', quest: id, state });
  }

  private retrySpawns(w: ScriptWorld): void {
    if (this.waiting.length === 0) return;
    this.waiting = this.waiting.filter((id) => {
      if (!w.spawn(this.spawns.get(id)!)) return true;
      this.arrived.add(id);
      return false;
    });
  }

  hashInto(h: StateHasher): void {
    for (const q of this.quests) h.str(q.def.id).str(q.state);
    h.num(this.fired.size);
    for (const id of this.fired) h.str(id);
    h.num(this.arrived.size);
    for (const id of this.arrived) h.str(id);
    for (const id of this.waiting) h.str(id);
    h.num(this.later.length);
    for (const l of this.later) h.str(l.trigger).num(l.at);
    for (const [id, set] of this.inside) {
      h.str(id).num(set.size);
      for (const u of set) h.num(u);
    }
  }
}
