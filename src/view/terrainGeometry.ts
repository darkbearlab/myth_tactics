import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { toThree } from './coords';

/** 地形模型：高度點和三角形都直接取自 sim，不在這裡另外切一次 */
export function buildTerrainGeometry(terrain: TerrainQuery): BufferGeometry {
  const positions = new Float32Array(terrain.vertexCount * 3);
  const v = new Vector3();
  for (let i = 0; i < terrain.vertexCount; i++) toThree(terrain.vertexAt(i), v).toArray(positions, i * 3);

  const indices = new Uint32Array(terrain.width * terrain.height * 6);
  let n = 0;
  for (let cy = 0; cy < terrain.height; cy++) {
    for (let cx = 0; cx < terrain.width; cx++) {
      for (const triangle of terrain.trianglesOfCell(cx, cy)) {
        for (const index of triangle) indices[n++] = index;
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}
