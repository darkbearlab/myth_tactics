import {
  BufferAttribute, BufferGeometry, Color, DepthStencilFormat, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, OrthographicCamera,
  ShaderMaterial, UnsignedInt248Type, Vector2, WebGLRenderTarget,
} from 'three';
import type { PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three';
import { PainterlyPass } from 'painterly-pass';
import { GRADE_GLSL } from './postPass';
import { PAINT, PAINT_LAYER, PAINT_MAX_RADIUS, PAINT_PLAIN_WORLD, PAINT_STYLES, PAINT_UNIT_STYLES } from './viewConfig';
import type { PaintBrush, PaintChoice, PaintStyle, PaintUnitChoice, PaintUnitStyle } from './viewConfig';

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** 共用的小雜訊函式 */
const NOISE_GLSL = /* glsl */ `
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
/** 平面上的不規則色塊：回傳最近那個隨機點的格子編號（z 是 layer） */
vec3 blotch(vec2 q, float layer) {
  vec2 base = floor(q);
  float best = 1e9;
  vec2 id = base;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = base + vec2(float(x), float(y));
      vec2 o = vec2(hash3(vec3(g, layer)), hash3(vec3(g, layer + 31.0)));
      vec2 d = g + o - q;
      float dd = dot(d, d);
      if (dd < best) { best = dd; id = g; }
    }
  }
  return vec3(id, layer);
}
float valueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`;

/**
 * 藏色（設計師在 2026-12-10 說明）：灰度相同、色相不同的色塊夾在畫面裡，畫面才不單一。
 * 藏的顏色取色環三角的另外兩色：把原色的色相轉 120° 或 240°（繞灰軸轉 120° 剛好是 RGB 互換），
 * 彩度拉高一點（陰沉的畫面原色接近灰，不拉的話轉了也看不出來），再換算回原本的亮度。
 * 只有一部分色塊藏色，每一塊整塊同一個顏色，形狀才完整。
 */
const HIDDEN_COLOR_GLSL = /* glsl */ `
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
uniform float chroma;
vec3 hiddenColor(vec3 c, float h, float k) {
  float l = dot(c, LUMA);
  vec3 turned = h < 0.5 ? c.gbr : c.brg;
  vec3 tint = vec3(dot(turned, LUMA)) + (turned - vec3(dot(turned, LUMA))) * chroma;
  vec3 target = tint * (l / max(dot(tint, LUMA), 1e-5));
  return mix(c, max(target, vec3(0.0)), k);
}`;

/**
 * 世界：用深度還原每一點在世界上的位置，切成跟著地面走的一塊塊色塊。
 * 每一塊從旁邊幾個像素外取色（色塊會超出物件的邊緣），再加明暗和藏色。
 */
const WORLD_NOISE = /* glsl */ `
uniform sampler2D src;
uniform sampler2D depth;
uniform mat4 unproject;
uniform mat4 viewProjection;
uniform vec2 pixels;
uniform float amount;
uniform float size;
uniform float stretch;
uniform float direction;
uniform float bleed;
uniform float tint;
uniform float share;
varying vec2 vUv;
${NOISE_GLSL}
${HIDDEN_COLOR_GLSL}
void main() {
  float d = texture2D(depth, vUv).r;
  if (d >= 1.0) { gl_FragColor = vec4(texture2D(src, vUv).rgb, 0.0); return; }
  vec4 w = unproject * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 p = w.xyz / w.w;
  // 色塊朝同一個方向（像同一隻手畫的；方向由鏡頭換算，畫面上看起來角度固定）。不能讓角度隨位置變：繞著原點轉的座標在遠處會扭成漩渦
  vec2 dir = vec2(cos(direction), sin(direction));
  vec2 q = vec2(dot(p.xz, dir) / stretch, dot(p.xz, vec2(-dir.y, dir.x))) / size;
  float level = floor(p.y / size);
  // 不規則的色塊（最近的隨機點決定屬於哪一塊），一層就好，疊兩層會碎
  vec3 cell = blotch(q, level);
  float n = hash3(cell);
  // 這一塊從哪裡取色：整塊同一個偏移，色塊會超出物件的邊緣
  vec2 offset = (vec2(hash3(cell + 3.1), hash3(cell + 7.7)) - 0.5) * 2.0 * bleed;
  vec4 c = texture2D(src, vUv + offset / pixels);
  // alpha 存色塊在畫面上的方向（0～1 對應 0～180 度），給筆觸方向那一步參考
  vec4 c0 = viewProjection * vec4(p, 1.0);
  vec4 c1 = viewProjection * vec4(p + vec3(dir.x, 0.0, dir.y) * 0.5, 1.0);
  vec2 sd = (c1.xy / c1.w - c0.xy / c0.w) * pixels;
  float angle = mod(atan(sd.y, sd.x), 3.14159265) / 3.14159265;
  // 明暗：每一塊一個深淺，再加很大片的深淺變化
  float tone = valueNoise(p * 0.3 + 11.0) - 0.5;
  vec3 rgb = c.rgb * (1.0 + amount * ((n - 0.5) * 2.0 + tone));
  // 藏色：只有一部分色塊藏色，整塊同一個程度
  float pick = hash3(cell + 13.0);
  float k = pick < share ? tint : 0.0;
  gl_FragColor = vec4(hiddenColor(rgb, hash3(cell + 17.0), k), angle);
}`;

/**
 * 人物：畫面上的不規則色塊，每塊從旁邊取色（色塊會超出輪廓，方塊感被打散），加明暗，一部分色塊藏色。
 * 雜訊每隔一段時間換一次（seed），像手繪動畫一樣微微跳動。
 */
const MOVING_NOISE = /* glsl */ `
uniform sampler2D src;
uniform float amount;
uniform float size;
uniform float seed;
uniform float bleed;
uniform float tint;
uniform float share;
uniform vec2 pixels;
varying vec2 vUv;
${NOISE_GLSL}
${HIDDEN_COLOR_GLSL}
void main() {
  vec2 q = vUv * pixels / size;
  vec3 cell = blotch(q, seed);
  vec2 offset = (vec2(hash3(cell + 3.1), hash3(cell + 7.7)) - 0.5) * 2.0 * bleed;
  vec4 c = texture2D(src, vUv + offset / pixels);
  vec3 rgb = c.rgb * (1.0 + amount * (hash3(cell) - 0.5) * 2.0);
  float k = hash3(cell + 13.0) < share ? tint : 0.0;
  gl_FragColor = vec4(hiddenColor(rgb, hash3(cell + 17.0), k), c.a);
}`;

/** 結構張量：每一點的顏色往哪個方向變化最大，用來決定筆觸方向 */
const TENSOR = /* glsl */ `
uniform sampler2D src;
uniform vec2 texel;
uniform bool opaque;
varying vec2 vUv;
vec3 at(float x, float y) { vec4 c = texture2D(src, vUv + vec2(x, y) * texel); return opaque ? c.rgb : c.rgb + vec3(c.a); }
void main() {
  vec3 gx = (-1.0 * at(-1.0, -1.0) - 2.0 * at(-1.0, 0.0) - 1.0 * at(-1.0, 1.0) + 1.0 * at(1.0, -1.0) + 2.0 * at(1.0, 0.0) + 1.0 * at(1.0, 1.0)) / 4.0;
  vec3 gy = (-1.0 * at(-1.0, -1.0) - 2.0 * at(0.0, -1.0) - 1.0 * at(1.0, -1.0) + 1.0 * at(-1.0, 1.0) + 2.0 * at(0.0, 1.0) + 1.0 * at(1.0, 1.0)) / 4.0;
  gl_FragColor = vec4(dot(gx, gx), dot(gy, gy), dot(gx, gy), 1.0);
}`;

/** 張量先模糊（分兩次，橫的和直的）；直的那次順便算出筆觸方向和拉長程度 */
const BLUR = /* glsl */ `
uniform sampler2D src;
uniform vec2 step;
uniform float sigma;
uniform bool finish;
uniform sampler2D hint;
uniform bool useHint;
uniform float minStretch;
varying vec2 vUv;
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -6; i <= 6; i++) {
    float x = float(i);
    float w = exp(-0.5 * x * x / (sigma * sigma));
    sum += texture2D(src, vUv + step * x) * w;
    total += w;
  }
  vec3 g = sum.xyz / total;
  if (!finish) { gl_FragColor = vec4(g, 1.0); return; }
  float E = g.x, G = g.y, F = g.z;
  float root = sqrt((E - G) * (E - G) + 4.0 * F * F);
  float l1 = 0.5 * (E + G + root);
  float l2 = 0.5 * (E + G - root);
  vec2 t = vec2(l1 - E, -F);
  t = length(t) > 0.0 ? normalize(t) : vec2(0.0, 1.0);
  float A = l1 + l2 > 0.0 ? (l1 - l2) / (l1 + l2) : 0.0;
  if (useHint) {
    // 平滑、低對比的地方照指定的筆觸方向；樹和建築這種明顯的邊緣才順著邊緣走（不然會在霧上繞出漩渦）
    float h = texture2D(hint, vUv).a * 3.14159265;
    vec2 d = vec2(cos(h), sin(h));
    float edge = smoothstep(0.35, 0.85, A) * smoothstep(1e-5, 4e-4, l1);
    if (dot(d, t) < 0.0) t = -t;
    t = normalize(mix(d, t, edge) + vec2(1e-6, 0.0));
    A = max(A * edge, minStretch);
  }
  gl_FragColor = vec4(t, A, 1.0);
}`;

/**
 * 方向性 Kuwahara（Kyprianidis 等人的多項式權重版本）：取樣範圍是順著筆觸方向拉長的橢圓，分成 8 個扇形，
 * 顏色越一致的扇形權重越大。權重和「最一致的那塊」相比，所以暗、低對比的畫面也不會變成平均模糊。
 * 透明的地方（人物層的背景）也算進去，人物的方塊硬邊會被抹成筆觸。
 */
const KUWAHARA = /* glsl */ `
uniform sampler2D src;
uniform sampler2D flow;
uniform vec2 texel;
uniform float radius;
uniform float sharpness;
uniform float anisotropy;
uniform bool opaque;
varying vec2 vUv;
const int MAXR = ${PAINT_MAX_RADIUS};
void main() {
  vec3 t = texture2D(flow, vUv).xyz;
  float a = radius * clamp((anisotropy + t.z) / anisotropy, 0.1, 2.0);
  float b = radius * clamp(anisotropy / (anisotropy + t.z), 0.1, 2.0);
  float cosP = t.x;
  float sinP = t.y;
  mat2 SR = mat2(0.5 / a, 0.0, 0.0, 0.5 / b) * mat2(cosP, -sinP, sinP, cosP);
  int maxX = int(min(float(MAXR), sqrt(a * a * cosP * cosP + b * b * sinP * sinP)));
  int maxY = int(min(float(MAXR), sqrt(a * a * sinP * sinP + b * b * cosP * cosP)));
  const float zeta = 2.0 / 2.0;
  const float zeroCross = 0.58;
  float sinZ = sin(zeroCross);
  float eta = (zeta + cos(zeroCross)) / (sinZ * sinZ);
  vec4 m[8];
  vec4 s[8];
  float wsum[8];
  for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec4(0.0); wsum[k] = 0.0; }
  for (int j = -MAXR; j <= MAXR; j++) {
    if (j < -maxY || j > maxY) continue;
    for (int i = -MAXR; i <= MAXR; i++) {
      if (i < -maxX || i > maxX) continue;
      vec2 v = SR * vec2(float(i), float(j));
      if (dot(v, v) > 0.25) continue;
      vec4 c = texture2D(src, vUv + vec2(float(i), float(j)) * texel);
      if (opaque) c.a = 1.0;
      float w[8];
      float sum = 0.0;
      float z;
      float vxx = zeta - eta * v.x * v.x;
      float vyy = zeta - eta * v.y * v.y;
      z = max(0.0, v.y + vxx); w[0] = z * z; sum += w[0];
      z = max(0.0, -v.x + vyy); w[2] = z * z; sum += w[2];
      z = max(0.0, -v.y + vxx); w[4] = z * z; sum += w[4];
      z = max(0.0, v.x + vyy); w[6] = z * z; sum += w[6];
      vec2 r = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
      vxx = zeta - eta * r.x * r.x;
      vyy = zeta - eta * r.y * r.y;
      z = max(0.0, r.y + vxx); w[1] = z * z; sum += w[1];
      z = max(0.0, -r.x + vyy); w[3] = z * z; sum += w[3];
      z = max(0.0, -r.y + vxx); w[5] = z * z; sum += w[5];
      z = max(0.0, r.x + vyy); w[7] = z * z; sum += w[7];
      float g = exp(-3.125 * dot(v, v)) / max(sum, 1e-6);
      for (int k = 0; k < 8; k++) {
        float wk = w[k] * g;
        m[k] += c * wk;
        s[k] += c * c * wk;
        wsum[k] += wk;
      }
    }
  }
  // 每個扇形的平均色和變化量；權重和最一致的扇形相比
  float sig[8];
  float least = 1e9;
  for (int k = 0; k < 8; k++) {
    float n = max(wsum[k], 1e-6);
    m[k] /= n;
    vec4 v4 = abs(s[k] / n - m[k] * m[k]);
    sig[k] = sqrt(v4.r + v4.g + v4.b + v4.a);
    if (wsum[k] > 1e-6) least = min(least, sig[k]);
  }
  vec4 outC = vec4(0.0);
  float outW = 0.0;
  for (int k = 0; k < 8; k++) {
    if (wsum[k] <= 1e-6) continue;
    float wk = pow((least + 1e-4) / (sig[k] + 1e-4), sharpness);
    outC += m[k] * wk;
    outW += wk;
  }
  vec4 result = outW > 0.0 ? outC / outW : texture2D(src, vUv);
  if (opaque) result.a = 1.0;
  gl_FragColor = result;
}`;

/** 合成：厚塗的世界、厚塗的人物、清楚的遊戲標記，再加畫布紋理和調色 */
const COMPOSE = /* glsl */ `
uniform sampler2D world;
uniform sampler2D moving;
uniform sampler2D marks;
uniform float grain;
uniform float grainScale;
uniform float impasto;
uniform float unitEdge;
uniform float scale;
uniform float paper;
uniform bool heckelWorld;
uniform bool heckelUnits;
uniform sampler2D fog;
uniform bool useFog;
uniform vec2 pixels;
varying vec2 vUv;
${NOISE_GLSL}
${GRADE_GLSL}
/** Heckel 教學最後一步的顏色：明暗分 16 階、兩點對映、加飽和、ACES */
vec3 heckelColor(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  float q = clamp(floor(l * 15.0 + 0.5) / 15.0, 0.2, 0.7);
  c = q < 0.5 ? mix(vec3(0.1), c, q * 2.0) : mix(c, vec3(1.0), (q - 0.5) * 2.0);
  float lw = dot(c, vec3(0.2125, 0.7154, 0.0721));
  c = max(mix(vec3(lw), c, 1.5), vec3(0.0));
  return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
}
float lumAt(vec2 uv) { return log(dot(texture2D(world, uv).rgb, vec3(0.2126, 0.7152, 0.0722)) + 0.02); }
void main() {
  vec3 c = texture2D(world, vUv).rgb;
  // 顏料的厚度：亮度的坡度朝左上（光的方向）就亮、反過來就暗，筆觸和刮刀的邊緣會浮起來
  if (impasto > 0.0) {
    vec2 d = scale * 1.5 / pixels;
    vec2 g = vec2(lumAt(vUv + vec2(d.x, 0.0)) - lumAt(vUv - vec2(d.x, 0.0)), lumAt(vUv + vec2(0.0, d.y)) - lumAt(vUv - vec2(0.0, d.y)));
    float shade = dot(g, vec2(-0.7071, 0.7071));
    c *= 1.0 + clamp(shade * impasto, -0.35, 0.35);
  }
  vec4 u = texture2D(moving, vUv);
  float ua = clamp(u.a, 0.0, 1.0);
  vec3 ur = u.rgb;
  // 人物朝左上的邊緣提亮、顏色稍微飽和（像畫家在盔甲和布料的受光面點的亮色）
  if (unitEdge > 0.0 && ua > 0.0) {
    vec2 o = scale * 1.5 / pixels;
    float lit = ua * (1.0 - texture2D(moving, vUv + vec2(-o.x, o.y)).a);
    float l = dot(ur, vec3(0.2126, 0.7152, 0.0722));
    ur = mix(vec3(l), ur, 1.0 + 0.35 * unitEdge);
    ur = ur * (1.0 + unitEdge * lit * 1.6) + unitEdge * lit * 0.05 * ua;
  }
  // 世界和人物分開調色（Heckel 的顏色處理可以只套在其中一個）；Heckel 的顏色是對螢幕色彩做的，所以先照常調色再套
  vec3 graded = grade(c, vUv);
  if (heckelWorld) graded = heckelColor(graded);
  if (ua > 0.0) {
    vec3 unit = grade(max(ur, vec3(0.0)) / ua, vUv);
    if (heckelUnits) unit = heckelColor(unit);
    graded = mix(graded, unit, ua);
  }
  // 畫布紋理：固定在畫面上，很淡的橫直織紋加細雜訊
  vec2 px = vUv * pixels / grainScale;
  float weave = sin(px.x * 3.1416) * sin(px.y * 3.1416);
  float fine = valueNoise(vec3(px * 1.7, 3.0)) - 0.5;
  graded *= 1.0 + grain * (0.6 * weave + 0.8 * fine);
  // 紙紋：固定在畫面上的幾層雜訊（Heckel 版）
  if (paper > 0.0) {
    vec2 pp = vUv * pixels / scale;
    float f = valueNoise(vec3(pp * 0.5, 1.0)) * 0.5 + valueNoise(vec3(pp * 0.13, 2.0)) * 0.3 + valueNoise(vec3(pp * 0.03, 3.0)) * 0.2;
    graded *= 1.0 + paper * (f - 0.5) * 2.0;
  }
  graded = clamp(graded, 0.0, 1.0);
  vec4 m = texture2D(marks, vUv);
  if (useFog) {
    vec4 f = texture2D(fog, vUv);
    float fa = clamp(f.a, 0.0, 1.0);
    if (fa > 0.0) graded = mix(graded, grade(f.rgb / fa, vUv), fa);
  }
  // 標記不套調色以外的處理；為了顏色和關閉時一樣，也一起調色
  vec3 markGraded = grade(m.a > 0.0 ? m.rgb / m.a : vec3(0.0), vUv);
  gl_FragColor = vec4(mix(graded, markGraded, clamp(m.a, 0.0, 1.0)), 1.0);
}`;

/** 所有濾鏡著色器（測試檢查有沒有用到 GLSL 的保留字） */
export const PAINT_SHADERS: readonly string[] = [HIDDEN_COLOR_GLSL, WORLD_NOISE, MOVING_NOISE, TENSOR, BLUR, KUWAHARA, COMPOSE];

function depthTexture(): DepthTexture {
  const d = new DepthTexture(1, 1, UnsignedInt248Type);
  d.format = DepthStencilFormat;
  d.minFilter = NearestFilter;
  d.magFilter = NearestFilter;
  return d;
}

function target(depth: DepthTexture | null = null): WebGLRenderTarget {
  const t = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: depth !== null, stencilBuffer: depth !== null });
  if (depth) t.depthTexture = depth;
  return t;
}

function shader(fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false });
}

/**
 * 厚塗濾鏡（SPEC §10.2）。只影響畫面。
 * 世界、人物和遊戲標記分三層畫，共用同一份深度和模板，所以互相遮擋和剪影都和平常一樣：
 * 1. 世界（layer 0）每幀都畫，但筆觸只在鏡頭移動或每隔一段時間才重新算一次，其餘時間沿用上一次的畫。
 * 2. 人物和飛行中的東西（layer 1）每幀畫、每幀算筆觸；雜訊每隔一段時間才換。
 * 3. 遊戲標記（layer 2）不套濾鏡。
 */
export class PaintPass {
  /** 三層共用的深度和模板；畫面大小改變時整個換新（改大小會釋放它，其他層會指到已經刪掉的貼圖） */
  private depth = depthTexture();
  private readonly worldRaw: WebGLRenderTarget;
  private readonly movingRaw: WebGLRenderTarget;
  private readonly marks: WebGLRenderTarget;
  private readonly noisy = target();
  private readonly tensor = target();
  private readonly tensorBlur = target();
  private readonly flow = target();
  private readonly worldPainted = target();
  private readonly movingPainted = target();
  private readonly quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh;
  private readonly worldNoise: ShaderMaterial;
  private readonly movingNoise: ShaderMaterial;
  private readonly tensorMat: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly kuwahara: ShaderMaterial;
  private readonly compose: ShaderMaterial;
  private readonly lastView = new Matrix4();
  private readonly lastProjection = new Matrix4();
  private readonly unproject = new Matrix4();
  private readonly viewProjection = new Matrix4();
  private width = 1;
  private height = 1;
  private worldAge = Infinity;
  private movingAge = 0;
  private seed = 0;
  private style: PaintStyle = PAINT_STYLES.blocks;
  private unit: PaintUnitStyle = PAINT_UNIT_STYLES.blocks;
  /** 外部套件 painterly-pass（只有選到那個風格才建立）和它畫好的世界 */
  private painterly: PainterlyPass | null = null;
  private readonly painterlyOut = target();
  /** 不套濾鏡的霧片（有的風格用） */
  private fogRaw!: WebGLRenderTarget;

  constructor() {
    this.worldRaw = target(this.depth);
    this.movingRaw = target(this.depth);
    this.marks = target(this.depth);
    this.fogRaw = target(this.depth);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.worldNoise = shader(WORLD_NOISE, {
      src: { value: null }, depth: { value: this.depth }, unproject: { value: this.unproject }, viewProjection: { value: this.viewProjection }, pixels: { value: new Vector2() },
      amount: { value: 0 }, size: { value: 1 }, stretch: { value: 1 }, direction: { value: 0 },
      bleed: { value: 1 }, tint: { value: 0 }, share: { value: 0 }, chroma: { value: 1 },
    });
    this.movingNoise = shader(MOVING_NOISE, {
      src: { value: null }, amount: { value: 0 }, size: { value: 1 }, seed: { value: 0 }, pixels: { value: new Vector2() },
      bleed: { value: 1 }, tint: { value: 0 }, share: { value: 0 }, chroma: { value: 1 },
    });
    this.tensorMat = shader(TENSOR, { src: { value: null }, texel: { value: new Vector2() }, opaque: { value: true } });
    this.blur = shader(BLUR, {
      src: { value: null }, step: { value: new Vector2() }, sigma: { value: PAINT.flowBlur }, finish: { value: false }, hint: { value: null }, useHint: { value: false }, minStretch: { value: 0.5 },
    });
    this.kuwahara = shader(KUWAHARA, {
      src: { value: null }, flow: { value: this.flow.texture }, texel: { value: new Vector2() }, radius: { value: 1 }, sharpness: { value: 8 }, anisotropy: { value: 1 }, opaque: { value: true },
    });
    this.compose = shader(COMPOSE, {
      world: { value: this.worldPainted.texture }, moving: { value: this.movingPainted.texture }, marks: { value: this.marks.texture },
      grain: { value: 0 }, grainScale: { value: 3 }, pixels: { value: new Vector2() }, impasto: { value: 0 }, unitEdge: { value: 0 }, scale: { value: 1 }, paper: { value: 0 }, heckelWorld: { value: false }, heckelUnits: { value: false }, fog: { value: null }, useFog: { value: false },
    });
    this.compose.uniforms.fog!.value = this.fogRaw.texture;
    this.quad = new Mesh(geometry, this.compose);
    this.quad.frustumCulled = false;
    this.setStyle('blocks', 'world');
  }

  /** 換風格：世界和人物分開選；只改參數，不重新編譯著色器。世界是 off 時照原樣畫，只有人物套 */
  setStyle(world: PaintChoice, units: PaintUnitChoice): void {
    this.style = world === 'off' ? PAINT_PLAIN_WORLD : PAINT_STYLES[world];
    const st = this.style;
    this.unit = units === 'world'
      ? { moving: st.moving, unitEdge: st.unitEdge, heckel: st.engine === 'heckel', hiddenChroma: st.hiddenChroma, anisotropy: st.anisotropy }
      : PAINT_UNIT_STYLES[units];
    const un = this.unit;
    const w = this.worldNoise.uniforms;
    w.amount!.value = st.world.noise;
    w.size!.value = st.world.noiseSize;
    w.stretch!.value = st.world.stretch;
    w.tint!.value = st.world.tint;
    w.share!.value = st.world.share;
    w.chroma!.value = st.hiddenChroma;
    const m = this.movingNoise.uniforms;
    m.amount!.value = un.moving.noise;
    m.tint!.value = un.moving.tint;
    m.share!.value = un.moving.share;
    m.chroma!.value = un.hiddenChroma;
    this.blur.uniforms.minStretch!.value = st.flowStretch;
    const c = this.compose.uniforms;
    c.grain!.value = st.grain;
    c.impasto!.value = st.impasto;
    c.unitEdge!.value = un.unitEdge;
    c.paper!.value = st.paper;
    c.heckelWorld!.value = st.engine === 'heckel';
    c.heckelUnits!.value = un.heckel;
    if (this.painterly && st.painterly) Object.assign(this.painterly, st.painterly);
    this.applySize();
    this.worldAge = Infinity;
  }

  setSize(width: number, height: number): void {
    width = Math.max(1, width);
    height = Math.max(1, height);
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    for (const t of [this.worldRaw, this.movingRaw, this.marks, this.noisy, this.tensor, this.tensorBlur, this.flow, this.worldPainted, this.movingPainted, this.painterlyOut, this.fogRaw]) {
      t.setSize(width, height);
    }
    this.depth.dispose();
    this.depth = depthTexture();
    for (const t of [this.worldRaw, this.movingRaw, this.marks, this.fogRaw]) t.depthTexture = this.depth;
    this.worldNoise.uniforms.depth!.value = this.depth;
    this.applySize();
    this.worldAge = Infinity;
  }

  /** 以 1080 高為準的像素參數，跟著畫面等比例縮放 */
  private applySize(): void {
    const st = this.style;
    (this.movingNoise.uniforms.pixels!.value as Vector2).set(this.width, this.height);
    (this.worldNoise.uniforms.pixels!.value as Vector2).set(this.width, this.height);
    const k = this.height / 1080;
    this.worldNoise.uniforms.bleed!.value = st.world.bleed * k;
    this.movingNoise.uniforms.bleed!.value = this.unit.moving.bleed * k;
    this.movingNoise.uniforms.size!.value = Math.max(1, this.unit.moving.noiseSize * k);
    (this.compose.uniforms.pixels!.value as Vector2).set(this.width, this.height);
    this.compose.uniforms.grainScale!.value = Math.max(2, st.grainScale * k);
    this.compose.uniforms.scale!.value = Math.max(1, k);
  }

  /** 換地圖時要重新畫世界 */
  invalidate(): void {
    this.worldAge = Infinity;
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, seconds: number): void {
    const layers = camera.layers.mask;
    const background = scene.background;
    const autoClear = renderer.autoClear;
    const clearColor = renderer.getClearColor(new Color());
    const clearAlpha = renderer.getClearAlpha();

    // 1. 世界：畫出顏色、深度和模板（建築寫的模板給剪影用）
    camera.layers.set(PAINT_LAYER.world);
    renderer.setRenderTarget(this.worldRaw);
    renderer.render(scene, camera);

    const moved = !camera.matrixWorldInverse.equals(this.lastView) || !camera.projectionMatrix.equals(this.lastProjection);
    this.worldAge += seconds;
    this.movingAge += seconds;
    const engine = this.style.engine;
    if (engine === 'painterlyPass') {
      // 外部套件自己畫一次世界（筆觸貼在表面上，每幀畫）；上面的 worldRaw 仍然要畫，人物和標記沿用它的深度
      if (!this.painterly) {
        this.painterly = new PainterlyPass(scene, camera, { sky: false, ...this.style.painterly });
      }
      this.painterly.scene = scene;
      this.painterly.camera = camera;
      this.painterly.setSize(this.width, this.height);
      this.painterly.render(renderer, this.painterlyOut);
      this.compose.uniforms.world!.value = this.painterlyOut.texture;
    } else if (engine === 'none') {
      this.compose.uniforms.world!.value = this.worldRaw.texture;
    } else {
      this.compose.uniforms.world!.value = this.worldPainted.texture;
    }
    if (engine !== 'painterlyPass' && engine !== 'none' && (moved || this.worldAge >= PAINT.worldInterval)) {
      this.worldAge = 0;
      this.lastView.copy(camera.matrixWorldInverse);
      this.lastProjection.copy(camera.projectionMatrix);
      this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // 筆觸方向跟著鏡頭：鏡頭的右方投到地面上是畫面的水平方向
      const e = camera.matrixWorld.elements;
      this.worldNoise.uniforms.direction!.value = Math.atan2(e[2]!, e[0]!) + this.style.world.direction;
      this.kuwahara.uniforms.anisotropy!.value = this.style.anisotropy;
      if (engine === 'heckel') {
        // Heckel 的做法：不加雜訊，直接從畫面算筆觸方向
        this.paint(renderer, this.worldRaw.texture, this.worldPainted, this.style.world, true, false);
      } else {
        this.worldNoise.uniforms.src!.value = this.worldRaw.texture;
        this.pass(renderer, this.worldNoise, this.noisy);
        this.paint(renderer, this.noisy.texture, this.worldPainted, this.style.world, true, true);
      }
    }
    if (this.movingAge >= PAINT.movingInterval) {
      this.movingAge = 0;
      this.seed = (this.seed + 1) % 997;
    }

    // 2. 人物和飛行中的東西：沿用世界的深度和模板，只清掉顏色
    scene.background = null;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    camera.layers.set(PAINT_LAYER.moving);
    renderer.setRenderTarget(this.movingRaw);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);
    if (this.unit.moving.radius > 0) {
      this.movingNoise.uniforms.src!.value = this.movingRaw.texture;
      this.movingNoise.uniforms.seed!.value = this.seed * 1.37;
      this.pass(renderer, this.movingNoise, this.noisy);
      this.kuwahara.uniforms.anisotropy!.value = this.unit.anisotropy;
      this.paint(renderer, this.noisy.texture, this.movingPainted, this.unit.moving, false, false);
      this.compose.uniforms.moving!.value = this.movingPainted.texture;
    } else {
      // 這個風格人物不套濾鏡，和關閉時一樣清楚
      this.compose.uniforms.moving!.value = this.movingRaw.texture;
    }

    // 霧片不套濾鏡的風格：霧片照原樣畫，人物後面的霧會被人物擋住
    this.compose.uniforms.useFog!.value = !this.style.paintFog;
    if (!this.style.paintFog) {
      camera.layers.set(PAINT_LAYER.fog);
      renderer.setRenderTarget(this.fogRaw);
      renderer.clear(true, false, false);
      renderer.render(scene, camera);
    }

    // 3. 遊戲標記：也沿用深度（含人物），不套濾鏡
    camera.layers.set(PAINT_LAYER.marks);
    renderer.setRenderTarget(this.marks);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);

    scene.background = background;
    renderer.autoClear = autoClear;
    renderer.setClearColor(clearColor, clearAlpha);
    camera.layers.mask = layers;

    renderer.setRenderTarget(null);
    this.quad.material = this.compose;
    renderer.render(this.quad, this.quadCamera);
  }

  /** 雜訊後的畫面 → 筆觸方向 → 方向性 Kuwahara */
  /** world 是 true 時：畫面不透明，筆觸方向參考雜訊那一步存在 alpha 的方向 */
  private paint(renderer: WebGLRenderer, src: Texture, out: WebGLRenderTarget, brush: PaintBrush, world: boolean, hint: boolean): void {
    const texel = new Vector2(1 / this.width, 1 / this.height);
    this.tensorMat.uniforms.opaque!.value = world;
    this.kuwahara.uniforms.opaque!.value = world;
    this.blur.uniforms.useHint!.value = hint;
    this.blur.uniforms.hint!.value = src;
    this.tensorMat.uniforms.src!.value = src;
    (this.tensorMat.uniforms.texel!.value as Vector2).copy(texel);
    this.pass(renderer, this.tensorMat, this.tensor);
    this.blur.uniforms.src!.value = this.tensor.texture;
    (this.blur.uniforms.step!.value as Vector2).set(texel.x, 0);
    this.blur.uniforms.finish!.value = false;
    this.pass(renderer, this.blur, this.tensorBlur);
    this.blur.uniforms.src!.value = this.tensorBlur.texture;
    (this.blur.uniforms.step!.value as Vector2).set(0, texel.y);
    this.blur.uniforms.finish!.value = true;
    this.pass(renderer, this.blur, this.flow);
    this.kuwahara.uniforms.src!.value = src;
    (this.kuwahara.uniforms.texel!.value as Vector2).copy(texel);
    this.kuwahara.uniforms.radius!.value = paintRadius(brush.radius, this.height);
    this.kuwahara.uniforms.sharpness!.value = brush.sharpness;
    this.pass(renderer, this.kuwahara, out);
  }

  private pass(renderer: WebGLRenderer, material: ShaderMaterial, out: WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(out);
    renderer.render(this.quad, this.quadCamera);
  }

  dispose(): void {
    for (const t of [this.worldRaw, this.movingRaw, this.marks, this.noisy, this.tensor, this.tensorBlur, this.flow, this.worldPainted, this.movingPainted, this.painterlyOut, this.fogRaw]) t.dispose();
    this.painterly?.dispose();
    this.depth.dispose();
    for (const m of [this.worldNoise, this.movingNoise, this.tensorMat, this.blur, this.kuwahara, this.compose]) m.dispose();
    this.quad.geometry.dispose();
  }
}

/** 筆觸半徑（像素）：照 1080 高的畫面等比例縮放，有上限 */
export function paintRadius(base: number, height: number): number {
  return Math.min(PAINT_MAX_RADIUS, Math.max(1, (base * height) / 1080));
}
