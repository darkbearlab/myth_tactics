/**
 * 大量隨機下令測試：npm run fuzz -- [幾個種子] [stance]。內容和固定測試相同，只是種子較多。
 * 加上 stance 時，每次移動前隨機改姿態，弓手打開游擊。
 */
import { runRandomOrders } from '../tests/randomOrders';

const SEEDS = Number(process.argv[2] ?? 100);
const STANCES = process.argv[3] === 'stance';
let orders = 0;
let unitOrders = 0;
let slowest = 0;
let unfinished = 0;
const counts: Record<string, number> = {};
const lines: string[] = [];
for (let seed = 1; seed <= SEEDS; seed++) {
  const r = runRandomOrders(seed, STANCES);
  orders += r.orders;
  unitOrders += r.unitOrders;
  slowest = Math.max(slowest, r.slowestSeconds);
  unfinished += r.unfinished.length;
  for (const h of r.halted) {
    const key = `${h.reason}${h.nearEnemy ? '（身邊有敵人）' : ''}`;
    counts[key] = (counts[key] ?? 0) + 1;
    lines.push(`種子 ${seed} 指令 ${h.order}：單位 ${h.unitId} ${key}，在 (${h.at})`);
  }
  for (const k of r.unfinished) lines.push(`種子 ${seed} 指令 ${k}：150 秒後仍未完成`);
}
console.log(`${SEEDS} 個種子、${orders} 個指令（合計 ${unitOrders} 人次）；碰撞規則全部通過`);
console.log(`停在途中：${JSON.stringify(counts)}；逾時：${unfinished}；最久：${slowest.toFixed(1)} 秒`);
for (const line of lines.slice(0, 30)) console.log('　' + line);
