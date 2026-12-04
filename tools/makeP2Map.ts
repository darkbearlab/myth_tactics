/**
 * 產生 P2 技術測試地圖：npm run map:p2
 * 只用來測試陣型、尋路和碰撞，不是正式關卡。地圖先算好存成 JSON，執行遊戲時不再用公式計算。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Obstacle } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

const W = 96;
const H = 64;

/** 平滑的隆起（amp > 0）或凹陷（amp < 0） */
const bump = (x: number, y: number, cx: number, cy: number, rx: number, ry: number, amp: number): number =>
  amp * Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) / 2);

const heights: number[] = [];
for (let y = 0; y <= H; y++) {
  for (let x = 0; x <= W; x++) {
    const z =
      1.6 +
      0.35 * Math.sin(x * 0.19) * Math.cos(y * 0.23) +
      bump(x, y, 62, 40, 10, 9, 5.2) + // 大山丘
      bump(x, y, 26, 16, 5, 4.5, 3.4) + // 較陡的小丘
      bump(x, y, 30, 48, 14, 4, 2.4) + // 長條山脊
      bump(x, y, 78, 14, 9, 6, -1.2) + // 低地
      bump(x, y, 12, 34, 2.6, 2.6, 4.6); // 側面過陡、不能走的土丘
    heights.push(Math.round(Math.min(8, Math.max(0, z)) * 1000) / 1000);
  }
}

/** 中央圍牆的開口：3 m 窄口、7 m 開口、7 m 開口、3 m 窄口 */
const OPENINGS = [[8.5, 11.5], [20, 27], [37, 44], [52.5, 55.5]] as const;
const obstacles: Obstacle[] = [];
let from = 0;
for (const [a, b] of [...OPENINGS, [H, H] as const]) {
  obstacles.push({ x: 47, y: from, w: 1.5, h: a - from, bottom: 0, top: 6.5 });
  from = b;
}
// 岩石
obstacles.push(
  { x: 36, y: 31, w: 3, h: 2, bottom: 0, top: 4 },
  { x: 72, y: 24, w: 2, h: 4, bottom: 0, top: 4 },
  { x: 20, y: 30, w: 2.5, h: 2.5, bottom: 0, top: 3.6 },
);

const map = parseMap({ version: MAP_VERSION, id: 'p2-test', name: 'P2 陣型測試（不是正式關卡）', width: W, height: H, heights, obstacles, foliage: [], surfaces: [] });
const rows: string[] = [];
for (let y = 0; y <= H; y++) rows.push('    ' + map.heights.slice(y * (W + 1), (y + 1) * (W + 1)).join(', '));
const parts = [
  `  "version": ${map.version}`,
  `  "id": ${JSON.stringify(map.id)}`,
  `  "name": ${JSON.stringify(map.name)}`,
  `  "width": ${map.width}`,
  `  "height": ${map.height}`,
  `  "obstacles": [\n${map.obstacles.map((o) => `    ${JSON.stringify(o)}`).join(',\n')}\n  ]`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
const out = fileURLToPath(new URL('../src/sim/data/maps/p2-test.json', import.meta.url));
writeFileSync(out, `{\n${parts.join(',\n')}\n}\n`, 'utf8');
console.log(`已寫入 ${out}，高度 ${Math.min(...map.heights)}～${Math.max(...map.heights)} m，${map.obstacles.length} 個障礙物`);
