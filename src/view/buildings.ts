import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshLambertMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Obstacle, ObstacleKind, Scenery } from '../sim/terrain/mapData';
import { chamferBox } from './chamfer';
import { applySurface, setSurface, SURFACE_KIND } from './surfaces';
import type { SurfaceKind } from './surfaces';
import { BUILDING } from './viewConfig';

/**
 * 城鎮建築的方塊造型（SPEC §3.9）。只是外觀：碰撞和視線仍然是地圖上的長方體，
 * 所以屋頂、牆垛和角塔可以超出長方體一點，但人站的地方不會被蓋住。
 * 造型參考 12～13 世紀英格蘭和諾曼第的實物：
 * - 石屋：林肯的 Jew's House 一類的兩層石造民宅，一樓小門、二樓小窗，石板瓦的雙斜屋頂；
 * - 木屋：木骨架加灰泥填牆、茅草頂，屋頂比石屋陡；
 * - 城牆：牆頂兩側有牆垛，牆腳往外斜；
 * - 塔和城堡主塔：諾曼式方形主塔（例如羅徹斯特、倫敦白塔），平頂、四周牆垛、牆面有扶壁柱、四角有高起的角塔。
 * 全部合成一個網格、顏色存在頂點上，整座城只要一次繪製。
 */

/** 這些種類用這裡的造型；其他（岩石、小屋、矮牆）沿用 worldMeshes 的畫法 */
export const BUILDING_KINDS: ReadonlySet<ObstacleKind> = new Set(['house', 'timber', 'ruin', 'tower', 'cityWall', 'keep', 'barricade', 'palisade', 'fence']);

const C = BUILDING.colors;

/** 每種顏色的材質紋理（SPEC §10.5）：石頭類是石塊、屋頂是石板瓦或茅草、木頭類是木紋 */
const K = SURFACE_KIND;
const SURFACE_OF = new Map<number, SurfaceKind>([
  [C.stone, K.masonry], [C.quoin, K.masonry], [C.plinth, K.masonry], [C.ruin, K.masonry], [C.soot, K.masonry],
  [C.wallStone, K.masonry], [C.wallDark, K.masonry],
  [C.slate, K.slate], [C.ridge, K.slate],
  [C.thatch, K.thatch], [C.thatchRidge, K.thatch],
  [C.plaster, K.plaster],
  [C.beam, K.wood], [C.door, K.wood], [C.charred, K.wood], [C.cart, K.wood], [C.wheel, K.wood], [C.barrel, K.wood],
  [C.log, K.wood], [C.logTop, K.wood], [C.wattle, K.wood], [C.post, K.wood],
  [C.bank, K.earth],
]);

/** 收集零件；座標是 Three.js 的（x 往東、y 往上、z 往南），位置是方塊中心 */
class Parts {
  readonly list: BufferGeometry[] = [];
  private readonly m = new Matrix4();
  private readonly c = new Color();
  /** 目前在畫哪一棟建築（導角的亂數用） */
  salt = 0;

  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, turnX = 0, turnZ = 0): void {
    if (sx <= 0 || sy <= 0 || sz <= 0) return;
    // 每個角切掉的大小不同（SPEC §10.5）；同一棟建築每次都一樣
    const k = this.list.length;
    const salt = this.salt;
    const E = BUILDING.bevel;
    const g = chamferBox(sx, sy, sz, (c, a) => E.min + (E.max - E.min) * hash(salt, k, c * 3 + a), E.frac);
    if (turnX) g.applyMatrix4(this.m.makeRotationX(turnX));
    if (turnZ) g.applyMatrix4(this.m.makeRotationZ(turnZ));
    g.applyMatrix4(this.m.makeTranslation(x, y, z));
    this.push(g, color);
  }

  /** 三角柱（山牆）：底寬 span、高 rise，沿 x 方向長 length；底邊中心在 (x, y, z) */
  gable(x: number, y: number, z: number, length: number, span: number, rise: number, color: number): void {
    const a = -length / 2;
    const b = length / 2;
    const s = span / 2;
    // 兩個三角形端面、兩個斜面、一個底面
    const tri = [
      [a, 0, s], [a, rise, 0], [a, 0, -s],
      [b, 0, -s], [b, rise, 0], [b, 0, s],
      [a, 0, s], [b, 0, s], [b, rise, 0], [a, 0, s], [b, rise, 0], [a, rise, 0],
      [a, 0, -s], [a, rise, 0], [b, rise, 0], [a, 0, -s], [b, rise, 0], [b, 0, -s],
      [a, 0, -s], [b, 0, -s], [b, 0, s], [a, 0, -s], [b, 0, s], [a, 0, s],
    ];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(tri.flat()), 3));
    g.computeVertexNormals();
    g.applyMatrix4(this.m.makeTranslation(x, y, z));
    this.push(g, color);
  }

  private push(g: BufferGeometry, color: number): void {
    this.c.set(color);
    const n = g.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([this.c.r, this.c.g, this.c.b], i * 3);
    g.setAttribute('color', new BufferAttribute(colors, 3));
    setSurface(g, SURFACE_OF.get(color) ?? SURFACE_KIND.plain);
    this.list.push(g);
  }

  /** 把目前收集的零件繞 y 轉 90 度再移到 (x, y, z)，從 from 開始算 */
  place(from: number, x: number, y: number, z: number, turn: boolean): void {
    const m = new Matrix4().makeTranslation(x, y, z);
    if (turn) m.multiply(new Matrix4().makeRotationY(Math.PI / 2));
    for (let i = from; i < this.list.length; i++) this.list[i]!.applyMatrix4(m);
  }
}

/** 由位置決定的 0～1 亂數：同一張地圖每次長得一樣，不用到 Math.random */
function hash(a: number, b: number, k: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** 沿一條邊排牆垛：長 length 的邊，牆垛寬 B.merlon，中間留缺口 */
function merlons(length: number, place: (along: number, width: number) => void): void {
  const M = BUILDING.merlon;
  const count = Math.max(1, Math.round((length + M.gap) / (M.width + M.gap)));
  const step = length / count;
  for (let i = 0; i < count; i++) place(-length / 2 + step * (i + 0.5), Math.min(M.width, step * 0.62));
}

/** 四周一圈牆垛：長 L（沿 x）、寬 D（沿 z）的頂面，牆垛底在 y */
function parapet(p: Parts, L: number, D: number, y: number, color: number): void {
  const M = BUILDING.merlon;
  const t = M.thick;
  merlons(L, (a, w) => {
    p.box(a, y + M.height / 2, D / 2 - t / 2, w, M.height, t, color);
    p.box(a, y + M.height / 2, -D / 2 + t / 2, w, M.height, t, color);
  });
  merlons(D - 2 * t, (a, w) => {
    p.box(L / 2 - t / 2, y + M.height / 2, a, t, M.height, w, color);
    p.box(-L / 2 + t / 2, y + M.height / 2, a, t, M.height, w, color);
  });
}

/** 雙斜屋頂：屋脊沿 x，簷口高 eaves、屋脊再高 rise；屋頂往外伸出 over */
function pitchedRoof(p: Parts, L: number, D: number, eaves: number, rise: number, over: number, wall: number, roof: number, ridge: number): void {
  p.gable(0, eaves, 0, L, D, rise, wall);
  const run = D / 2 + over;
  const slope = Math.atan2(rise, D / 2);
  const T = BUILDING.roofThick;
  const len = run / Math.cos(slope);
  for (const side of [1, -1]) {
    // 屋面板從屋脊往簷口斜下去
    const zc = side * (run / 2);
    const yc = eaves + rise - (run / 2) * Math.tan(slope) + T / 2;
    p.box(0, yc, zc, L + over * 2, T, len, roof, side * slope);
  }
  p.box(0, eaves + rise + T * 0.6, 0, L + over * 2 + 0.1, T * 1.2, T * 1.4, ridge);
}

/** 一面牆上的一排小窗：牆面在 z = face（正負代表朝向） */
function windows(p: Parts, L: number, face: number, y: number, w: number, h: number, spacing: number, color: number): void {
  const n = Math.max(1, Math.floor(L / spacing));
  const step = L / n;
  const out = Math.sign(face) * 0.03;
  for (let i = 0; i < n; i++) p.box(-L / 2 + step * (i + 0.5), y, face + out, w, h, 0.12, color);
}

function house(p: Parts, L: number, D: number, H: number): void {
  const B = BUILDING.house;
  const rise = Math.min(D * B.pitch, H * 0.45);
  const eaves = H - rise;
  p.box(0, eaves / 2, 0, L, eaves, D, C.stone);
  // 牆腳和兩層之間的腰線
  p.box(0, 0.25, 0, L + 0.16, 0.5, D + 0.16, C.plinth);
  p.box(0, eaves * 0.5, 0, L + 0.08, 0.16, D + 0.08, C.quoin);
  // 四角的轉角石
  for (const sx of [1, -1]) for (const sz of [1, -1]) p.box((sx * L) / 2, eaves / 2, (sz * D) / 2, 0.36, eaves, 0.36, C.quoin);
  windows(p, L, D / 2, eaves * 0.72, 0.5, 0.75, 2.4, C.opening);
  windows(p, L, -D / 2, eaves * 0.72, 0.5, 0.75, 2.4, C.opening);
  // 門在南面，偏一邊
  p.box(-L * 0.2, 1.05, D / 2 + 0.03, 1.1, 2.1, 0.12, C.door);
  pitchedRoof(p, L, D, eaves, rise, B.over, C.stone, C.slate, C.ridge);
}

function timber(p: Parts, L: number, D: number, H: number): void {
  const B = BUILDING.timber;
  const rise = Math.min(D * B.pitch, H * 0.55);
  const eaves = H - rise;
  p.box(0, eaves / 2, 0, L, eaves, D, C.plaster);
  p.box(0, 0.2, 0, L + 0.12, 0.4, D + 0.12, C.plinth);
  // 木骨架：柱子、腰梁、簷梁和斜撐，稍微凸出牆面
  const post = 0.2;
  const cols = Math.max(2, Math.round(L / B.postSpacing) + 1);
  for (let i = 0; i < cols; i++) {
    const x = -L / 2 + (L * i) / (cols - 1);
    for (const sz of [1, -1]) p.box(x, eaves / 2, (sz * D) / 2, post, eaves, 0.1 + post, C.beam);
  }
  const rows = Math.max(2, Math.round(D / B.postSpacing) + 1);
  for (let i = 0; i < rows; i++) {
    const z = -D / 2 + (D * i) / (rows - 1);
    for (const sx of [1, -1]) p.box((sx * L) / 2, eaves / 2, z, 0.1 + post, eaves, post, C.beam);
  }
  for (const y of [eaves * 0.48, eaves - 0.1]) {
    for (const sz of [1, -1]) p.box(0, y, (sz * D) / 2, L + 0.1, 0.18, 0.14 + post / 2, C.beam);
    for (const sx of [1, -1]) p.box((sx * L) / 2, y, 0, 0.14 + post / 2, 0.18, D + 0.1, C.beam);
  }
  // 一樓的斜撐：每隔一格一根
  const bay = L / (cols - 1);
  const lower = eaves * 0.48;
  const brace = Math.atan2(lower, bay);
  for (let i = 0; i < cols - 1; i += 2) {
    const x = -L / 2 + bay * (i + 0.5);
    for (const sz of [1, -1]) p.box(x, lower / 2, (sz * D) / 2, Math.hypot(bay, lower) * 0.9, 0.14, 0.14 + post / 2, C.beam, 0, sz * brace);
  }
  windows(p, L, D / 2, eaves * 0.74, 0.55, 0.6, 2.6, C.opening);
  p.box(L * 0.18, 1, D / 2 + 0.06, 1, 2, 0.12, C.door);
  pitchedRoof(p, L, D, eaves, rise, B.over, C.plaster, C.thatch, C.thatchRidge);
}

/** 燒毀的殘牆：頂部參差不齊，越上面越黑；長一點的牆上架著燒焦的梁 */
function ruin(p: Parts, L: number, D: number, H: number, seedX: number, seedY: number): void {
  const B = BUILDING.ruin;
  const n = Math.max(1, Math.round(L / B.chunk));
  const step = L / n;
  for (let i = 0; i < n; i++) {
    const h = H * (B.minHeight + (1 - B.minHeight) * hash(seedX, seedY, i));
    const x = -L / 2 + step * (i + 0.5);
    const soot = Math.min(B.soot, h * 0.5);
    p.box(x, (h - soot) / 2, 0, step + 0.01, h - soot, D, C.ruin);
    p.box(x, h - soot / 2, 0, step + 0.01, soot, D, C.soot);
  }
  p.box(0, 0.2, 0, L + 0.1, 0.4, D + 0.1, C.plinth);
  if (L > B.beamFrom) {
    const tilt = (hash(seedY, seedX, 9) - 0.5) * 0.5;
    p.box((hash(seedX, seedY, 7) - 0.5) * L * 0.5, H * 0.75, 0, 0.26, 0.26, D + 2.4, C.charred, tilt, 0);
  }
}

/** 城牆：牆腳往外斜、牆頂兩側有牆垛 */
function cityWall(p: Parts, L: number, D: number, H: number): void {
  const M = BUILDING.merlon;
  const body = H - M.height;
  p.box(0, body / 2, 0, L, body, D, C.wallStone);
  p.box(0, 0.7, 0, L, 1.4, D + 0.5, C.wallDark);
  p.box(0, body - 0.15, 0, L, 0.3, D + 0.16, C.wallDark);
  const t = M.thick;
  merlons(L, (a, w) => {
    p.box(a, body + M.height / 2, D / 2 - t / 2, w, M.height, t, C.wallStone);
    p.box(a, body + M.height / 2, -D / 2 + t / 2, w, M.height, t, C.wallStone);
  });
}

/** 箭孔：四面各一排 */
function slits(p: Parts, L: number, D: number, ys: readonly number[]): void {
  for (const y of ys) {
    p.box(0, y, D / 2 + 0.03, 0.16, 1.1, 0.1, C.opening);
    p.box(0, y, -D / 2 - 0.03, 0.16, 1.1, 0.1, C.opening);
    p.box(L / 2 + 0.03, y, 0, 0.1, 1.1, 0.16, C.opening);
    p.box(-L / 2 - 0.03, y, 0, 0.1, 1.1, 0.16, C.opening);
  }
}

function tower(p: Parts, L: number, D: number, H: number): void {
  const M = BUILDING.merlon;
  const body = H - M.height;
  p.box(0, body / 2, 0, L, body, D, C.wallStone);
  p.box(0, 0.8, 0, L + 0.5, 1.6, D + 0.5, C.wallDark);
  // 牆頂外挑一圈，牆垛立在上面
  const band = 0.24;
  p.box(0, body - 0.2, 0, L + band * 2, 0.4, D + band * 2, C.wallDark);
  parapet(p, L + band * 2, D + band * 2, body, C.wallStone);
  slits(p, L, D, [body * 0.45, body * 0.75]);
}

function keep(p: Parts, L: number, D: number, H: number): void {
  const M = BUILDING.merlon;
  const B = BUILDING.keep;
  const body = H - M.height;
  p.box(0, body / 2, 0, L, body, D, C.wallStone);
  p.box(0, B.plinth / 2, 0, L + 1, B.plinth, D + 1, C.wallDark);
  // 扶壁柱：四角和每面中間
  const o = B.buttress;
  for (const x of [-L / 2, 0, L / 2]) for (const sz of [1, -1]) p.box(x, body / 2, (sz * D) / 2, B.buttressWidth, body, o * 2, C.quoin);
  for (const z of [-D / 2, 0, D / 2]) for (const sx of [1, -1]) p.box((sx * L) / 2, body / 2, z, o * 2, body, B.buttressWidth, C.quoin);
  // 腰線
  p.box(0, body * 0.38, 0, L + 0.12, 0.25, D + 0.12, C.wallDark);
  parapet(p, L, D, body, C.wallStone);
  // 角塔高出牆頂
  const t = B.turret;
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const x = (sx * (L - t)) / 2;
      const z = (sz * (D - t)) / 2;
      p.box(x, body + B.turretRise / 2, z, t, B.turretRise, t, C.wallStone);
      p.box(x, body + B.turretRise + 0.15, z, t + 0.2, 0.3, t + 0.2, C.wallDark);
    }
  }
  // 窗：上兩層，越上面越大（諾曼式主塔一樓幾乎沒有窗）
  for (const [y, w, h] of [[body * 0.55, 0.5, 1.1], [body * 0.8, 0.7, 1.4]] as const) {
    windows(p, L - t * 2, D / 2, y, w, h, 3, C.opening);
    windows(p, L - t * 2, -D / 2, y, w, h, 3, C.opening);
  }
  p.box(0, B.plinth + 1.3, D / 2 + 0.05, 1.3, 2.2, 0.12, C.door);
}

/**
 * 路障：堵住街道的翻倒推車、木桶和橫七豎八的梁，常常和場景的火放在一起（燃燒的路障）。
 * 沿長邊每 BUILDING.barricade.cart 公尺放一台推車，中間塞木桶和梁
 */
function barricade(p: Parts, L: number, D: number, H: number, seedX: number, seedY: number): void {
  const B = BUILDING.barricade;
  const n = Math.max(1, Math.round(L / B.cart));
  const step = L / n;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + step * (i + 0.5);
    const r = (k: number) => hash(seedX + i, seedY, k);
    // 翻倒的推車：車斗側躺，輪子朝外
    const tilt = (r(1) - 0.5) * 0.3;
    p.box(x, H * 0.42, 0, step * 0.8, H * 0.7, D * 0.55, C.cart, tilt, 0);
    for (const s of [-1, 1]) p.box(x + (s * step) / 4, H * 0.42, D * 0.32, 0.18, 1.1, 1.1, C.wheel, 0, Math.PI / 4);
    // 木桶
    p.box(x + (r(2) - 0.5) * step * 0.6, 0.45, -D * 0.38, 0.7, 0.9, 0.7, C.barrel);
    // 斜插的梁
    p.box(x, H * 0.62, (r(3) - 0.5) * D * 0.4, step * 1.05, 0.22, 0.22, C.charred, 0, (r(4) - 0.5) * 0.7);
    p.box(x + (r(5) - 0.5) * step * 0.4, H * 0.5, 0, 0.22, H * 0.9, 0.22, C.charred, (r(6) - 0.5) * 0.9, (r(7) - 0.5) * 0.9);
  }
}

/** 城門通道上方的拱門：門洞底下是深色的頂，前後垂著吊閘的尖齒 */
function arch(p: Parts, L: number, D: number, bottom: number, top: number): void {
  const M = BUILDING.merlon;
  const body = top - M.height - bottom;
  p.box(0, bottom + body / 2, 0, L, body, D, C.wallStone);
  p.box(0, bottom + 0.1, 0, L - 0.2, 0.2, D - 0.2, C.opening);
  p.box(0, bottom + body - 0.15, 0, L + 0.2, 0.3, D + 0.2, C.wallDark);
  const t = M.thick;
  merlons(L, (a, w) => {
    p.box(a, top - M.height / 2, D / 2 - t / 2, w, M.height, t, C.wallStone);
    p.box(a, top - M.height / 2, -D / 2 + t / 2, w, M.height, t, C.wallStone);
  });
  // 吊閘拉起來，只露出下緣的尖齒
  const n = Math.max(2, Math.round(L / 0.45));
  for (let i = 0; i < n; i++) p.box(-L / 2 + (L * (i + 0.5)) / n, bottom - 0.25, D * 0.3, 0.08, 0.5, 0.08, C.iron);
  p.box(0, bottom - 0.02, D * 0.3, L, 0.1, 0.1, C.iron);
}

/** 木柵：牆腳一道土堤，上面一排削尖的原木，高低差一點；內側一道橫梁 */
function palisade(p: Parts, L: number, D: number, H: number, seedX: number, seedY: number): void {
  const B = BUILDING.palisade;
  p.box(0, B.bank / 2, 0, L, B.bank, D, C.bank);
  const n = Math.max(1, Math.round(L / B.log));
  const step = L / n;
  for (let i = 0; i < n; i++) {
    const h = H - B.point - hash(seedX, seedY, i) * 0.35;
    const x = -L / 2 + step * (i + 0.5);
    p.box(x, h / 2, 0, step * 0.92, h, Math.min(D, B.log), C.log);
    // 削尖的頂：一個沿牆厚方向的小三角柱
    const from = p.list.length;
    p.gable(0, 0, 0, Math.min(D, B.log), step * 0.92, B.point, C.logTop);
    p.place(from, x, h, 0, true);
  }
  p.box(0, H * 0.62, -Math.min(D, B.log) / 2 - 0.06, L, 0.2, 0.12, C.logTop);
}

/** 籬笆：一排木樁，中間編幾道枝條；矮到看得過去 */
function fence(p: Parts, L: number, D: number, H: number): void {
  const B = BUILDING.fence;
  const n = Math.max(1, Math.round(L / B.postSpacing));
  for (let i = 0; i <= n; i++) p.box(-L / 2 + (L * i) / n, H / 2, 0, 0.12, H, 0.12, C.post);
  for (let k = 0; k < B.bands; k++) {
    const y = H * (0.2 + (0.7 * k) / Math.max(1, B.bands - 1));
    p.box(0, y, 0, L, H * 0.16, Math.min(D, 0.16), C.wattle);
  }
}

/** 所有城鎮建築和拱門合成一個網格；沒有的話傳回 null */
export function buildingMesh(obstacles: readonly Obstacle[], scenery: readonly Scenery[]): Mesh | null {
  const p = new Parts();
  const items: { x: number; y: number; w: number; h: number; bottom: number; draw: (L: number, D: number) => void }[] = [];
  for (const o of obstacles) {
    const kind = o.kind ?? 'rock';
    if (!BUILDING_KINDS.has(kind)) continue;
    const H = o.top - o.bottom;
    const draw = (L: number, D: number): void => {
      if (kind === 'house') house(p, L, D, H);
      else if (kind === 'timber') timber(p, L, D, H);
      else if (kind === 'ruin') ruin(p, L, D, H, o.x, o.y);
      else if (kind === 'tower') tower(p, L, D, H);
      else if (kind === 'cityWall') cityWall(p, L, D, H);
      else if (kind === 'barricade') barricade(p, L, D, H, o.x, o.y);
      else if (kind === 'palisade') palisade(p, L, D, H, o.x, o.y);
      else if (kind === 'fence') fence(p, L, D, H);
      else keep(p, L, D, H);
    };
    items.push({ x: o.x, y: o.y, w: o.w, h: o.h, bottom: o.bottom, draw });
  }
  for (const s of scenery) {
    if (s.kind !== 'arch') continue;
    items.push({ x: s.x, y: s.y, w: s.w, h: s.h, bottom: 0, draw: (L, D) => arch(p, L, D, s.bottom, s.top) });
  }
  if (items.length === 0) return null;
  for (const it of items) {
    // 零件畫成長邊沿 x；南北向比較長的建築轉 90 度
    const turn = it.h > it.w;
    const from = p.list.length;
    p.salt = it.x * 0.731 + it.y * 1.37;
    it.draw(turn ? it.h : it.w, turn ? it.w : it.h);
    p.place(from, it.x + it.w / 2, it.bottom, -(it.y + it.h / 2), turn);
  }
  const geometry = mergeGeometries(p.list)!;
  for (const g of p.list) g.dispose();
  return new Mesh(geometry, applySurface(new MeshLambertMaterial({ vertexColors: true })));
}

