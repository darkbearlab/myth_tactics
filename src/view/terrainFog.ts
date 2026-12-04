import { Color } from 'three';
import type { BufferAttribute, Mesh, MeshLambertMaterial } from 'three';
import type { BattleView } from '../sim/battle';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import { FOG_SHADE } from './viewConfig';

/** 每隔幾幀重新套用一次迷霧；迷霧本身每 0.2 秒才更新 */
const EVERY_FRAMES = 6;

/**
 * 戰爭迷霧畫在地形的頂點顏色上（SPEC §3.6）：
 * 沒去過的地方很暗，去過但現在看不到的地方稍暗，看得到的地方正常。
 */
export class TerrainFog {
  private readonly colors: BufferAttribute;
  private readonly base: Float32Array;
  private readonly shade: Float32Array;
  private frame = 0;
  /** 岩石用中心所在格子的狀態變暗 */
  private readonly rocks: { readonly at: { x: number; y: number }; readonly material: MeshLambertMaterial; readonly base: Color; shade: number }[];

  constructor(
    mesh: Mesh,
    private readonly terrain: TerrainQuery,
    rocks: readonly { readonly obstacle: Obstacle; readonly mesh: Mesh }[],
  ) {
    this.colors = mesh.geometry.getAttribute('color') as BufferAttribute;
    this.base = Float32Array.from(this.colors.array as Float32Array);
    this.shade = new Float32Array(terrain.vertexCount).fill(-1);
    this.rocks = rocks.map(({ obstacle: o, mesh: m }) => {
      const material = m.material as MeshLambertMaterial;
      return { at: { x: o.x + o.w / 2, y: o.y + o.h / 2 }, material, base: material.color.clone(), shade: -1 };
    });
  }

  update(view: BattleView): void {
    const fog = view.fog;
    if (!fog || this.frame++ % EVERY_FRAMES !== 0) return;
    const out = this.colors.array as Float32Array;
    let changed = false;
    for (let i = 0; i < this.terrain.vertexCount; i++) {
      const v = this.terrain.vertexAt(i);
      const k = FOG_SHADE[fog.stateAt(v.x, v.y)];
      if (this.shade[i] === k) continue;
      this.shade[i] = k;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = this.base[i * 3 + c]! * k;
      changed = true;
    }
    if (changed) this.colors.needsUpdate = true;
    for (const r of this.rocks) {
      const k = FOG_SHADE[fog.stateAt(r.at.x, r.at.y)];
      if (r.shade === k) continue;
      r.shade = k;
      r.material.color.copy(r.base).multiplyScalar(k);
    }
  }
}
