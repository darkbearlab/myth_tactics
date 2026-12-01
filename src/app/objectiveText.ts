import type { BattleView } from '../sim/battle';
import type { ObjectiveDef } from '../sim/data/objectives';
import { TEXT } from '../ui/text';

const T = TEXT.objective;

/** 關卡說明使用的完整目標 */
export function objectiveText(def: ObjectiveDef): string {
  switch (def.type) {
    case 'capture':
      return T.capture(def.need, def.zones.length, def.holdSeconds);
    case 'defeat':
      return T.defeat(def.squads.length);
    case 'escape':
      return T.escape(def.minimum);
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
    }
  });
}
