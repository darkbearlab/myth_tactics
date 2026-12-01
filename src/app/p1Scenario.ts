import type { BattleView } from '../sim/battle';
import { Battle } from '../sim/battle';
import type { Command } from '../sim/commands';
import { P1_MOVER } from '../sim/data/movement';
import rawMap from '../sim/data/maps/p1-slope-test.json';
import type { Vec2 } from '../sim/math';
import { Rng } from '../sim/rng';
import { Heightfield } from '../sim/terrain/heightfield';
import { parseMap } from '../sim/terrain/mapData';
import type { UnitSpawn } from '../sim/unit';

/** P1 技術測試：四群色塊，共 100 個，在坡地上來回走。這不是遊戲內容。 */
const GROUP_SIDE = 5;
export const P1_GROUP_SIZE = GROUP_SIDE * GROUP_SIDE;
const SPACING = 1.6;
/** 初始位置的隨機偏移（公尺）：不同種子會有不同的起始狀態 */
const JITTER = 0.25;
/** 離目的地剩下這麼近時就前往下一點，讓所有人一直移動 */
const NEXT_POINT_DISTANCE = 1;

/** 每群來回的路線，會經過山丘、小丘、山脊和低地 */
const ROUTES: readonly (readonly [Vec2, Vec2])[] = [
  [{ x: 10, y: 10 }, { x: 86, y: 54 }],
  [{ x: 10, y: 54 }, { x: 86, y: 10 }],
  [{ x: 10, y: 24 }, { x: 86, y: 40 }],
  [{ x: 10, y: 44 }, { x: 86, y: 24 }],
];

export function createP1Battle(seed: number): Battle {
  const rng = new Rng(seed);
  const spawns: UnitSpawn[] = [];
  ROUTES.forEach(([start], g) => {
    for (let i = 0; i < P1_GROUP_SIZE; i++) {
      const col = (i % GROUP_SIDE) - (GROUP_SIDE - 1) / 2;
      const row = Math.floor(i / GROUP_SIDE) - (GROUP_SIDE - 1) / 2;
      spawns.push({
        id: g * P1_GROUP_SIZE + i + 1,
        pos: {
          x: start.x + col * SPACING + rng.range(-JITTER, JITTER),
          y: start.y + row * SPACING + rng.range(-JITTER, JITTER),
        },
        facing: 0,
        def: P1_MOVER,
      });
    }
  });
  return new Battle({ seed, terrain: new Heightfield(parseMap(rawMap)), spawns });
}

/** 自動巡走：每拍前呼叫一次，某一群快到時就下令前往另一端。只讀取狀態，只產生 Command。 */
export class P1Patrol {
  private readonly nextEnd = ROUTES.map(() => 1);

  commands(view: BattleView): Command[] {
    const out: Command[] = [];
    ROUTES.forEach((route, g) => {
      const members = view.units.slice(g * P1_GROUP_SIZE, (g + 1) * P1_GROUP_SIZE);
      const leader = members[0];
      if (!leader) return;
      const { goal, pos } = leader;
      if (goal && Math.hypot(goal.x - pos.x, goal.y - pos.y) > NEXT_POINT_DISTANCE) return;
      const end = this.nextEnd[g]!;
      this.nextEnd[g] = 1 - end;
      out.push({ type: 'move', unitIds: members.map((u) => u.id), point: route[end]! });
    });
    return out;
  }
}
