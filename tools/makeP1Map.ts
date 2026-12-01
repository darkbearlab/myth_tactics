/**
 * 產生 P1 技術測試地形：npm run map:p1
 * 只用來測試高度和畫面，不是正式關卡。地形先算好存成 JSON，執行遊戲時不再用公式計算。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
      bump(x, y, 78, 14, 9, 6, -1.2); // 低地
    heights.push(Math.round(Math.min(8, Math.max(0, z)) * 1000) / 1000);
  }
}

const map = parseMap({ version: MAP_VERSION, id: 'p1-slope-test', name: 'P1 坡地測試（不是正式關卡）', width: W, height: H, heights });
const rows: string[] = [];
for (let y = 0; y <= H; y++) rows.push('    ' + map.heights.slice(y * (W + 1), (y + 1) * (W + 1)).join(', '));
const head = [
  `  "version": ${map.version}`,
  `  "id": ${JSON.stringify(map.id)}`,
  `  "name": ${JSON.stringify(map.name)}`,
  `  "width": ${map.width}`,
  `  "height": ${map.height}`,
  `  "heights": [\n${rows.join(',\n')}\n  ]`,
];
const out = fileURLToPath(new URL('../src/sim/data/maps/p1-slope-test.json', import.meta.url));
writeFileSync(out, `{\n${head.join(',\n')}\n}\n`, 'utf8');
console.log(`已寫入 ${out}，高度 ${Math.min(...map.heights)}～${Math.max(...map.heights)} m`);
