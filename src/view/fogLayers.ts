import { Color, Mesh, MeshBasicMaterial } from 'three';
import type { DataTexture, Vector2 } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { buildTerrainGeometry } from './terrainGeometry';
import { FOG_VOLUME } from './viewConfig';

/**
 * 視野外的兩層霧片（SPEC §3.6，設計師在 2026-12-05 選擇）：順著地形、離地不同高度的半透明薄片，
 * 用雜訊做出濃淡並緩慢飄動。看得到的地方完全透明，所以霧從視野邊界開始，越遠越濃。只是畫面。
 */
export class FogLayers {
  readonly meshes: readonly Mesh[];
  private readonly time = { value: 0 };

  /** texture 是 TerrainFog 的貼圖（g：看得到，b：去過）；hideUnexplored 時沒去過的地方不放霧 */
  constructor(terrain: TerrainQuery, texture: DataTexture, size: Vector2, hideUnexplored: boolean) {
    const base = buildTerrainGeometry(terrain);
    this.meshes = FOG_VOLUME.layers.map((layer, i) => {
      const geometry = base.clone().translate(0, layer.height, 0);
      const material = new MeshBasicMaterial({ color: new Color(FOG_VOLUME.color), transparent: true, depthWrite: false });
      material.onBeforeCompile = (shader) => {
        shader.uniforms.fogMap = { value: texture };
        shader.uniforms.fogSize = { value: size };
        shader.uniforms.fogTime = this.time;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLayerWorld;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLayerWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
uniform sampler2D fogMap;
uniform vec2 fogSize;
uniform float fogTime;
varying vec3 vLayerWorld;
float layerHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float layerNoise(vec2 p) {
  vec2 c = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(layerHash(c), layerHash(c + vec2(1.0, 0.0)), f.x), mix(layerHash(c + vec2(0.0, 1.0)), layerHash(c + vec2(1.0)), f.x), f.y);
}`)
          .replace('#include <opaque_fragment>', `{
  // Three.js 的 z 往南，sim 的 y 往北
  vec2 simXY = vec2(vLayerWorld.x, -vLayerWorld.z);
  vec4 fogTex = texture2D(fogMap, simXY / fogSize);
  float hidden = 1.0 - fogTex.g;
  float density = mix(${hideUnexplored ? '0.0' : layer.density.unexplored.toFixed(3)}, ${layer.density.seen.toFixed(3)}, fogTex.b);
  // 看得到的地方只留貼地的薄霧；全黑地圖沒去過的地方不放
  float visible = ${layer.density.visible.toFixed(3)}${hideUnexplored ? ' * fogTex.b' : ''};
  vec2 q = simXY * ${layer.scale.toFixed(3)} + vec2(${layer.drift[0].toFixed(3)}, ${layer.drift[1].toFixed(3)}) * fogTime;
  float n = layerNoise(q) * 0.6 + layerNoise(q * 2.3 + ${(5.2 + i).toFixed(1)}) * 0.4;
  diffuseColor.a = clamp(mix(visible, density, hidden * hidden) * (0.4 + 0.9 * n), 0.0, 1.0);
  outgoingLight *= 0.9 + 0.2 * n;
}
#include <opaque_fragment>`);
      };
      material.customProgramCacheKey = () => `fogLayer${i}${hideUnexplored ? 'b' : ''}`;
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      // 霧片畫在其他透明物（血跡、粒子）之後
      mesh.renderOrder = 1 + i;
      return mesh;
    });
    base.dispose();
  }

  /** seconds 是實際經過的時間；暫停時霧也繼續飄 */
  update(seconds: number): void {
    this.time.value += seconds;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as MeshBasicMaterial).dispose();
    }
  }
}
