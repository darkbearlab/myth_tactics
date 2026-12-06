import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Foliage, Obstacle } from '../sim/terrain/mapData';
import type { SurfaceMap } from '../sim/terrain/surface';
import { GROUND_LOOK } from './viewConfig';

/**
 * 地面外觀的預先計算（只影響畫面）：
 * - paint：地表顏色（sRGB）和覆蓋程度，邊緣柔化，取代原本每 1 m 一個顏色點的鋸齒邊緣；
 * - detail：R 是水邊的濕泥，G 是水面反光，B 是沼澤（積水小塊），A 是環境遮蔽（1 是完全不遮）。
 * 兩張圖的每個像素是 GROUND_LOOK.texel 公尺，第 0 列在南邊（y 小的一邊）。
 */
export interface GroundBake {
  readonly cols: number;
  readonly rows: number;
  readonly paint: Uint8Array;
  readonly detail: Uint8Array;
}

/** 把 0xRRGGBB 拆成三個 0～255 的值 */
const rgb = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** 可分離的方塊模糊，跑兩次接近高斯模糊；邊界用最近的像素 */
export function blur(src: Float32Array, cols: number, rows: number, radius: number, passes = 2): Float32Array {
  if (radius <= 0) return src.slice();
  let a = src.slice();
  let b = new Float32Array(a.length);
  const size = radius * 2 + 1;
  for (let p = 0; p < passes; p++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += a[r * cols + Math.min(cols - 1, Math.max(0, c + k))]!;
        b[r * cols + c] = sum / size;
      }
    }
    [a, b] = [b, a];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += a[Math.min(rows - 1, Math.max(0, r + k)) * cols + c]!;
        b[r * cols + c] = sum / size;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** 八個方向的水平角，加上樹冠和矮樹叢底下的陰暗，得到每 1 m 的環境遮蔽 */
function ambientOcclusion(terrain: TerrainQuery, obstacles: readonly Obstacle[], foliage: readonly Foliage[]): { cols: number; rows: number; ao: Float32Array } {
  const L = GROUND_LOOK.ao;
  const cols = Math.ceil(terrain.width);
  const rows = Math.ceil(terrain.height);
  // 地形加上障礙物頂部的高度
  const top = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) top[r * cols + c] = terrain.heightAt(Math.min(c + 0.5, terrain.width), Math.min(r + 0.5, terrain.height));
  for (const o of obstacles) {
    for (let r = Math.max(0, Math.floor(o.y)); r < Math.min(rows, Math.ceil(o.y + o.h)); r++) {
      for (let c = Math.max(0, Math.floor(o.x)); c < Math.min(cols, Math.ceil(o.x + o.w)); c++) top[r * cols + c] = Math.max(top[r * cols + c]!, o.top);
    }
  }
  const ao = new Float32Array(cols * rows);
  const dirs = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const h0 = terrain.heightAt(Math.min(c + 0.5, terrain.width), Math.min(r + 0.5, terrain.height));
      let shade = 0;
      for (const [dx, dy] of dirs) {
        let best = 0;
        for (const d of L.steps) {
          const cc = Math.round(c + dx * d);
          const rr = Math.round(r + dy * d);
          if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) continue;
          best = Math.max(best, (top[rr * cols + cc]! - h0) / d);
        }
        // 水平角的正弦：0 是完全開闊，越接近 1 越被擋住
        shade += best / Math.hypot(1, best);
      }
      ao[r * cols + c] = 1 - L.strength * (shade / dirs.length);
    }
  }
  for (const f of foliage) {
    const under = (f.kind === 'trees' ? L.trees : L.bushes) * f.density;
    for (let r = Math.max(0, Math.floor(f.y - f.r)); r < Math.min(rows, Math.ceil(f.y + f.r)); r++) {
      for (let c = Math.max(0, Math.floor(f.x - f.r)); c < Math.min(cols, Math.ceil(f.x + f.r)); c++) {
        const d = Math.hypot(c + 0.5 - f.x, r + 0.5 - f.y) / f.r;
        if (d < 1) ao[r * cols + c]! *= 1 - under * (1 - d * d);
      }
    }
  }
  return { cols, rows, ao: blur(ao, cols, rows, 1) };
}

/** 以格子中心為取樣點的雙線性內插；x、y 以格子為單位 */
function bilinear(g: { cols: number; rows: number; ao: Float32Array }, x: number, y: number): number {
  const cx = Math.max(0, Math.min(g.cols - 1, x));
  const cy = Math.max(0, Math.min(g.rows - 1, y));
  const c0 = Math.floor(cx);
  const r0 = Math.floor(cy);
  const c1 = Math.min(g.cols - 1, c0 + 1);
  const r1 = Math.min(g.rows - 1, r0 + 1);
  const fx = cx - c0;
  const fy = cy - r0;
  const at = (c: number, r: number): number => g.ao[r * g.cols + c]!;
  return (at(c0, r0) * (1 - fx) + at(c1, r0) * fx) * (1 - fy) + (at(c0, r1) * (1 - fx) + at(c1, r1) * fx) * fy;
}

export function bakeGround(terrain: TerrainQuery, surface: SurfaceMap | null, obstacles: readonly Obstacle[], foliage: readonly Foliage[]): GroundBake {
  const L = GROUND_LOOK;
  const cols = Math.ceil(terrain.width / L.texel);
  const rows = Math.ceil(terrain.height / L.texel);
  const n = cols * rows;
  const color = [new Float32Array(n), new Float32Array(n), new Float32Array(n)] as const;
  const cover = new Float32Array(n);
  const water = new Float32Array(n);
  const sheen = new Float32Array(n);
  const swamp = new Float32Array(n);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      // 橋面另外畫，這裡畫橋下的地表
      const s = surface?.lookAt((c + 0.5) * L.texel, (r + 0.5) * L.texel, true);
      if (!s) continue;
      const hex = s.look === 'rubble' ? L.colors.rubble : s.kind === 'deep' ? L.colors.deep : s.look === 'river' ? (s.kind === 'shallows' ? L.colors.riverShallows : L.colors.river) : s.kind === 'shallows' ? L.colors.swampShallows : L.colors.swamp;
      const [cr, cg, cb] = rgb(hex);
      color[0][i] = cr;
      color[1][i] = cg;
      color[2][i] = cb;
      cover[i] = 1;
      // 瓦礫是乾的：沒有水面反光，也沒有外圍的濕泥
      if (s.look === 'rubble') continue;
      water[i] = 1;
      if (s.look === 'river') sheen[i] = s.kind === 'shallows' ? L.shallowsSheen : 1;
      else swamp[i] = 1;
    }
  }
  // 顏色只在有地表的地方有意義；先乘上覆蓋程度再模糊，邊緣才不會混到黑色
  const edge = Math.round(L.edgeBlur / L.texel);
  const soft = blur(cover, cols, rows, edge);
  const paint = new Uint8Array(n * 4);
  const blurred = color.map((ch) => blur(ch, cols, rows, edge));
  for (let i = 0; i < n; i++) {
    const k = soft[i]!;
    for (let ch = 0; ch < 3; ch++) paint[i * 4 + ch] = k > 1e-3 ? Math.min(255, Math.round(blurred[ch]![i]! / k)) : 0;
    paint[i * 4 + 3] = Math.round(k * 255);
  }

  const wet = blur(water, cols, rows, Math.round(L.wetRing / L.texel));
  const shine = blur(sheen, cols, rows, edge);
  const mud = blur(swamp, cols, rows, edge);
  const occlusion = ambientOcclusion(terrain, obstacles, foliage);
  const detail = new Uint8Array(n * 4);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      // 濕泥只畫在水面外圍；水面內的覆蓋程度接近 1
      detail[i * 4] = Math.round(Math.min(1, wet[i]! * 2) * 255);
      detail[i * 4 + 1] = Math.round(shine[i]! * 255);
      detail[i * 4 + 2] = Math.round(mud[i]! * 255);
      detail[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, bilinear(occlusion, (c + 0.5) * L.texel - 0.5, (r + 0.5) * L.texel - 0.5))) * 255);
    }
  }
  return { cols, rows, paint, detail };
}
