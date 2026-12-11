import { BufferAttribute } from 'three';
import type { BufferGeometry, Material } from 'three';
import { SURFACE } from './viewConfig';

/**
 * 場景的材質紋理（SPEC §10.5，設計師在 2026-12-11 同意「先改材質」）：不用貼圖，
 * 在著色器裡用世界座標算出石塊、石板瓦、茅草、灰泥、木紋和泥土的明暗，乘在原本的顏色上。
 * 同一個位置每次算出來都一樣，相鄰的房子也不會重複；只影響畫面。
 */
export const SURFACE_KIND = { plain: 0, masonry: 1, slate: 2, thatch: 3, plaster: 4, wood: 5, earth: 6, rock: 7 } as const;
export type SurfaceKind = (typeof SURFACE_KIND)[keyof typeof SURFACE_KIND];

/** 每個頂點的材質種類（屬性 surfaceKind） */
export function setSurface(geometry: BufferGeometry, kind: SurfaceKind): void {
  const n = geometry.getAttribute('position').count;
  geometry.setAttribute('surfaceKind', new BufferAttribute(new Float32Array(n).fill(kind), 1));
}

const S = SURFACE;
const f = (v: number): string => v.toFixed(3);

/** 著色器的雜訊和各種紋理；回傳乘在顏色上的倍數 */
const GLSL = /* glsl */ `
float sfHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sfHash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float sfNoise(vec2 p) {
  vec2 i = floor(p); vec2 u = fract(p); u = u * u * (3.0 - 2.0 * u);
  return mix(mix(sfHash(i), sfHash(i + vec2(1.0, 0.0)), u.x), mix(sfHash(i + vec2(0.0, 1.0)), sfHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float sfNoise3(vec3 p) {
  vec3 i = floor(p); vec3 u = fract(p); u = u * u * (3.0 - 2.0 * u);
  float a = mix(mix(sfHash3(i), sfHash3(i + vec3(1, 0, 0)), u.x), mix(sfHash3(i + vec3(0, 1, 0)), sfHash3(i + vec3(1, 1, 0)), u.x), u.y);
  float b = mix(mix(sfHash3(i + vec3(0, 0, 1)), sfHash3(i + vec3(1, 0, 1)), u.x), mix(sfHash3(i + vec3(0, 1, 1)), sfHash3(i + vec3(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
float sfFbm(vec2 p) { return 0.5 * sfNoise(p) + 0.3 * sfNoise(p * 2.03 + 7.1) + 0.2 * sfNoise(p * 4.1 + 3.7); }

// 石塊：一排排錯開、大小不一的粗石，灰縫較暗；每塊深淺不同，邊緣稍暗（看起來有厚度）
float sfMasonry(vec2 uv) {
  vec2 cell = vec2(${f(S.stone[0])}, ${f(S.stone[1])});
  float y = uv.y + 0.07 * cell.y * (sfNoise(vec2(uv.x * 0.9, 1.3)) - 0.5) * 4.0;
  float row = floor(y / cell.y);
  float x = uv.x / cell.x + 0.5 * mod(row, 2.0) + 0.37 * sfHash(vec2(row, 3.0)) + 0.35 * sfNoise(vec2(uv.x * 0.8, row * 1.7));
  vec2 id = vec2(floor(x), row);
  vec2 g = vec2(fract(x) * cell.x, fract(y / cell.y) * cell.y);
  float edge = min(min(g.x, cell.x - g.x), min(g.y, cell.y - g.y));
  float mortar = smoothstep(0.0, ${f(S.mortar)}, edge);
  float bevel = mix(0.8, 1.0, smoothstep(0.0, 0.1, edge));
  float tint = 0.84 + 0.28 * sfHash(id);
  float chip = 0.9 + 0.16 * sfNoise(uv * 7.0);
  return mix(${f(S.mortarShade)}, tint * chip * bevel, mortar);
}
// 石板瓦：一排排橫的瓦片，每排下緣有陰影
float sfSlate(vec2 uv) {
  float rowH = ${f(S.slateRow)};
  float row = floor(uv.y / rowH);
  float x = uv.x / ${f(S.slateWidth)} + 0.5 * mod(row, 2.0);
  float v = fract(uv.y / rowH);
  float lip = mix(0.62, 1.0, smoothstep(0.0, 0.3, v));
  float gap = smoothstep(0.0, 0.06, min(fract(x), 1.0 - fract(x)));
  float tint = 0.85 + 0.25 * sfHash(vec2(floor(x), row));
  return lip * mix(0.7, 1.0, gap) * tint;
}
// 茅草：沿著屋面往下的草束，一層層疊上去
float sfThatch(vec2 uv) {
  float strands = 0.75 + 0.4 * sfNoise(vec2(uv.x * 14.0, uv.y * 1.2));
  float layer = mix(0.72, 1.0, smoothstep(0.0, 0.25, fract(uv.y / ${f(S.thatchLayer)})));
  return strands * layer * (0.9 + 0.2 * sfFbm(uv * 0.8));
}
// 灰泥：大塊的深淺和斑駁
float sfPlaster(vec2 uv) {
  return 0.88 + 0.16 * sfFbm(uv * 1.3) + 0.06 * sfNoise(uv * 11.0);
}
// 木頭：細長的紋路和幾個結
float sfWood(vec3 p) {
  float grain = sfNoise3(p * vec3(1.2, 9.0, 1.2)) * 0.5 + sfNoise3(p * vec3(9.0, 1.2, 9.0)) * 0.5;
  return 0.78 + 0.34 * grain;
}
float sfEarth(vec2 uv) { return 0.8 + 0.3 * sfFbm(uv * 1.7); }
// 假的凹凸：用螢幕上相鄰像素的高低差把法線斜過去（不用法線貼圖）
vec3 sfBump(vec3 pos, vec3 n, float h) {
  vec3 sx = dFdx(pos);
  vec3 sy = dFdy(pos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - grad);
}
float sfRock(vec3 p) { return 0.78 + 0.3 * sfNoise3(p * 1.6) + 0.12 * sfNoise3(p * 7.0); }

// 這一點的紋理高低（0～1），由 sfPattern 順便算出來，給假的凹凸用
float sfHeight = 0.5;
float sfPattern(float kind, vec3 p, vec3 n) {
  // 平面投影：頂面用 xz；牆面和斜面用「沿著牆的水平方向」和高度
  vec2 h = n.xz;
  float hl = length(h);
  vec2 along = hl > 0.1 ? vec2(-h.y, h.x) / hl : vec2(1.0, 0.0);
  vec2 uv = abs(n.y) > 0.92 ? p.xz : vec2(dot(p.xz, along), p.y);
  float k = floor(kind + 0.5);
  float v = 1.0;
  if (k == 1.0) v = sfMasonry(uv);
  else if (k == 2.0) v = sfSlate(uv);
  else if (k == 3.0) v = sfThatch(uv);
  else if (k == 4.0) v = sfPlaster(uv);
  else if (k == 5.0) v = sfWood(p);
  else if (k == 6.0) v = sfEarth(uv);
  else if (k == 7.0) v = sfRock(p);
  else v = 0.94 + 0.1 * sfNoise(uv * 3.0);
  sfHeight = v;
  // 大範圍的深淺（同一面牆不會整片一樣）和牆面往下的雨痕
  float macro = 0.9 + 0.2 * sfFbm(p.xz * 0.12 + p.y * 0.05);
  float streak = abs(n.y) < 0.5 ? 1.0 - ${f(S.streaks)} * smoothstep(0.55, 0.9, sfNoise(vec2(uv.x * 3.0, uv.y * 0.25))) : 1.0;
  return mix(1.0, v * macro * streak, ${f(S.strength)});
}
`;

/**
 * 讓材質套上紋理。kind 是整個材質用的種類；不給就讀每個頂點的 surfaceKind 屬性（合成一個網格的建築）。
 * 原本的 onBeforeCompile 會先執行；之後再加的（挖洞、霧）也照樣串接。
 */
export function applySurface<M extends Material>(material: M, kind?: SurfaceKind): M {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    const perVertex = kind === undefined;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
${perVertex ? 'attribute float surfaceKind;' : ''}
varying float vSurfKind;
varying vec3 vSurfPos;
varying vec3 vSurfNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vSurfKind = ${perVertex ? 'surfaceKind' : `${kind}.0`};
  vec4 sw = vec4(transformed, 1.0);
  vec3 sn = objectNormal;
#ifdef USE_INSTANCING
  sw = instanceMatrix * sw;
  sn = mat3(instanceMatrix) * sn;
#endif
  vSurfPos = (modelMatrix * sw).xyz;
  vSurfNormal = normalize(mat3(modelMatrix) * sn);
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vSurfKind;
varying vec3 vSurfPos;
varying vec3 vSurfNormal;
${GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= sfPattern(vSurfKind, vSurfPos, normalize(vSurfNormal));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // 遠處像素太粗，凹凸會閃，所以漸漸拿掉
  float sfFade = 1.0 - smoothstep(${f(S.bumpFade[0])}, ${f(S.bumpFade[1])}, length(vViewPosition));
  normal = sfBump(-vViewPosition, normal, sfHeight * ${f(S.bump)} * sfFade);
}`);
  };
  material.customProgramCacheKey = () => `${key}+surface${kind ?? 'v'}`;
  material.needsUpdate = true;
  return material;
}
