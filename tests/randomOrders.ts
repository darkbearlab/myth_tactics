import { createScenario } from '../src/app/p2Scenarios';
import type { Command } from '../src/sim/commands';
import { SHOOTER_PLACES } from '../src/sim/data/formations';
import { Rng } from '../src/sim/rng';
import { checkBodies } from './helpers';

const ORDERS = 8;
const FORMATIONS = ['line', 'loose', 'column'] as const;
/** 一個指令最多等多久；有時只等 4 秒，就在途中下新指令（拍） */
const FULL_WAIT = 150 * 30;
const SHORT_WAIT = 4 * 30;

export interface RandomReport {
  orders: number;
  unitOrders: number;
  slowestSeconds: number;
  /** 停在途中的人，以及身邊是否有敵人 */
  readonly halted: { order: number; unitId: number; reason: string; nearEnemy: boolean; at: string }[];
  /** 150 秒後還沒完成的指令 */
  readonly unfinished: number[];
}

/**
 * 隨機下令測試：24 人隨機分成一或兩隊，移動到隨機地點。
 * 每一拍都檢查碰撞規則；同一個種子的內容固定，可以重現問題。
 */
export function runRandomOrders(seed: number, stances = false): RandomReport {
  const { battle: b } = createScenario('practice', seed);
  const rng = new Rng(seed * 7919);
  // 姿態和游擊用另一個亂數，不改變原本的移動順序（SPEC §5.4）
  const stanceRng = new Rng(seed * 104729);
  const ids = b.units.filter((u) => u.team === 'player').map((u) => u.id);
  if (stances) b.enqueue({ type: 'setSkirmish', team: 'player', unitIds: ids, on: true });
  const report: RandomReport = { orders: 0, unitOrders: 0, slowestSeconds: 0, halted: [], unfinished: [] };
  for (let k = 0; k < ORDERS; k++) {
    const squads = rng.next() < 0.5 ? [ids] : [ids.filter((i) => i % 2 === 0), ids.filter((i) => i % 2 === 1)];
    for (const unitIds of squads) {
      let cmd: Command;
      do {
        const point = { x: rng.range(2, 94), y: rng.range(2, 62) };
        const formation = FORMATIONS[Math.floor(rng.next() * FORMATIONS.length)]!;
        const facing = rng.range(-3, 3);
        cmd = { type: 'move', team: 'player', unitIds, point, formation, facing, width: rng.next() < 0.5 ? null : rng.range(0, 15) };
        // 每隔一個指令帶前後排偏好（SPEC §6.1）；不使用亂數，原本的移動順序不變
        if (k % 2 === 1) cmd = { ...cmd, ranks: { reachBehind: true, shooters: SHOOTER_PLACES[k % 3]! } };
      } while (!b.preview(cmd).ok);
      if (stances) {
        const stance = (['aggressive', 'default', 'hold'] as const)[Math.floor(stanceRng.next() * 3)]!;
        b.enqueue({ type: 'setStance', team: 'player', unitIds, stance });
      }
      b.enqueue(cmd);
      report.orders++;
      report.unitOrders += unitIds.length;
    }
    const limit = rng.next() < 0.25 ? SHORT_WAIT : FULL_WAIT;
    const start = b.tick;
    do {
      for (const e of b.step()) {
        if (e.type !== 'unitHalted') continue;
        const { pos } = b.unit(e.unitId)!;
        const nearEnemy = b.units.some((o) => o.team === 'enemy' && Math.hypot(o.pos.x - pos.x, o.pos.y - pos.y) < 1.2);
        report.halted.push({ order: k, unitId: e.unitId, reason: e.reason, nearEnemy, at: `${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}` });
      }
      checkBodies(b);
    } while (b.groups.length > 0 && b.tick - start < limit);
    if (limit === SHORT_WAIT) continue;
    report.slowestSeconds = Math.max(report.slowestSeconds, (b.tick - start) / 30);
    if (b.groups.length > 0) report.unfinished.push(k);
  }
  return report;
}
