import { Color, DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector2, Vector3 } from 'three';
import type { MeshLambertMaterial } from 'three';
import type { GroundBake } from './groundBake';
import { toThree } from './coords';
import { GROUND_LOOK, LIGHT } from './viewConfig';

/** 數字轉成 GLSL 的浮點數字面值 */
const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : String(n));

const NOISE = /* glsl */ `
float gHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 q = fract(p); vec2 u = q * q * (3.0 - 2.0 * q);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float gFbm(vec2 p) { float v = 0.0; float a = 0.5; for (int k = 0; k < 4; k++) { v += a * gNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v / 0.9375; }
float gRipple(vec2 p, float t) { return gNoise(p + vec2(t, t * 0.7)) + 0.5 * gNoise(p * 2.3 - vec2(t * 1.3, 0.0)); }
`;

/**
 * 地面外觀（只影響畫面）：在地形材質裡疊上
 * 地面深淺和泥土小塊、陡坡岩石色、柔邊的地表顏色、水邊濕泥、沼澤積水、環境遮蔽，以及水面隨鏡頭角度變化的反光。
 * 雜訊都用世界座標計算，所以每次載入都一樣。
 */
export class GroundLook {
  private readonly textures: DataTexture[];
  private readonly time = { value: 0 };

  constructor(material: MeshLambertMaterial, bake: GroundBake) {
    const L = GROUND_LOOK;
    const paint = new DataTexture(bake.paint, bake.cols, bake.rows, RGBAFormat, UnsignedByteType);
    paint.colorSpace = SRGBColorSpace;
    const detail = new DataTexture(bake.detail, bake.cols, bake.rows, RGBAFormat, UnsignedByteType);
    this.textures = [paint, detail];
    for (const t of this.textures) {
      t.magFilter = LinearFilter;
      t.minFilter = LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
    }
    const sun = toThree(LIGHT.sunFrom, new Vector3()).normalize();
    const uniforms = {
      groundPaint: { value: paint },
      groundDetail: { value: detail },
      groundSize: { value: new Vector2(bake.cols * L.texel, bake.rows * L.texel) },
      groundTime: this.time,
      groundSun: { value: sun },
      groundSunColor: { value: new Color(LIGHT.sunColor).multiplyScalar(LIGHT.sunIntensity) },
      groundDirt: { value: new Color(L.dirt) },
      groundRock: { value: new Color(L.rock) },
      groundPuddle: { value: new Color(L.puddle) },
      groundSky: { value: new Color(L.sheen.sky) },
    };
    const S = L.sheen;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D groundPaint;
uniform sampler2D groundDetail;
uniform vec2 groundSize;
uniform float groundTime;
uniform vec3 groundSun;
uniform vec3 groundSunColor;
uniform vec3 groundDirt;
uniform vec3 groundRock;
uniform vec3 groundPuddle;
uniform vec3 groundSky;
varying vec3 vGroundWorld;
${NOISE}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
// Three.js 的 z 往南，sim 的 y 往北
vec2 gp = vec2(vGroundWorld.x, -vGroundWorld.z);
vec2 guv = gp / groundSize;
vec4 gPaint = texture2D(groundPaint, guv);
vec4 gDetail = texture2D(groundDetail, guv);
float gSmall = gFbm(gp * 0.45);
vec3 gBase = diffuseColor.rgb * (1.0 + ${f(L.grassVariation)} * (gFbm(gp * 0.06) * 2.0 - 1.0));
gBase = mix(gBase, groundDirt * (0.85 + 0.3 * gSmall), smoothstep(0.58, 0.72, gFbm(gp * 0.18 + 31.0)) * ${f(L.dirtAmount)});
vec3 gNormal = normalize(cross(dFdx(vGroundWorld), dFdy(vGroundWorld)));
gBase = mix(gBase, groundRock * (0.85 + 0.3 * gSmall), 1.0 - smoothstep(${f(L.rockSlope[1])}, ${f(L.rockSlope[0])}, abs(gNormal.y)));
gBase *= mix(1.0, ${f(L.wetDarken)}, gDetail.r * (1.0 - gPaint.a));
gBase = mix(gBase, gPaint.rgb, gPaint.a);
gBase *= mix(1.0, 0.88 + 0.24 * gSmall, gDetail.b);
float gPuddle = gDetail.b * smoothstep(${f(L.puddleThreshold)}, ${f(L.puddleThreshold + 0.05)}, gFbm(gp * 0.5 + 7.0));
gBase = mix(gBase, groundPuddle, gPuddle * 0.85);
float gWater = max(gDetail.g, gPuddle * 0.5);
diffuseColor.rgb = gBase * gDetail.a;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `{
  // 水面反光：用會流動的雜訊當波紋，反射太陽和天空；鏡頭角度改變時亮點會移動
  vec2 rp = gp / ${f(S.rippleScale)};
  float t = groundTime * ${f(S.rippleSpeed)};
  float h0 = gRipple(rp, t);
  float hx = gRipple(rp + vec2(0.15, 0.0), t);
  float hy = gRipple(rp + vec2(0.0, 0.15), t);
  vec3 wn = normalize(vec3(-(hx - h0) * 0.8, 1.0, (hy - h0) * 0.8));
  vec3 V = normalize(cameraPosition - vGroundWorld);
  vec3 H = normalize(groundSun + V);
  float spec = pow(max(dot(wn, H), 0.0), ${f(S.shininess)});
  float fres = pow(1.0 - max(dot(wn, V), 0.0), 3.0);
  outgoingLight = mix(outgoingLight, groundSky * 0.55, fres * ${f(S.fresnel)} * gWater);
  outgoingLight += groundSunColor * spec * ${f(S.strength)} * gWater;
}
#include <opaque_fragment>`,
        );
    };
    material.customProgramCacheKey = () => 'ground-look';
    material.needsUpdate = true;
  }

  /** seconds 是實際經過的時間；暫停時水面仍會流動 */
  update(seconds: number): void {
    this.time.value = (this.time.value + seconds) % 1000;
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
  }
}
