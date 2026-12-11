import { DoubleSide, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import type { BufferGeometry } from 'three';
import { mergedGeometry, sceneAtlas, sceneModel } from './sceneModels';
import type { SCENE_MODELS, SceneModelId } from './sceneModels';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Foliage, Obstacle, Scenery } from '../sim/terrain/mapData';
import type { SurfaceMap } from '../sim/terrain/surface';
import { toThree } from './coords';
import { SCENE_PROPS } from './viewConfig';

/**
 * 填滿世界的小東西（SPEC §10.5）：房子和帳篷旁邊的雜物、營火旁的柴堆、戰場的痕跡、野外的樹樁和石塊、
 * 墓碑前的墳堆、水邊的船和棧橋。只是外觀：不擋路、不擋視線，規則完全不知道它們。
 * 位置只由地圖資料和固定的雜湊決定，同一張地圖每次都一樣；模型還沒載好時什麼都不放。
 */
export interface DecorItem {
  readonly kind: keyof typeof SCENE_MODELS;
  readonly id: SceneModelId;
  readonly x: number;
  readonly y: number;
  /** 指定的高度（棧橋、船）；沒有的話放在地面上 */
  readonly z?: number;
  /** 繞垂直軸轉多少（弧度，Three.js 的 y 軸） */
  readonly turn: number;
  readonly scale: number;
}

export interface DecorMap {
  readonly terrain: TerrainQuery;
  readonly surface: SurfaceMap;
  readonly obstacles: readonly Obstacle[];
  readonly foliage: readonly Foliage[];
  readonly scenery: readonly Scenery[];
}

/** 每個模型在地上大約佔多大的半徑（公尺），用來避開障礙物 */
const RADIUS: Partial<Record<SceneModelId, number>> = {
  battlefield_02: 0.6, battlefield_03: 1.5, battlefield_05: 0.4, battlefield_06: 1.2, battlefield_07: 0.5,
  townclutter_04: 0.5, townclutter_07: 0.5, townclutter_08: 0.55,
  wild_01: 0.65, wild_03: 0.6, wild_05: 0.5, wild_06: 0.4,
  stump_01: 0.65, stump_02: 0.65, stump_03: 1.5, stump_04: 1.5,
  grave_05: 1, shore_01: 1.1, shore_02: 0.55,
};
const radiusOf = (id: SceneModelId): number => RADIUS[id] ?? 0.3;
const kindOf = (id: SceneModelId): keyof typeof SCENE_MODELS => {
  const prefix = id.replace(/_\d+$/, '');
  return (({ townclutter: 'clutter', rubble: 'stone' }) as Record<string, keyof typeof SCENE_MODELS>)[prefix] ?? (prefix as keyof typeof SCENE_MODELS);
};

/** 固定的雜湊（0～1），只用來排列外觀 */
function hash(x: number, y: number, k: number): number {
  let h = (Math.imul(Math.floor(x * 16), 0x9e3779b1) ^ Math.imul(Math.floor(y * 16) + 0x7f4a7c15, 0x85ebca77) ^ Math.imul(k + 1, 0xc2b2ae3d)) >>> 0;
  // murmur3 的收尾，打散低位元
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 照權重挑一個 */
function pick(pool: readonly (readonly [SceneModelId, number])[], t: number): SceneModelId {
  const total = pool.reduce((n, [, w]) => n + w, 0);
  let at = t * total;
  for (const [id, w] of pool) {
    at -= w;
    if (at < 0) return id;
  }
  return pool[pool.length - 1]![0];
}

const HOUSE_CLUTTER: readonly (readonly [SceneModelId, number])[] = [
  ['townclutter_01', 3], ['townclutter_02', 3], ['townclutter_03', 2], ['townclutter_04', 2], ['townclutter_05', 2],
  ['townclutter_06', 2], ['townclutter_07', 2], ['townclutter_08', 1], ['townclutter_09', 1],
];
const RUIN_CLUTTER: readonly (readonly [SceneModelId, number])[] = [['townclutter_01', 1], ['townclutter_02', 1], ['townclutter_08', 2], ['townclutter_07', 1]];
const FIRE_CLUTTER: readonly (readonly [SceneModelId, number])[] = [['townclutter_07', 3], ['townclutter_09', 2], ['townclutter_06', 1], ['townclutter_05', 1]];
const BATTLE: readonly (readonly [SceneModelId, number])[] = [
  ['battlefield_01', 4], ['battlefield_02', 2], ['battlefield_03', 1], ['battlefield_04', 1], ['battlefield_05', 1],
  ['battlefield_06', 0.5], ['battlefield_07', 1.5], ['battlefield_08', 0.5],
];
const FOREST_FLOOR: readonly (readonly [SceneModelId, number])[] = [
  ['wild_04', 3], ['wild_05', 3], ['wild_03', 2], ['stump_01', 1.5], ['stump_02', 1.5], ['stump_03', 1], ['stump_04', 1],
];
const OPEN_GROUND: readonly (readonly [SceneModelId, number])[] = [
  ['wild_06', 4], ['wild_02', 1], ['wild_03', 1], ['stump_01', 1], ['stump_02', 1], ['wild_05', 1], ['wild_01', 0.4],
];
const HOUSES = new Set(['hut', 'house', 'timber', 'tent']);

/** 地圖上每個小東西的位置；只看地圖資料，不需要模型 */
export function decorItems(map: DecorMap): DecorItem[] {
  const { terrain, surface, obstacles, foliage, scenery } = map;
  const D = SCENE_PROPS.decor;
  const out: DecorItem[] = [];
  const blocked = (x: number, y: number, pad: number): boolean =>
    obstacles.some((o) => x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad);
  const dry = (x: number, y: number, pad: number): boolean =>
    terrain.contains(x, y) && surface.kindAt(x, y) === null && !blocked(x, y, pad);
  const put = (id: SceneModelId, x: number, y: number, turn: number, extra: Partial<DecorItem> = {}): void => {
    out.push({ kind: kindOf(id), id, x, y, turn, scale: 1, ...extra });
  };
  const tryPut = (id: SceneModelId, x: number, y: number, turn: number): void => {
    if (dry(x, y, radiusOf(id))) put(id, x, y, turn);
  };

  // 房子和帳篷的牆邊：木桶、木箱、麻袋……；殘牆邊少一點
  for (const o of obstacles) {
    const house = HOUSES.has(o.kind ?? 'rock');
    if (!house && o.kind !== 'ruin') continue;
    const chance = house ? D.clutterChance : D.ruinClutterChance;
    for (let side = 0; side < 4; side++) {
      if (hash(o.x, o.y, side) >= chance) continue;
      const t = 0.15 + hash(o.x, o.y, side + 10) * 0.7;
      const id = pick(house ? HOUSE_CLUTTER : RUIN_CLUTTER, hash(o.x, o.y, side + 20));
      const off = 0.25 + radiusOf(id);
      const [x, y] =
        side === 0 ? [o.x + o.w * t, o.y - off] : side === 1 ? [o.x + o.w + off, o.y + o.h * t] : side === 2 ? [o.x + o.w * t, o.y + o.h + off] : [o.x - off, o.y + o.h * t];
      if (dry(x, y, radiusOf(id) - 0.1)) put(id, x, y, hash(o.x, o.y, side + 30) * Math.PI * 2);
    }
  }

  // 營火旁的柴堆、木凳和水桶
  for (const f of scenery) {
    if (f.kind !== 'fire') continue;
    for (let k = 0; k < D.fireClutter; k++) {
      const a = hash(f.x, f.y, k) * Math.PI * 2;
      const d = f.r + 1 + hash(f.x, f.y, k + 5) * 0.8;
      tryPut(pick(FIRE_CLUTTER, hash(f.x, f.y, k + 9)), f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, a);
    }
  }

  // 墓碑前面（南邊）的墳堆
  for (const o of obstacles) {
    if (o.kind !== 'grave' || o.w < 0.6 || hash(o.x, o.y, 40) >= D.mound) continue;
    const x = o.x + o.w / 2;
    const y = o.y - 1.25;
    if (terrain.contains(x, y) && !blocked(x, y, 0.2)) put('grave_05', x, y, 0);
  }

  // 路障和木柵附近打過仗：箭、斷矛、頭盔
  for (const o of obstacles) {
    if (o.kind !== 'barricade' && o.kind !== 'palisade') continue;
    const n = Math.round(Math.max(o.w, o.h) / 6);
    for (let k = 0; k < n; k++) {
      if (hash(o.x, o.y, 50 + k) >= D.siegeChance) continue;
      const side = hash(o.x, o.y, 60 + k) < 0.5 ? -1 : 1;
      const d = 1.5 + hash(o.x, o.y, 70 + k) * 2.5;
      const t = hash(o.x, o.y, 80 + k);
      const [x, y] = o.w >= o.h ? [o.x + o.w * t, side < 0 ? o.y - d : o.y + o.h + d] : [side < 0 ? o.x - d : o.x + o.w + d, o.y + o.h * t];
      tryPut(pick(BATTLE, hash(o.x, o.y, 90 + k)), x, y, hash(o.x, o.y, 100 + k) * Math.PI * 2);
    }
  }

  // 野外：樹林裡是蘑菇、蕨類和樹樁，空地上是石塊、界石和路標；零星的戰場痕跡
  const inWoods = (x: number, y: number): boolean => foliage.some((f) => Math.hypot(x - f.x, y - f.y) < f.r);
  const scatter = (cell: number, chance: number, salt: number, choose: (x: number, y: number, t: number) => SceneModelId): void => {
    for (let gy = 0; gy * cell < terrain.height; gy++) {
      for (let gx = 0; gx * cell < terrain.width; gx++) {
        if (hash(gx, gy, salt) >= chance) continue;
        const x = (gx + 0.15 + hash(gx, gy, salt + 1) * 0.7) * cell;
        const y = (gy + 0.15 + hash(gx, gy, salt + 2) * 0.7) * cell;
        tryPut(choose(x, y, hash(gx, gy, salt + 3)), x, y, hash(gx, gy, salt + 4) * Math.PI * 2);
      }
    }
  };
  scatter(D.wildCell, D.wildChance, 200, (x, y, t) => pick(inWoods(x, y) ? FOREST_FLOOR : OPEN_GROUND, t));
  scatter(D.battleCell, D.battleChance, 300, (_x, _y, t) => pick(BATTLE, t));

  shore(map, out);
  return out;
}

/** 八個方向（單位向量） */
const DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);

/**
 * 水邊（只看看起來像河或湖的水）：岸上的繫船樁和漁網架，深水裡的小船；偶爾一段從岸邊伸進深水的棧橋，
 * 旁邊停著渡船。船只放在深水裡（本來就不能走），不會擋到人；棧橋可能跨過岸邊的淺灘。
 */
function shore(map: DecorMap, out: DecorItem[]): void {
  const { terrain, surface, obstacles } = map;
  const D = SCENE_PROPS.decor;
  const river = (x: number, y: number): boolean => surface.lookAt(x, y)?.look === 'river';
  const water = (x: number, y: number): boolean => {
    const k = surface.kindAt(x, y);
    return (k === 'deep' || k === 'shallows') && river(x, y);
  };
  const deep = (x: number, y: number): boolean => surface.kindAt(x, y) === 'deep' && river(x, y);
  const dry = (x: number, y: number, pad: number): boolean =>
    terrain.contains(x, y) && surface.kindAt(x, y) === null && !obstacles.some((o) => x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad);
  const step = D.shoreStep;
  // 棧橋一張地圖最多幾座、彼此至少隔多遠
  const piers: { x: number; y: number }[] = [];
  for (let gy = 0; gy * step < terrain.height; gy++) {
    for (let gx = 0; gx * step < terrain.width; gx++) {
      if (hash(gx, gy, 400) >= D.shoreChance) continue;
      // 這一格裡找一個岸邊的點：自己是乾地，往某個方向 3 m 是水
      let found: { x: number; y: number; dx: number; dy: number } | null = null;
      for (let k = 0; k < 24 && !found; k++) {
        const x = (gx + hash(gx, gy, 410 + k)) * step;
        const y = (gy + hash(gx, gy, 440 + k)) * step;
        if (!dry(x, y, 0.8)) continue;
        const dir = DIRS.find(([dx, dy]) => water(x + dx * 3, y + dy * 3));
        if (dir) found = { x, y, dx: dir[0], dy: dir[1] };
      }
      if (!found) continue;
      const { x, y, dx, dy } = found;
      // 往水裡走多遠才是深水（最多 8 m）
      let reach: number | null = null;
      for (let s = 1; s <= 8 && reach === null; s += 0.5) if (deep(x + dx * s, y + dy * s)) reach = s;
      // Three.js 的 y 軸轉角：模型的 +x 對到地圖方向 (dx, dy)（地圖的 y 是 Three.js 的 -z）
      const along = Math.atan2(dy, dx);
      const t = hash(gx, gy, 450);
      const pierOk = piers.length < D.maxPiers && piers.every((p) => Math.hypot(p.x - x, p.y - y) > D.pierGap);
      if (t < 0.35 && pierOk && reach !== null && deep(x + dx * (reach + 4), y + dy * (reach + 4))) {
        piers.push({ x, y });
        // 棧橋：木棧板從岸邊伸到深水裡，兩邊各一根木樁，旁邊停著渡船
        const n = Math.min(4, Math.ceil((reach + 3) / 3));
        // 棧板的上緣比整段最高的地面高一點
        let top = -Infinity;
        for (let s = 0; s <= n * 3; s += 0.5) top = Math.max(top, terrain.heightAt(x + dx * s, y + dy * s));
        const z = top + 0.15;
        for (let i = 0; i < n; i++) {
          const cx = x + dx * (1.5 + i * 3);
          const cy = y + dy * (1.5 + i * 3);
          out.push({ kind: 'pier', id: 'pier_03', x: cx, y: cy, z: z - 0.25, turn: along, scale: 1 });
          for (const s of [-1, 1]) out.push({ kind: 'pier', id: 'pier_01', x: cx - dy * s, y: cy + dx * s, z: z - 1.8, turn: 0, scale: 1 });
        }
        const far = 1.5 + (n - 1) * 3;
        const bx = x + dx * far - dy * 2.8;
        const by = y + dy * far + dx * 2.8;
        if (deep(bx + dx * 3.5, by + dy * 3.5) && deep(bx - dx * 3.5, by - dy * 3.5) && deep(bx, by)) {
          out.push({ kind: 'boat', id: 'boat_02', x: bx, y: by, z: terrain.heightAt(bx, by) - 0.35, turn: along, scale: 1 });
        }
        if (dry(x - dx * 1.2, y - dy * 1.2, 0.5)) out.push({ kind: 'shore', id: 'shore_02', x: x - dx * 1.2, y: y - dy * 1.2, turn: along, scale: 1 });
      } else if (t < 0.7) {
        // 繫船樁，深水裡綁著一艘小船（沿著岸邊）
        out.push({ kind: 'shore', id: 'shore_02', x, y, turn: along, scale: 1 });
        if (reach !== null) {
          const bx = x + dx * (reach + 1.5);
          const by = y + dy * (reach + 1.5);
          if (deep(bx, by) && deep(bx - dy * 2.2, by + dx * 2.2) && deep(bx + dy * 2.2, by - dx * 2.2)) {
            out.push({ kind: 'boat', id: 'boat_01', x: bx, y: by, z: terrain.heightAt(bx, by) - 0.3, turn: along + Math.PI / 2, scale: 1 });
          }
        }
      } else {
        // 岸上的漁網架，網面對著水
        const nx = x - dx * 1.3;
        const ny = y - dy * 1.3;
        if (dry(nx, ny, 1.1)) out.push({ kind: 'shore', id: 'shore_01', x: nx, y: ny, turn: along + Math.PI / 2, scale: 1 });
      }
    }
  }
}

/** 把小東西畫出來：同一個模型合成一個實例網格，全部共用一個材質；模型沒載好的那一類略過 */
export function decorMeshes(items: readonly DecorItem[], terrain: TerrainQuery): InstancedMesh[] {
  const atlas = sceneAtlas();
  if (!atlas || items.length === 0) return [];
  const material = new MeshLambertMaterial({ map: atlas, color: SCENE_PROPS.tint.prop, side: DoubleSide });
  const groups = new Map<SceneModelId, DecorItem[]>();
  for (const it of items) groups.set(it.id, [...(groups.get(it.id) ?? []), it]);
  const out: InstancedMesh[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const s = new Vector3();
  for (const [id, list] of groups) {
    const model = sceneModel(list[0]!.kind, id);
    if (!model) continue;
    const geometry: BufferGeometry = mergedGeometry(model);
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach((it, i) => {
      const at = toThree({ x: it.x, y: it.y, z: it.z ?? terrain.heightAt(it.x, it.y) - SCENE_PROPS.decor.sink });
      mesh.setMatrixAt(i, m.compose(at, q.setFromAxisAngle(up, it.turn), s.setScalar(it.scale)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    out.push(mesh);
  }
  return out;
}
