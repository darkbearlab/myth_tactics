import { Color, DataTexture, LinearFilter, RedFormat, UnsignedByteType, Vector2 } from 'three';
import type { Material, MeshLambertMaterial } from 'three';
import type { BattleView } from '../sim/battle';
import type { FogView } from '../sim/vision';
import type { FogStyle } from '../sim/data/levelLayouts';
import { FOG_DESATURATE, FOG_FADE_SECONDS, FOG_TINT_MAX, FOG_SHADE, FOG_SHADE_BLACK, FOG_TINT } from './viewConfig';

/** 3×3 模糊的權重：中間最重，四邊次之，四角最輕 */
const BLUR = [1, 2, 1, 2, 4, 2, 1, 2, 1] as const;
const BLUR_TOTAL = 16;

/**
 * 戰爭迷霧的畫法（SPEC §3.6），只影響畫面，不改變誰看得到誰：
 * 1. 每個迷霧格子是一張小貼圖的一個像素，顯示卡在格子之間平滑過渡；
 * 2. 交給顯示卡前先輕微模糊，讓扇形的角變圓；
 * 3. 亮度在 FOG_FADE_SECONDS 內淡入淡出，不會一下子跳變。
 */
export class TerrainFog {
  private readonly texture: DataTexture;
  private readonly pixels: Uint8Array;
  /** 每個格子目前畫出的亮度（0～1）和模糊後的目標 */
  private readonly shown: Float32Array;
  private readonly target: Float32Array;
  private started = false;

  private readonly shades: readonly number[];

  constructor(
    private readonly fog: FogView,
    materials: readonly Material[],
    style: FogStyle = 'dim',
  ) {
    this.shades = style === 'black' ? FOG_SHADE_BLACK : FOG_SHADE;
    const n = fog.cols * fog.rows;
    this.pixels = new Uint8Array(n);
    this.shown = new Float32Array(n);
    this.target = new Float32Array(n);
    this.texture = new DataTexture(this.pixels, fog.cols, fog.rows, RedFormat, UnsignedByteType);
    this.texture.magFilter = LinearFilter;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    // 寬度不一定是 4 的倍數
    this.texture.unpackAlignment = 1;
    const size = new Vector2(fog.cols * fog.cell, fog.rows * fog.cell);
    for (const m of materials) shadeWithFog(m as MeshLambertMaterial, this.texture, size);
  }

  /** seconds 是實際經過的時間，暫停時迷霧也會淡入淡出 */
  update(view: BattleView, seconds: number): void {
    if (view.fog !== this.fog) return;
    const { cols, rows } = this.fog;
    const raw = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) raw[r * cols + c] = this.shades[this.fog.stateAt((c + 0.5) * this.fog.cell, (r + 0.5) * this.fog.cell)]!;
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        for (let k = 0; k < 9; k++) {
          const rr = Math.min(rows - 1, Math.max(0, r + Math.floor(k / 3) - 1));
          const cc = Math.min(cols - 1, Math.max(0, c + (k % 3) - 1));
          sum += raw[rr * cols + cc]! * BLUR[k]!;
        }
        this.target[r * cols + c] = sum / BLUR_TOTAL;
      }
    }
    const step = this.started ? Math.min(1, seconds / FOG_FADE_SECONDS) : 1;
    this.started = true;
    for (let i = 0; i < this.shown.length; i++) {
      this.shown[i]! += (this.target[i]! - this.shown[i]!) * step;
      this.pixels[i] = Math.round(this.shown[i]! * 255);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/**
 * 讓材質依世界座標讀取迷霧貼圖：看不到的地方變暗，同時褪色並偏向灰藍色，
 * 深色的地形（例如沼澤）才不會被看成迷霧。材質原本的 onBeforeCompile 會先執行。
 */
function shadeWithFog(material: MeshLambertMaterial, texture: DataTexture, size: Vector2): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  const tint = new Color(FOG_TINT);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.fogMap = { value: texture };
    shader.uniforms.fogSize = { value: size };
    shader.uniforms.fogTint = { value: tint };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vFogWorld;`)
      .replace(
        '#include <begin_vertex>',
        // 樹和灌木是一次畫很多棵，要先套上每一棵自己的位置
        `#include <begin_vertex>
vec4 fogPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
fogPos = instanceMatrix * fogPos;
#endif
vFogWorld = (modelMatrix * fogPos).xyz;`,
      );
    // Three.js 的 z 往南，sim 的 y 往北
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D fogMap;
uniform vec2 fogSize;
uniform vec3 fogTint;
varying vec3 vFogWorld;`)
      .replace(
        '#include <opaque_fragment>',
        `{
  float fogLight = texture2D(fogMap, vec2(vFogWorld.x, -vFogWorld.z) / fogSize).r;
  float fogLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
  outgoingLight = mix(outgoingLight, fogTint * fogLum * 1.25, clamp((1.0 - fogLight) * ${FOG_DESATURATE.toFixed(2)}, 0.0, ${FOG_TINT_MAX.toFixed(2)})) * fogLight;
}
#include <opaque_fragment>`,
      );
  };
  // 不同材質的 onBeforeCompile 內容不同，要分開編譯
  material.customProgramCacheKey = () => `${key}+fog`;
  material.needsUpdate = true;
}
