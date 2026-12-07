import type { BattleView } from '../src/sim/battle';
import type { Command } from '../src/sim/commands';
import type { Vec2 } from '../src/sim/math';
import { distance } from '../src/sim/steering';
import type { UnitView } from '../src/sim/unit';

/**
 * 自動對戰使用的簡單玩家，只會讀取公開狀態和送出一般指令。
 * rush：一路攻向目標；careful：先集中處理附近警戒中的敵人，等部隊不再交戰後才前進；
 * hold：附近有警戒中的敵人時原地堅守，讓弓手先射、等敵人衝進陣線，沒有威脅後才前進。
 */
export type PilotStyle = 'rush' | 'careful' | 'hold';

/** 每隔幾拍決定一次 */
const INTERVAL = 30;
/** careful 先處理這個距離內警戒中的敵人（公尺） */
const DANGER = 40;

function center(units: readonly UnitView[]): Vec2 {
  const sum = units.reduce((s, u) => ({ x: s.x + u.pos.x, y: s.y + u.pos.y }), { x: 0, y: 0 });
  return { x: sum.x / units.length, y: sum.y / units.length };
}

/** 下一個要前往的位置；escape 代表可以直接撤離 */
function nextGoal(view: BattleView, from: Vec2): { point: Vec2; escape: boolean } | null {
  const o = view.objectives.find((x) => !x.done && x.def.type !== 'protect');
  if (!o) return null;
  const nearest = (list: readonly Vec2[]): Vec2 | undefined => [...list].sort((a, b) => distance(a, from) - distance(b, from))[0];
  switch (o.def.type) {
    case 'capture': {
      const point = nearest(o.def.zones.filter((_, i) => o.zones[i]! < 1).map((z) => z.center));
      return point ? { point, escape: false } : null;
    }
    case 'defeat': {
      const point = nearest(o.targets.flatMap((id) => view.unit(id)?.pos ?? []));
      return point ? { point, escape: false } : null;
    }
    case 'escape': {
      const { zone, clear } = o.def;
      // 出口附近還有敵人時，要先打倒他們
      const blocker = nearest(view.units.filter((u) => u.team === 'enemy' && distance(u.pos, zone.center) <= clear).map((u) => u.pos));
      return blocker ? { point: blocker, escape: false } : { point: zone.center, escape: true };
    }
    // 護送：帶著平民走到區域
    case 'escort':
      return { point: o.def.zone.center, escape: false };
    // 腳本目標沒有固定的地點；保護不會完成
    case 'script':
    case 'protect':
      return null;
  }
}

export class Autopilot {
  private goal: Vec2 | null = null;
  private holding = false;

  constructor(private readonly style: PilotStyle) {}

  commands(view: BattleView): Command[] {
    if (view.tick % INTERVAL !== 0) return [];
    const mine = view.units.filter((u) => u.team === 'player');
    if (mine.length === 0) return [];
    const unitIds = mine.map((u) => u.id);
    const at = center(mine);
    const threats = view.units.filter(
      (u) => u.team === 'enemy' && view.awareness(u.id)?.alerted === true && mine.some((m) => distance(m.pos, u.pos) <= DANGER),
    );
    const threat = threats.sort((a, b) => distance(a.pos, at) - distance(b.pos, at))[0];
    if (this.style === 'hold') {
      if (threat) {
        if (this.holding) return [];
        this.holding = true;
        this.goal = null;
        return [{ type: 'hold', team: 'player', unitIds }];
      }
      // 姿態不會因為移動而改變，所以危險過去後先改回預設（SPEC §5.4）
      if (this.holding) {
        this.holding = false;
        return [{ type: 'setStance', team: 'player', unitIds, stance: 'default' }];
      }
    }
    const next = this.style === 'careful' && threat ? { point: threat.pos, escape: false } : nextGoal(view, at);
    if (!next) return [];
    const { point, escape } = next;
    const busy = mine.some((u) => u.groupId !== null || u.foe !== null || u.action !== null);
    if (busy && this.goal && distance(this.goal, point) < 6) return [];
    if (distance(at, point) < 3 && !escape) return [];
    this.goal = point;
    // 撤離區夠大，用縱深較深的陣型才不會有人站到外面
    return [{ type: escape && !threat ? 'move' : 'attackMove', team: 'player', unitIds, point, facing: null, formation: 'line', width: 8 }];
  }
}
