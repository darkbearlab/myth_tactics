import { describe, expect, it } from 'vitest';
import { MeshLambertMaterial } from 'three';
import { buildingMesh } from '../src/view/buildings';
import { applySurface, SURFACE_KIND } from '../src/view/surfaces';
import type { Obstacle } from '../src/sim/terrain/mapData';

const house: Obstacle = { kind: 'house', x: 0, y: 0, w: 8, h: 6, bottom: 0, top: 7 } as Obstacle;
const timber: Obstacle = { kind: 'timber', x: 12, y: 0, w: 7, h: 6, bottom: 0, top: 7 } as Obstacle;

describe('場景的材質紋理（SPEC §10.5）', () => {
  it('建築的每個頂點都有材質種類：石屋有石塊和石板瓦、木屋有灰泥、茅草和木頭', () => {
    const mesh = buildingMesh([house, timber], [])!;
    const kinds = mesh.geometry.getAttribute('surfaceKind');
    expect(kinds.count).toBe(mesh.geometry.getAttribute('position').count);
    const seen = new Set(Array.from(kinds.array as Float32Array));
    for (const k of [SURFACE_KIND.masonry, SURFACE_KIND.slate, SURFACE_KIND.plaster, SURFACE_KIND.thatch, SURFACE_KIND.wood]) expect(seen.has(k)).toBe(true);
  });

  it('套紋理會換著色器的快取鍵，而且保留原本的 onBeforeCompile', () => {
    const m = new MeshLambertMaterial();
    let called = false;
    m.onBeforeCompile = () => {
      called = true;
    };
    applySurface(m, SURFACE_KIND.rock);
    expect(m.customProgramCacheKey()).toContain('surface7');
    const shader = { vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>', uniforms: {} };
    m.onBeforeCompile(shader as never, null as never);
    expect(called).toBe(true);
    expect(shader.fragmentShader).toContain('sfPattern');
    expect(shader.vertexShader).toContain('vSurfPos');
  });
});

describe('有導角的方塊（SPEC §10.5）', () => {
  it('44 個三角形、外框和方塊一樣大、每個面都朝外', async () => {
    const { chamferBox } = await import('../src/view/chamfer');
    const g = chamferBox(2, 1, 0.5, (c, a) => 0.05 + 0.01 * ((c + a) % 4));
    const pos = g.getAttribute('position');
    expect(pos.count).toBe(44 * 3);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(2);
    expect(b.max.y - b.min.y).toBeCloseTo(1);
    expect(b.max.z - b.min.z).toBeCloseTo(0.5);
    const n = g.getAttribute('normal');
    for (let i = 0; i < pos.count; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      expect(n.getX(i) * cx + n.getY(i) * cy + n.getZ(i) * cz).toBeGreaterThan(0);
    }
  });

  it('細的零件導角不會切穿：每個方向最多切到邊長的一部分', async () => {
    const { chamferBox } = await import('../src/view/chamfer');
    const g = chamferBox(0.1, 0.1, 3, () => 1, 0.3);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      expect(Math.abs(pos.getX(i))).toBeLessThanOrEqual(0.05 + 1e-6);
      expect(Math.abs(pos.getY(i))).toBeLessThanOrEqual(0.05 + 1e-6);
    }
    // 頂面還留著：x 在頂面上的點至少有 0.1 × (1 - 2 × 0.3) 寬
    const top: number[] = [];
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - 0.05) < 1e-6) top.push(pos.getX(i));
    expect(Math.max(...top) - Math.min(...top)).toBeGreaterThanOrEqual(0.04 - 1e-6);
  });
});
