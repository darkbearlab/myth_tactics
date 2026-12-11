import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { decorItems } from '../src/view/decorLayer';
import type { DecorMap } from '../src/view/decorLayer';
import { Heightfield } from '../src/sim/terrain/heightfield';
import { parseMap } from '../src/sim/terrain/mapData';
import type { Obstacle } from '../src/sim/terrain/mapData';
import { SurfaceMap } from '../src/sim/terrain/surface';
import kqGrave from '../src/sim/data/maps/kq-grave.json';
import encNight from '../src/sim/data/maps/enc-night.json';
import encBridge from '../src/sim/data/maps/enc-bridge.json';
import { ground } from './helpers';

const inside = (x: number, y: number, o: Obstacle): boolean => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h;

function fromMap(json: unknown): DecorMap {
  const map = parseMap(json);
  return { terrain: new Heightfield(map), surface: new SurfaceMap(map.surfaces, map.width, map.height), obstacles: map.obstacles, foliage: map.foliage, scenery: map.scenery ?? [] };
}

function sample(): DecorMap {
  const obstacles: Obstacle[] = [
    ...[[10, 10], [40, 8], [42, 22], [4, 24]].map(([x, y]): Obstacle => ({ x: x!, y: y!, w: 6, h: 5, bottom: 0, top: 4, kind: 'hut' })),
    ...Array.from({ length: 12 }, (_, i): Obstacle => ({ x: 10 + i * 3.2, y: 40, w: 1, h: 0.4, bottom: 0, top: 2, kind: 'grave' })),
    { x: 30, y: 30, w: 0.3, h: 0.3, bottom: 0, top: 2, kind: 'grave' },
  ];
  return {
    terrain: ground(80, 80),
    // 東邊一條像河的深水
    surface: new SurfaceMap([{ kind: 'deep', path: [[70, 0], [70, 80]], width: 16 }], 80, 80),
    obstacles,
    foliage: [{ x: 30, y: 60, r: 8, density: 0.6, kind: 'trees' }],
    scenery: [{ kind: 'fire', x: 25, y: 20, r: 0.7 }],
  };
}

describe('填滿世界的小東西（SPEC §10.5）', () => {
  it('位置固定：同一張地圖算兩次一模一樣', () => {
    expect(decorItems(sample())).toEqual(decorItems(sample()));
  });

  it('不放在障礙物裡；岸上的東西不放在水裡，船和棧橋只在深水裡', () => {
    for (const map of [sample(), fromMap(kqGrave), fromMap(encNight), fromMap(encBridge)]) {
      const items = decorItems(map);
      expect(items.length).toBeGreaterThan(0);
      for (const it of items) {
        if (it.kind === 'boat') {
          expect(map.surface.kindAt(it.x, it.y)).toBe('deep');
          continue;
        }
        if (it.kind === 'pier') {
          // 棧橋從岸上開始，伸進水裡
          expect(map.obstacles.some((o) => inside(it.x, it.y, o))).toBe(false);
          continue;
        }
        expect(map.obstacles.some((o) => inside(it.x, it.y, o)), `${it.id} 在障礙物裡`).toBe(false);
        expect(map.surface.kindAt(it.x, it.y), `${it.id} 在水裡`).toBeNull();
      }
    }
  });

  it('房子旁邊有雜物、營火旁邊有柴堆或木凳、石墓碑前面有墳堆，木十字架前面沒有', () => {
    const items = decorItems(sample());
    const huts = sample().obstacles.filter((o) => o.kind === 'hut');
    const nearHut = (it: { x: number; y: number }): boolean => huts.some((o) => it.x > o.x - 2 && it.x < o.x + o.w + 2 && it.y > o.y - 2 && it.y < o.y + o.h + 2);
    expect(items.some((it) => it.kind === 'clutter' && nearHut(it))).toBe(true);
    expect(items.some((it) => it.kind === 'clutter' && Math.hypot(it.x - 25, it.y - 20) < 3)).toBe(true);
    const mounds = items.filter((it) => it.id === 'grave_05');
    expect(mounds.length).toBeGreaterThan(0);
    for (const m of mounds) expect(m.y).toBeLessThan(40);
    for (const m of mounds) expect(m.y, "十字架前面不放墳堆").toBeGreaterThan(35);
  });

  it('河邊有船、棧橋或繫船樁；岸邊隔著淺灘的河也有', () => {
    for (const map of [sample(), fromMap(encBridge)]) {
      const items = decorItems(map);
      expect(items.some((it) => it.kind === 'shore' || it.kind === 'boat' || it.kind === 'pier')).toBe(true);
    }
  });
});

describe('場景模型的檔案（SPEC §10.5）', () => {
  it('模型檔裡沒有重複的圖集，圖集另外一張', async () => {
    const { sceneModelIds, sceneModelUrl, sceneAtlasUrl } = await import('../src/view/sceneModels');
    expect(existsSync(`public/${sceneAtlasUrl}`)).toBe(true);
    for (const id of sceneModelIds()) {
      const glb = readFileSync(`public/${sceneModelUrl(id)}`);
      const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as { images?: unknown };
      expect(json.images, id).toBeUndefined();
    }
  });

  it('有轉軸的部件記下轉軸的位置', async () => {
    const { BoxGeometry, Group, Mesh } = await import('three');
    const { extractParts } = await import('../src/view/sceneModels');
    const root = new Group();
    const body = new Mesh(new BoxGeometry(1, 0.5, 0.6));
    body.name = 'Chest';
    const lid = new Mesh(new BoxGeometry(1, 0.2, 0.6).translate(0, 0.1, 0.3));
    lid.name = 'Lid';
    lid.position.set(0, 0.5, -0.3);
    root.add(body, lid);
    const model = extractParts(root);
    expect(model.pivots.has('Chest')).toBe(false);
    expect(model.pivots.get('Lid')!.toArray()).toEqual([0, 0.5, -0.3]);
  });

  it('模型還沒載好時，墓碑、帳篷、水井和乾草堆仍然畫得出來', async () => {
    const { obstacleMeshes } = await import('../src/view/worldMeshes');
    for (const kind of ['grave', 'tent', 'well', 'haystack'] as const) {
      expect(obstacleMeshes({ kind, x: 0, y: 0, w: 2, h: 2, bottom: 0, top: 2 }).length, kind).toBeGreaterThan(0);
    }
  });
});
