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
