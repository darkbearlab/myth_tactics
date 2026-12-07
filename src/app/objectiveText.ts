import type { BattleView } from '../sim/battle';
import type { HeroId } from '../roster/data/heroes';
import type { ObjectiveDef } from '../sim/data/objectives';
import { SCRIPT_TEXT } from '../ui/scriptText';
import { TEXT } from '../ui/text';

const T = TEXT.objective;

/** 要保護的人：英雄寫稱號，其他用腳本的說法（SCRIPT_TEXT.labels），都沒有時寫代號 */
const protectNames = (labels: readonly string[]): string =>
  labels.map((l) => (l in TEXT.heroes ? TEXT.heroes[l as HeroId] : (SCRIPT_TEXT.labels[l] ?? l))).join('和');

/** 關卡說明使用的完整目標 */
export function objectiveText(def: ObjectiveDef): string {
  switch (def.type) {
    case 'capture':
      return T.capture(def.need, def.zones.length, def.holdSeconds);
    case 'defeat':
      return T.defeat(def.squads.length);
    case 'escape':
      return T.escape(def.minimum);
    case 'escort':
      return T.escort(def.need);
    case 'protect':
      return T.protect(protectNames(def.labels), def.need ?? null);
    case 'script':
      return SCRIPT_TEXT.objectives[def.id] ?? def.id;
  }
}

/** 戰鬥中每個目標的進度 */
export function objectiveProgress(view: BattleView): string[] {
  const alive = view.units.filter((u) => u.team === 'player').length;
  return view.objectives.map((o) => {
    const mark = o.done ? T.done : T.todo;
    switch (o.def.type) {
      case 'capture': {
        const active = o.zones.filter((p) => p > 0 && p < 1);
        const current = !o.done && active.length > 0 ? Math.floor(Math.max(...active) * 100) : null;
        return mark + T.captureProgress(o.zones.filter((p) => p >= 1).length, o.def.need, current);
      }
      case 'defeat':
        return mark + T.defeatProgress(o.targets.length);
      case 'escape':
        return mark + T.escapeProgress(o.inside, alive, o.def.minimum, o.blockers);
      case 'escort':
        return mark + T.escortProgress(o.inside, o.escorted, o.def.need);
      case 'protect':
        return T.todo + T.protectProgress(protectNames(o.def.labels), o.escorted, o.def.need ?? null);
      case 'script':
        return mark + (SCRIPT_TEXT.objectives[o.def.id] ?? o.def.id);
    }
  });
}

/** 已經揭露的次要任務（SPEC §22）：進行中、完成或失敗 */
export function questProgress(view: BattleView): string[] {
  const S = TEXT.script;
  return view.quests.flatMap((q) => {
    if (q.state === 'hidden') return [];
    const name = SCRIPT_TEXT.quests[q.def.id] ?? q.def.id;
    return [S.quest[q.state] + name + (q.def.gold > 0 ? S.gold(q.def.gold) : '')];
  });
}
