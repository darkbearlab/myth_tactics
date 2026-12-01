/**
 * 產生五個關卡的地形：npm run map:levels
 * 地形先算好存成 JSON，執行遊戲時不再用公式計算。兵力和任務在 src/sim/data/levels.ts。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MapData, Obstacle } from '../src/sim/terrain/mapData';
import { MAP_VERSION, parseMap } from '../src/sim/terrain/mapData';

const W = 96;
const H = 64;
type Height = (x: number, y: number) => number;

/** 平滑的隆起（amp > 0）或凹陷（amp < 0） */
const bump = (x: number, y: number, cx: number, cy: number, rx: number, ry: number, amp: number): number =>
  amp * Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) / 2);

/** 地面的細微起伏；每關使用不同的相位 */
const ripple = (x: number, y: number, phase: number): number => 0.3 * Math.sin(x * 0.17 + phase) * Math.cos(y * 0.21 - phase);

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

const rock = (x: number, y: number, w: number, h: number, top = 5): Obstacle => ({ x, y, w, h, bottom: 0, top });

function make(id: string, name: string, z: Height, obstacles: readonly Obstacle[]): MapData {
  const heights: number[] = [];
  for (let y = 0; y <= H; y++) {
    for (let x = 0; x <= W; x++) heights.push(Math.round(Math.min(8, Math.max(0, z(x, y))) * 1000) / 1000);
  }
  return parseMap({ version: MAP_VERSION, id, name, width: W, height: H, heights, obstacles });
}

/** 頂部平坦的台地：西側的邊坡很窄所以很陡，其他方向是緩坡 */
function plateau(x: number, y: number): number {
  const dx = x - 60;
  const dy = y - 32;
  const r = Math.sqrt((dx / 1.15) ** 2 + dy ** 2);
  const west = smooth((-dx / Math.max(r, 1e-6) - 0.35) / 0.35);
  const edge = 14 - 10.5 * west;
  return 5.2 * smooth(1 - (r - 8) / edge);
}

const levels: MapData[] = [
  make(
    'level-1',
    '緩坡',
    (x, y) => 1.4 + ripple(x, y, 0.4) + bump(x, y, 58, 34, 6, 14, 2.8) + bump(x, y, 30, 12, 8, 6, 1.6) + bump(x, y, 34, 54, 10, 5, 1.8),
    [rock(40, 40, 3, 2, 3.4), rock(44, 20, 2, 3, 3.4), rock(74, 46, 3, 3, 4)],
  ),
  make(
    'level-2',
    '岩壁窄口',
    (x, y) => 1.4 + ripple(x, y, 1.7) + bump(x, y, 66, 38, 7, 6, 3.8) + bump(x, y, 26, 10, 9, 5, 2.2) + bump(x, y, 30, 56, 8, 4, 1.4),
    // 岩壁的開口：南側 22～26（4 m）和北側 46～52（6 m）
    [rock(44, 0, 5, 22, 7), rock(44, 26, 5, 20, 7), rock(44, 52, 5, 12, 7), rock(30, 34, 3, 3, 3.6), rock(70, 14, 3, 2, 3.4)],
  ),
  make(
    'level-3',
    '陡坡台地',
    (x, y) => 1.2 + ripple(x, y, 2.6) + plateau(x, y) + bump(x, y, 24, 50, 7, 5, 1.8) + bump(x, y, 26, 14, 8, 5, 1.6),
    [rock(34, 24, 2, 4, 3.4), rock(34, 38, 3, 2, 3.4), rock(84, 20, 3, 3, 4)],
  ),
  make(
    'level-4',
    '圓丘防守',
    (x, y) =>
      1.2 + ripple(x, y, 3.3) + bump(x, y, 48, 32, 9, 9, 4.6) + bump(x, y, 18, 12, 8, 6, 2) + bump(x, y, 80, 50, 8, 5, 2) + bump(x, y, 20, 52, 7, 5, 1.6),
    [rock(28, 38, 2, 4, 3.4), rock(64, 22, 4, 2, 3.4), rock(60, 46, 2, 2, 3.4), rock(34, 18, 3, 2, 3.4)],
  ),
  make(
    'level-5',
    '山口',
    (x, y) =>
      1.4 +
      ripple(x, y, 4.1) +
      bump(x, y, 55, 37, 7.5, 6.5, 4.8) +
      bump(x, y, 62, 21, 11, 3, 3.2) + // 山丘和南側窄路之間的山脊，會擋住直射
      bump(x, y, 24, 16, 6, 5, 2) +
      bump(x, y, 80, 46, 7, 5, 2),
    // 岩壁的開口：南側 10～13（3 m）、中央 30～46（16 m）、北側 56～64（8 m）
    [rock(38, 0, 2, 10, 7), rock(38, 13, 2, 17, 7), rock(38, 46, 2, 10, 7), rock(66, 50, 4, 2, 4), rock(26, 42, 3, 2, 3.6), rock(74, 30, 2, 4, 4)],
  ),
];

for (const map of levels) {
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
  writeFileSync(fileURLToPath(new URL(`../src/sim/data/maps/${map.id}.json`, import.meta.url)), `{\n${parts.join(',\n')}\n}\n`, 'utf8');
  console.log(`${map.id} ${map.name}：高度 ${Math.min(...map.heights)}～${Math.max(...map.heights)} m，${map.obstacles.length} 個障礙物`);
}
