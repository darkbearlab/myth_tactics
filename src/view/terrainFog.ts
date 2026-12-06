import { Color, DataTexture, LinearFilter, RGBAFormat, UnsignedByteType, Vector2 } from 'three';
import type { Material, MeshLambertMaterial } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Obstacle } from '../sim/terrain/mapData';
import { FogLayers } from './fogLayers';
import type { BattleView } from '../sim/battle';
import type { FogView } from '../sim/vision';
import type { FogStyle } from '../sim/data/levelLayouts';
import { FOG_DESATURATE, FOG_FADE_SECONDS, FOG_TINT_MAX, FOG_SHADE, FOG_SHADE_BLACK, FOG_TINT, FOG_VOLUME } from './viewConfig';

/** 3×3 模糊的權重：中間最重，四邊次之，四角最輕 */
const BLUR = [1, 2, 1, 2, 4, 2, 1, 2, 1] as const;
const BLUR_TOTAL = 16;

/** 貼圖的四個通道：地形亮度、現在看得到、去過，第四個不用 */
const CHANNELS = 4;

/**
 * 戰爭迷霧的畫法（SPEC §3.6），只影響畫面，不改變誰看得到誰：
 * 1. 每個迷霧格子是一張小貼圖的一個像素（亮度、看得到、去過），顯示卡在格子之間平滑過渡；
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
  /**
   * 建築底下的格子：沒有人看得到實心建築的內部，所以這些格子照周圍一圈格子裡最清楚的狀態顯示，
   * 看得到建築的一面時，整棟建築就不會蓋著霧（只影響畫面，不改變誰看得到誰）
   */
  private readonly solidCells: { readonly cell: number; readonly from: readonly number[] }[];
  /** 視野外的立體霧片；沒有地形資料時不畫 */
  readonly layers: FogLayers | null;

  /** edged 是要畫出視野邊界線的材質（地面） */
  constructor(
    private readonly fog: FogView,
    materials: readonly Material[],
    style: FogStyle = 'dim',
    edged: readonly Material[] = [],
    terrain: TerrainQuery | null = null,
    veiled: readonly Material[] = [],
    solids: readonly Obstacle[] = [],
  ) {
    this.shades = style === 'black' ? FOG_SHADE_BLACK : FOG_SHADE;
    const n = fog.cols * fog.rows * CHANNELS;
    this.pixels = new Uint8Array(n);
    this.shown = new Float32Array(n);
    this.target = new Float32Array(n);
    this.texture = new DataTexture(this.pixels, fog.cols, fog.rows, RGBAFormat, UnsignedByteType);
    this.texture.magFilter = LinearFilter;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    // 寬度不一定是 4 的倍數
    this.texture.unpackAlignment = 1;
    const size = new Vector2(fog.cols * fog.cell, fog.rows * fog.cell);
    this.solidCells = solids.flatMap((o) => solidCells(fog, o));
    for (const m of materials) shadeWithFog(m as MeshLambertMaterial, this.texture, size, edged.includes(m), veiled.includes(m) && style !== 'black');
    // 全黑迷霧時，沒去過的地方不放霧片，霧片順著地形起伏會透露地形
    this.layers = terrain ? new FogLayers(terrain, this.texture, size, style === 'black') : null;
  }

  /** seconds 是實際經過的時間，暫停時迷霧也會淡入淡出 */
  update(view: BattleView, seconds: number): void {
    if (view.fog !== this.fog) return;
    const { cols, rows } = this.fog;
    const raw = new Float32Array(cols * rows * CHANNELS);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const state = this.fog.stateAt((c + 0.5) * this.fog.cell, (r + 0.5) * this.fog.cell);
        const i = (r * cols + c) * CHANNELS;
        raw[i] = this.shades[state]!;
        raw[i + 1] = state === 2 ? 1 : 0;
        raw[i + 2] = state >= 1 ? 1 : 0;
      }
    }
    for (const { cell, from } of this.solidCells) {
      for (let ch = 0; ch < 3; ch++) {
        let best = 0;
        for (const i of from) best = Math.max(best, raw[i * CHANNELS + ch]!);
        raw[cell * CHANNELS + ch] = best;
      }
    }
    // 模糊幾次，讓視野和迷霧的交界柔和
    let src: Float32Array = raw;
    for (let pass = 0; pass < FOG_VOLUME.blurPasses; pass++) {
      const out: Float32Array = pass === FOG_VOLUME.blurPasses - 1 ? this.target : new Float32Array(raw.length);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          for (let ch = 0; ch < 3; ch++) {
            let sum = 0;
            for (let k = 0; k < 9; k++) {
              const rr = Math.min(rows - 1, Math.max(0, r + Math.floor(k / 3) - 1));
              const cc = Math.min(cols - 1, Math.max(0, c + (k % 3) - 1));
              sum += src[(rr * cols + cc) * CHANNELS + ch]! * BLUR[k]!;
            }
            out[(r * cols + c) * CHANNELS + ch] = sum / BLUR_TOTAL;
          }
        }
      }
      src = out;
    }
    const step = this.started ? Math.min(1, seconds / FOG_FADE_SECONDS) : 1;
    this.started = true;
    for (let i = 0; i < this.shown.length; i++) {
      this.shown[i]! += (this.target[i]! - this.shown[i]!) * step;
      this.pixels[i] = Math.round(this.shown[i]! * 255);
    }
    this.texture.needsUpdate = true;
    this.layers?.update(seconds);
  }

  dispose(): void {
    this.texture.dispose();
    this.layers?.dispose();
  }
}

/**
 * 建築底下的每一格，照建築外面最近的一圈格子顯示：長城牆只有看得到的那一段不蓋霧，
 * 大的主塔看得到一面時，靠那一面的一半先清楚，模糊後整棟過渡得很自然
 */
function solidCells(fog: FogView, o: Obstacle): { cell: number; from: number[] }[] {
  const inside: { i: number; x: number; y: number }[] = [];
  const ring: { i: number; x: number; y: number }[] = [];
  const pad = fog.cell * 1.5;
  const c0 = Math.max(0, Math.floor((o.x - pad) / fog.cell));
  const c1 = Math.min(fog.cols - 1, Math.floor((o.x + o.w + pad) / fog.cell));
  const r0 = Math.max(0, Math.floor((o.y - pad) / fog.cell));
  const r1 = Math.min(fog.rows - 1, Math.floor((o.y + o.h + pad) / fog.cell));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const x = (c + 0.5) * fog.cell;
      const y = (r + 0.5) * fog.cell;
      const within = (m: number) => x >= o.x - m && x <= o.x + o.w + m && y >= o.y - m && y <= o.y + o.h + m;
      if (within(0)) inside.push({ i: r * fog.cols + c, x, y });
      else if (within(pad)) ring.push({ i: r * fog.cols + c, x, y });
    }
  }
  if (ring.length === 0) return [];
  return inside.map((p) => {
    const dist = ring.map((q) => Math.hypot(q.x - p.x, q.y - p.y));
    const near = Math.min(...dist) + fog.cell * 1.5;
    return { cell: p.i, from: ring.filter((_, k) => dist[k]! <= near).map((q) => q.i) };
  });
}

/**
 * 讓材質依世界座標讀取迷霧貼圖：看不到的地方變暗，同時褪色並偏向灰藍色，
 * 深色的地形（例如沼澤）才不會被看成迷霧。材質原本的 onBeforeCompile 會先執行。
 */
/**
 * veil：自己蓋上一層和霧片同色的薄霧。用在寫入深度的樹冠（2026-12-06）：霧片是貼地的薄片，
 * 樹冠比霧片高又會擋住後面的霧片，不另外加霧的話在迷霧裡會變成黑色的錐子。
 * 全黑迷霧時不加（沒去過的地方本來就全黑）。
 */
function shadeWithFog(material: MeshLambertMaterial, texture: DataTexture, size: Vector2, edge: boolean, veil = false): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  const tint = new Color(FOG_TINT);
  const E = FOG_VOLUME.edge;
  const edgeColor = new Color(E.color);
  const veilColor = new Color(FOG_VOLUME.color);
  const V = FOG_VOLUME.veil;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.fogMap = { value: texture };
    shader.uniforms.fogSize = { value: size };
    shader.uniforms.fogTint = { value: tint };
    shader.uniforms.fogEdge = { value: edgeColor };
    shader.uniforms.fogVeil = { value: veilColor };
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
uniform vec3 fogEdge;
uniform vec3 fogVeil;
varying vec3 vFogWorld;`)
      .replace(
        '#include <opaque_fragment>',
        `{
  vec4 fogTex = texture2D(fogMap, vec2(vFogWorld.x, -vFogWorld.z) / fogSize);
  float fogLight = fogTex.r;
  float fogLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
  outgoingLight = mix(outgoingLight, fogTint * fogLum * 1.25, clamp((1.0 - fogLight) * ${FOG_DESATURATE.toFixed(2)}, 0.0, ${FOG_TINT_MAX.toFixed(2)})) * fogLight;
${veil ? `  // 看不到的地方蓋上薄霧：去過的淡一點，沒去過的濃一點
  float fogHidden = 1.0 - fogTex.g;
  outgoingLight = mix(outgoingLight, fogVeil, fogHidden * fogHidden * mix(${V.unexplored.toFixed(3)}, ${V.seen.toFixed(3)}, fogTex.b));
` : ''}${edge ? `  // 視野邊界：看得到的程度剛好一半的地方畫一條固定螢幕寬度的線，內側亮一點、外側暗一點
  float fogVis = fogTex.g;
  float fogW = max(fwidth(fogVis), 1e-4);
  float fogLine = 1.0 - smoothstep(0.0, ${E.pixels.toFixed(2)}, abs(fogVis - 0.5) / fogW);
  float fogBand = smoothstep(0.5, 0.15, abs(fogVis - 0.5));
  outgoingLight *= 1.0 + (fogVis > 0.5 ? ${E.inner.toFixed(2)} : -${E.outer.toFixed(2)}) * fogBand;
  outgoingLight = mix(outgoingLight, fogEdge, fogLine * ${(E.line ? E.alpha : 0).toFixed(2)} * step(0.02, fogTex.b));` : ''}
}
#include <opaque_fragment>`,
      );
  };
  // 不同材質的 onBeforeCompile 內容不同，要分開編譯
  material.customProgramCacheKey = () => `${key}+fog${edge ? '+edge' : ''}${veil ? '+veil' : ''}`;
  material.needsUpdate = true;
}
