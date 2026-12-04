import { Raycaster, Vector3, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import rawMap from '../src/sim/data/maps/p2-test.json';
import { Rng } from '../src/sim/rng';
import { Heightfield } from '../src/sim/terrain/heightfield';
import { MAP_VERSION, MapDataError, parseMap } from '../src/sim/terrain/mapData';
import { toSim, toThree } from '../src/view/coords';
import { buildTerrainGeometry } from '../src/view/terrainGeometry';

function field(width: number, height: number, heights: number[]): Heightfield {
  return new Heightfield(parseMap({ version: MAP_VERSION, id: 't', name: 't', width, height, heights, obstacles: [], foliage: [], surfaces: [] }));
}

/** 一格：西南 0、東南 1、西北 2、東北 5。四點不在同一平面，切法錯了就會算出不同結果。 */
const CELL = () => field(1, 1, [0, 1, 2, 5]);
const MAP = new Heightfield(parseMap(rawMap));

/** 用三角形直接求交點（和 Heightfield.raycast 的算法無關），當作比對答案 */
function bruteForceRay(f: Heightfield, from: Vector3, to: Vector3): number | null {
  const dir = to.clone().sub(from);
  const len = dir.length();
  dir.normalize();
  const caster = new Raycaster(from, dir, 0, len);
  const hits = caster.intersectObject(new Mesh(buildTerrainGeometry(f), new MeshBasicMaterial()));
  return hits[0] ? hits[0].distance / len : null;
}

describe('高度與法線', () => {
  it('四個角、對角線和兩個三角形的高度都正確', () => {
    const f = CELL();
    expect([f.heightAt(0, 0), f.heightAt(1, 0), f.heightAt(0, 1), f.heightAt(1, 1)]).toEqual([0, 1, 2, 5]);
    // 對角線從西南連到東北，中點是兩端的平均
    expect(f.heightAt(0.5, 0.5)).toBeCloseTo(2.5, 12);
    // 下三角（西南、東南、東北）和上三角（西南、東北、西北）
    expect(f.heightAt(0.75, 0.25)).toBeCloseTo(0.75 * 1 + 0.25 * 4, 12);
    expect(f.heightAt(0.25, 0.75)).toBeCloseTo(0.75 * 2 + 0.25 * 3, 12);
  });

  it('跨過對角線和格線時，高度是連續的', () => {
    const rng = new Rng(5);
    const e = 1e-7;
    for (let i = 0; i < 500; i++) {
      const k = Math.floor(rng.range(1, 95));
      const y = rng.range(0.01, 63.9);
      expect(Math.abs(MAP.heightAt(k - e, y) - MAP.heightAt(k + e, y))).toBeLessThan(1e-5);
      const c = Math.floor(rng.range(0, 63));
      const d = c + rng.range(0.1, 0.9);
      expect(Math.abs(MAP.heightAt(d + e, d - e) - MAP.heightAt(d - e, d + e))).toBeLessThan(1e-5);
    }
  });

  it('法線朝上、長度為 1，並垂直於所在三角形', () => {
    const f = CELL();
    for (const [x, y] of [[0.75, 0.25], [0.25, 0.75]] as const) {
      const n = f.normalAt(x, y);
      expect(n.z).toBeGreaterThan(0);
      expect(Math.sqrt(n.x ** 2 + n.y ** 2 + n.z ** 2)).toBeCloseTo(1, 12);
      const e = 0.01;
      const dzx = f.heightAt(x + e, y) - f.heightAt(x, y);
      const dzy = f.heightAt(x, y + e) - f.heightAt(x, y);
      expect(n.x * e + n.z * dzx).toBeCloseTo(0, 12);
      expect(n.y * e + n.z * dzy).toBeCloseTo(0, 12);
    }
  });

  it('地圖最外圍也能查詢', () => {
    expect(MAP.heightAt(96, 64)).toBe(MAP.vertexAt(MAP.vertexCount - 1).z);
    expect(MAP.contains(96, 64)).toBe(true);
    expect(MAP.contains(96.001, 64)).toBe(false);
    expect(MAP.contains(Number.NaN, 1)).toBe(false);
  });
});

describe('畫面和 sim 使用同一個地形', () => {
  it('3D 模型表面和 sim 高度的誤差不超過 0.01 m（SPEC P1 驗收）', () => {
    const mesh = new Mesh(buildTerrainGeometry(MAP), new MeshBasicMaterial());
    const rng = new Rng(11);
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      const x = rng.range(0.01, 95.99);
      const y = rng.range(0.01, 63.99);
      const caster = new Raycaster(toThree({ x, y, z: 50 }), new Vector3(0, -1, 0));
      const hit = caster.intersectObject(mesh)[0];
      expect(hit).toBeDefined();
      worst = Math.max(worst, Math.abs(toSim(hit!.point).z - MAP.heightAt(x, y)));
    }
    expect(worst).toBeLessThanOrEqual(0.01);
  });

  it('座標轉換可以還原，且三角形從上方看得到正面', () => {
    const p = { x: 3, y: 7, z: 2 };
    const back = toSim(toThree(p));
    expect([back.x, back.y, back.z]).toEqual([3, 7, 2]);
    const normals = buildTerrainGeometry(MAP).getAttribute('normal');
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0);
  });
});

describe('線段碰撞', () => {
  it('隨機線段的結果和逐一檢查所有三角形相同', () => {
    const rng = new Rng(21);
    let hits = 0;
    for (let i = 0; i < 300; i++) {
      const a = { x: rng.range(-20, 116), y: rng.range(-20, 84), z: rng.range(9, 40) };
      const b = { x: rng.range(0, 96), y: rng.range(0, 64), z: rng.range(-5, 8) };
      const got = MAP.raycast(a, b);
      const expected = bruteForceRay(MAP, toThree(a), toThree(b));
      if (expected === null) {
        expect(got).toBeNull();
        continue;
      }
      hits++;
      expect(got).not.toBeNull();
      expect(got!.t).toBeCloseTo(expected, 4);
      expect(got!.point.z).toBeCloseTo(MAP.heightAt(got!.point.x, got!.point.y), 12);
    }
    expect(hits).toBeGreaterThan(100);
  });

  it('直直往下、剛好在格線、對角線和高度點上，都不會漏掉', () => {
    for (const [x, y] of [[10, 10], [10, 10.5], [10.5, 10], [10.5, 10.5], [0, 0], [96, 64], [0, 30.25]] as const) {
      const hit = MAP.raycast({ x, y, z: 20 }, { x, y, z: -20 });
      expect(hit, `${x},${y}`).not.toBeNull();
      expect(hit!.point.z).toBeCloseTo(MAP.heightAt(x, y), 9);
    }
  });

  it('沿著對角線飛行的線段也能碰到', () => {
    const f = field(4, 4, new Array(25).fill(1));
    expect(f.raycast({ x: 0, y: 0, z: 3 }, { x: 4, y: 4, z: -1 })!.t).toBeCloseTo(0.5, 12);
  });

  it('山丘會擋住兩側的水平線；夠高就不會碰到', () => {
    expect(MAP.raycast({ x: 40, y: 40, z: 4.5 }, { x: 84, y: 40, z: 4.5 })).not.toBeNull();
    expect(MAP.raycast({ x: 40, y: 40, z: 8.5 }, { x: 84, y: 40, z: 8.5 })).toBeNull();
  });

  it('從地面下開始會立刻碰到；往上離開地面或完全在地圖外則不會', () => {
    const f = field(2, 2, new Array(9).fill(1));
    expect(f.raycast({ x: 1, y: 1, z: 0.5 }, { x: 1.5, y: 1, z: 3 })!.t).toBe(0);
    expect(f.raycast({ x: 1, y: 1, z: 1 }, { x: 1.5, y: 1, z: 3 })).toBeNull();
    expect(f.raycast({ x: 3, y: 0, z: 5 }, { x: 3, y: 2, z: -5 })).toBeNull();
  });

  it('從地圖側面的地面下進入時不算碰到；剛好落到地面時算碰到', () => {
    const f = field(2, 2, new Array(9).fill(1));
    expect(f.raycast({ x: -1, y: 1, z: 0.5 }, { x: 3, y: 1, z: 0.5 })).toBeNull();
    expect(f.raycast({ x: 1, y: 1, z: 2 }, { x: 1.5, y: 1, z: 1 })!.t).toBe(1);
  });
});

describe('地圖資料', () => {
  const good = () => ({ version: MAP_VERSION, id: 't', name: 't', width: 1, height: 1, heights: [0, 0, 0, 0] as unknown[], obstacles: [] as unknown[], foliage: [] as unknown[], surfaces: [] as unknown[] });
  const codeOf = (raw: unknown): string => {
    try {
      parseMap(raw);
      return 'ok';
    } catch (e) {
      return e instanceof MapDataError ? e.code : 'other';
    }
  };

  it('P2 測試地圖符合尺寸，而且有可以走和過陡的坡', () => {
    const m = parseMap(rawMap);
    expect([m.width, m.height, m.heights.length]).toEqual([96, 64, 97 * 65]);
    let steepest = 0;
    for (let y = 0.25; y < 64; y += 0.5) {
      for (let x = 0.25; x < 96; x += 0.5) steepest = Math.max(steepest, Math.acos(MAP.normalAt(x, y).z));
    }
    const degrees = (steepest * 180) / Math.PI;
    // 能走和不能走的坡都要有，才測得到 40 度的上限
    expect(degrees).toBeGreaterThan(40);
    expect(degrees).toBeLessThan(60);
    expect(m.obstacles.length).toBeGreaterThan(4);
  });

  it('輸出成 JSON 再讀入，內容不變', () => {
    const m = parseMap(rawMap);
    expect(parseMap(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('錯誤的資料會被拒絕，並說明原因', () => {
    expect(codeOf(good())).toBe('ok');
    expect(codeOf(null)).toBe('notObject');
    expect(codeOf({ ...good(), version: 99 })).toBe('badVersion');
    expect(codeOf({ ...good(), id: '' })).toBe('badId');
    expect(codeOf({ ...good(), name: 1 })).toBe('badName');
    expect(codeOf({ ...good(), width: 1.5 })).toBe('badSize');
    expect(codeOf({ ...good(), heights: [0, 0, 0] })).toBe('badHeightCount');
    expect(codeOf({ ...good(), heights: [0, 0, 0, 8.01] })).toBe('badHeight');
    expect(codeOf({ ...good(), heights: [0, 0, 0, Number.NaN] })).toBe('badHeight');
    const rock = { x: 0, y: 0, w: 1, h: 1, bottom: 0, top: 2 };
    expect(codeOf({ ...good(), obstacles: [rock] })).toBe('ok');
    expect(codeOf({ ...good(), obstacles: undefined })).toBe('badObstacle');
    for (const bad of [{ ...rock, w: 0 }, { ...rock, x: 0.5 }, { ...rock, top: 0 }, { ...rock, y: '0' }, null]) {
      expect(codeOf({ ...good(), obstacles: [bad] })).toBe('badObstacle');
    }
    // 第 3 版：障礙物種類和植被（SPEC §3.7）
    expect(parseMap({ ...good(), obstacles: [rock] }).obstacles[0]!.kind).toBe('rock');
    expect(codeOf({ ...good(), obstacles: [{ ...rock, kind: 'hut' }] })).toBe('ok');
    expect(codeOf({ ...good(), obstacles: [{ ...rock, kind: 'castle' }] })).toBe('badObstacle');
    const bush = { x: 0.5, y: 0.5, r: 1, density: 0.6, kind: 'bushes' };
    expect(codeOf({ ...good(), foliage: [bush] })).toBe('ok');
    expect(codeOf({ ...good(), foliage: undefined })).toBe('badFoliage');
    for (const bad of [{ ...bush, r: 0 }, { ...bush, density: 1.5 }, { ...bush, kind: 'grass' }, { ...bush, x: 9 }]) {
      expect(codeOf({ ...good(), foliage: [bad] })).toBe('badFoliage');
    }
    // 第 2 版的地圖沒有植被，仍然可以讀取
    expect(parseMap({ ...good(), version: 2, foliage: undefined }).foliage).toEqual([]);
    // 中間缺一個值的陣列也要被拒絕
    const holes = [0, 0, 0, 0];
    delete holes[1];
    expect(codeOf({ ...good(), heights: holes })).toBe('badHeight');
  });
});
