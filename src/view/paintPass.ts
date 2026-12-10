import {
  BufferAttribute, BufferGeometry, Color, DepthStencilFormat, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, OrthographicCamera,
  ShaderMaterial, UnsignedInt248Type, Vector2, WebGLRenderTarget,
} from 'three';
import type { PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three';
import { GRADE_GLSL } from './postPass';
import { FIGURE_PAINT, PAINT, PAINT_LAYER, PAINT_MAX_RADIUS } from './viewConfig';

/** 一層（世界或人物）的筆觸設定 */
interface Brush {
  readonly radius: number;
  readonly sharpness: number;
}

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** 共用的小雜訊函式 */
const NOISE_GLSL = /* glsl */ `
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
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
 * 世界：濾鏡前先加很淡的明暗雜訊，平滑的地面和霧才會長出筆觸（只靠 Kuwahara，平滑的地方沒有東西可抹）。
 * 雜訊跟著地面走（用深度還原世界座標），鏡頭移動時不會像隔著玻璃；沿一個方向拉長，像一道道筆觸。
 * alpha 存筆觸在畫面上的方向，給筆觸方向那一步參考。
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
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec4 c = texture2D(src, vUv);
  float d = texture2D(depth, vUv).r;
  if (d >= 1.0) { gl_FragColor = vec4(c.rgb, 0.0); return; }
  vec4 w = unproject * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 p = w.xyz / w.w;
  // 筆觸朝同一個方向（由鏡頭換算，畫面上角度固定）；角度不能隨位置變，不然遠處會扭成漩渦
  vec2 dir = vec2(cos(direction), sin(direction));
  vec2 q = vec2(dot(p.xz, dir) / stretch, dot(p.xz, vec2(-dir.y, dir.x))) / size;
  float row = floor(q.y);
  float level = floor(p.y / size);
  q.x += hash3(vec3(row, 1.7, level)) * 3.0;
  float n = hash3(vec3(floor(q.x), row, level));
  vec4 c0 = viewProjection * vec4(p, 1.0);
  vec4 c1 = viewProjection * vec4(p + vec3(dir.x, 0.0, dir.y) * 0.5, 1.0);
  vec2 sd = (c1.xy / c1.w - c0.xy / c0.w) * pixels;
  float angle = mod(atan(sd.y, sd.x), 3.14159265) / 3.14159265;
  gl_FragColor = vec4(c.rgb * (1.0 + amount * (n - 0.5) * 2.0), angle);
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
 * 透明的地方（人物層的背景）也算進去，人物的輪廓也會有一點筆觸感。
 */
const KUWAHARA = /* glsl */ `
uniform sampler2D src;
uniform sampler2D flow;
uniform vec2 texel;
uniform float radius;
uniform float sharpness;
uniform bool opaque;
varying vec2 vUv;
const int MAXR = ${PAINT_MAX_RADIUS};
void main() {
  vec3 t = texture2D(flow, vUv).xyz;
  float a = radius * clamp(1.0 + t.z, 0.1, 2.0);
  float b = radius * clamp(1.0 / (1.0 + t.z), 0.1, 2.0);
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

/** 人物色塊：顏色和透明度一起模糊（預先乘過透明度），分橫的和直的兩次 */
const BLUR_RGBA = /* glsl */ `
uniform sampler2D src;
uniform vec2 step;
uniform float sigma;
varying vec2 vUv;
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -8; i <= 8; i++) {
    float x = float(i) * 0.5;
    float w = exp(-0.5 * x * x / (sigma * sigma));
    sum += texture2D(src, vUv + step * x) * w;
    total += w;
  }
  gl_FragColor = sum / total;
}`;

/**
 * 人物色塊：模糊後的透明度切一個門檻，輪廓變得比模型胖、角變圓、相鄰的部位黏成一塊，門檻用筆觸雜訊推一推；
 * 原本畫到的地方照原樣，胖出來的地方用模糊後的顏色（旁邊部位的顏色溢出來）。
 */
const BLOB = /* glsl */ `
uniform sampler2D sharp;
uniform sampler2D blurred;
uniform vec2 pixels;
uniform float edge;
uniform float edgeNoise;
uniform float edgeNoiseSize;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec4 u = texture2D(sharp, vUv);
  vec4 b = texture2D(blurred, vUv);
  vec2 px = vUv * pixels / edgeNoiseSize;
  // 筆觸斜斜地拉長
  vec2 q = vec2(px.x * 0.8 + px.y * 0.6, (px.y * 0.8 - px.x * 0.6) * 2.5);
  float n = valueNoise(vec3(q, 5.0)) - 0.5;
  float cover = smoothstep(edge - 0.05, edge + 0.05, b.a + n * edgeNoise);
  vec3 spill = b.a > 1e-3 ? b.rgb / b.a : vec3(0.0);
  vec3 own = u.a > 1e-3 ? u.rgb / u.a : spill;
  vec3 c = mix(spill, own, smoothstep(0.3, 0.9, u.a));
  float a = max(cover, u.a);
  gl_FragColor = vec4(c * a, a);
}`;

const COPY = /* glsl */ `
uniform sampler2D src;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(src, vUv); }`;

/** 合成：畫好的世界、畫好的人物（預先乘過透明度）、畫布紋理、調色，最後疊上不套濾鏡的遊戲標記 */
const COMPOSE = /* glsl */ `
uniform sampler2D world;
uniform sampler2D moving;
uniform sampler2D marks;
uniform float grain;
uniform float grainScale;
uniform vec2 pixels;
varying vec2 vUv;
${NOISE_GLSL}
${GRADE_GLSL}
void main() {
  vec3 c = texture2D(world, vUv).rgb;
  vec4 u = texture2D(moving, vUv);
  c = c * (1.0 - clamp(u.a, 0.0, 1.0)) + u.rgb;
  // 畫布紋理：固定在畫面上，很淡的橫直織紋加細雜訊
  vec2 px = vUv * pixels / grainScale;
  float weave = sin(px.x * 3.1416) * sin(px.y * 3.1416);
  float fine = valueNoise(vec3(px * 1.7, 3.0)) - 0.5;
  c *= 1.0 + grain * (0.6 * weave + 0.8 * fine);
  vec4 m = texture2D(marks, vUv);
  vec3 graded = grade(c, vUv);
  // 標記不套濾鏡；為了顏色和關閉時一樣，也照常調色
  vec3 markGraded = grade(m.a > 0.0 ? m.rgb / m.a : vec3(0.0), vUv);
  gl_FragColor = vec4(mix(graded, markGraded, clamp(m.a, 0.0, 1.0)), 1.0);
}`;

/** 所有濾鏡著色器（測試檢查有沒有用到 GLSL 的保留字） */
export const PAINT_SHADERS: readonly string[] = [WORLD_NOISE, TENSOR, BLUR, KUWAHARA, BLUR_RGBA, BLOB, COPY, COMPOSE];

function depthTexture(): DepthTexture {
  const d = new DepthTexture(1, 1, UnsignedInt248Type);
  d.format = DepthStencilFormat;
  d.minFilter = NearestFilter;
  d.magFilter = NearestFilter;
  return d;
}

function target(): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
}

/** 三層輪流畫進同一個 4 倍抗鋸齒的畫面：深度和模板一直留著，每層畫完時顏色和深度會解析到貼圖 */
function layersTarget(depth: DepthTexture): WebGLRenderTarget {
  const t = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, samples: 4, stencilBuffer: true });
  t.depthTexture = depth;
  // 模板只在畫的時候用，不用解析成貼圖（在 D3D 上解析模板很慢）
  t.resolveStencilBuffer = false;
  return t;
}

function shader(fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false });
}

/**
 * 厚塗濾鏡（SPEC §10.2）：方向性 Kuwahara。只影響畫面。
 * 三層輪流畫進同一個抗鋸齒的畫面，共用深度和模板，所以互相遮擋、剪影和邊緣的抗鋸齒都和平常一樣：
 * 1. 世界（layer 0：地形、霧、樹、建築、地上的血跡）每幀都畫；筆觸只在鏡頭移動或每隔一段時間才重新算。
 * 2. 人物、飛行中的東西、噴出的血和特效（layer 1）每幀畫、每幀算筆觸，半徑比世界小，人物才不會被抹糊。
 *    畫的時候只清掉顏色，所以畫出來的只有人物（背景透明），被世界擋住的地方照樣被擋住。
 * 3. 遊戲標記（layer 2：選取圈、陣型預覽、路線、3D 血條等）不套濾鏡。
 * 濾鏡本身可以用較低的解析度算（scale），畫面和標記仍是全解析度。
 */
export class PaintPass {
  /** 三層共用的深度和模板（解析後的貼圖）；畫面大小改變時換新 */
  private depth = depthTexture();
  private readonly layers = layersTarget(this.depth);
  /** 以下是濾鏡用的，大小是畫面乘上 scale */
  private readonly noisy = target();
  private readonly tensor = target();
  private readonly tensorBlur = target();
  private readonly flow = target();
  private readonly worldPainted = target();
  private readonly movingPainted = target();
  /** 世界不套濾鏡時（只開人物色塊）照原樣複製一份，全解析度 */
  private readonly worldPlain = target();
  private readonly quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh;
  private readonly worldNoise: ShaderMaterial;
  private readonly tensorMat: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly kuwahara: ShaderMaterial;
  private readonly compose: ShaderMaterial;
  private readonly blurRgba: ShaderMaterial;
  private readonly blob: ShaderMaterial;
  private readonly copy: ShaderMaterial;
  /** 世界套不套濾鏡、人物用色塊還是 Kuwahara */
  private world = true;
  private unitBlocks = false;
  private readonly lastView = new Matrix4();
  private readonly lastProjection = new Matrix4();
  private readonly unproject = new Matrix4();
  private readonly viewProjection = new Matrix4();
  private width = 1;
  private height = 1;
  private scale = 1;
  private worldAge = Infinity;

  constructor() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.worldNoise = shader(WORLD_NOISE, {
      src: { value: null }, depth: { value: this.depth }, unproject: { value: this.unproject }, viewProjection: { value: this.viewProjection }, pixels: { value: new Vector2() },
      amount: { value: PAINT.world.noise }, size: { value: PAINT.world.noiseSize }, stretch: { value: PAINT.world.stretch }, direction: { value: 0 },
    });
    this.tensorMat = shader(TENSOR, { src: { value: null }, texel: { value: new Vector2() }, opaque: { value: true } });
    this.blur = shader(BLUR, {
      src: { value: null }, step: { value: new Vector2() }, sigma: { value: PAINT.flowBlur }, finish: { value: false }, hint: { value: null }, useHint: { value: false }, minStretch: { value: PAINT.flowStretch },
    });
    this.kuwahara = shader(KUWAHARA, {
      src: { value: null }, flow: { value: this.flow.texture }, texel: { value: new Vector2() }, radius: { value: 1 }, sharpness: { value: 8 }, opaque: { value: true },
    });
    this.compose = shader(COMPOSE, {
      world: { value: this.worldPainted.texture }, moving: { value: this.movingPainted.texture }, marks: { value: this.layers.texture },
      grain: { value: PAINT.grain }, grainScale: { value: PAINT.grainScale }, pixels: { value: new Vector2() },
    });
    this.blurRgba = shader(BLUR_RGBA, { src: { value: null }, step: { value: new Vector2() }, sigma: { value: 1 } });
    this.blob = shader(BLOB, {
      sharp: { value: null }, blurred: { value: null }, pixels: { value: new Vector2() },
      edge: { value: FIGURE_PAINT.edge }, edgeNoise: { value: FIGURE_PAINT.edgeNoise }, edgeNoiseSize: { value: FIGURE_PAINT.edgeNoiseSize },
    });
    this.copy = shader(COPY, { src: { value: null } });
    this.quad = new Mesh(geometry, this.compose);
    this.quad.frustumCulled = false;
  }

  /** 濾鏡用的解析度（畫面的幾倍，1、0.75 或 0.5） */
  setWorld(on: boolean): void {
    this.world = on;
    this.compose.uniforms.world!.value = on ? this.worldPainted.texture : this.worldPlain.texture;
    this.compose.uniforms.grain!.value = on ? PAINT.grain : 0;
    this.worldAge = Infinity;
  }

  setUnitBlocks(on: boolean): void {
    this.unitBlocks = on;
  }

  setScale(scale: number): void {
    if (scale === this.scale) return;
    this.scale = scale;
    this.resizeFilter();
  }

  setSize(width: number, height: number): void {
    width = Math.max(1, width);
    height = Math.max(1, height);
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.layers.setSize(width, height);
    this.worldPlain.setSize(width, height);
    this.depth.dispose();
    this.depth = depthTexture();
    this.layers.depthTexture = this.depth;
    this.worldNoise.uniforms.depth!.value = this.depth;
    (this.compose.uniforms.pixels!.value as Vector2).set(width, height);
    this.compose.uniforms.grainScale!.value = Math.max(1, (PAINT.grainScale * height) / 1080);
    this.resizeFilter();
  }

  private filterSize(): Vector2 {
    return new Vector2(Math.max(1, Math.round(this.width * this.scale)), Math.max(1, Math.round(this.height * this.scale)));
  }

  private resizeFilter(): void {
    const size = this.filterSize();
    for (const t of [this.noisy, this.tensor, this.tensorBlur, this.flow, this.worldPainted, this.movingPainted]) t.setSize(size.x, size.y);
    (this.worldNoise.uniforms.pixels!.value as Vector2).copy(size);
    (this.blob.uniforms.pixels!.value as Vector2).copy(size);
    this.blob.uniforms.edgeNoiseSize!.value = Math.max(1, (FIGURE_PAINT.edgeNoiseSize * size.y) / 1080);
    this.worldAge = Infinity;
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

    // 1. 世界：畫出顏色、深度和模板（建築寫的模板給剪影用）；深度只有要重算世界的筆觸時才解析成貼圖
    const moved = !camera.matrixWorldInverse.equals(this.lastView) || !camera.projectionMatrix.equals(this.lastProjection);
    this.worldAge += seconds;
    const repaint = this.world && (moved || this.worldAge >= PAINT.worldInterval);
    camera.layers.set(PAINT_LAYER.world);
    this.layers.resolveDepthBuffer = repaint;
    renderer.setRenderTarget(this.layers);
    renderer.render(scene, camera);
    this.layers.resolveDepthBuffer = false;

    if (repaint) {
      this.worldAge = 0;
      this.lastView.copy(camera.matrixWorldInverse);
      this.lastProjection.copy(camera.projectionMatrix);
      this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // 筆觸方向跟著鏡頭：鏡頭的右方投到地面上是畫面的水平方向
      const e = camera.matrixWorld.elements;
      this.worldNoise.uniforms.direction!.value = Math.atan2(e[2]!, e[0]!) + PAINT.world.direction;
      this.worldNoise.uniforms.src!.value = this.layers.texture;
      this.pass(renderer, this.worldNoise, this.noisy);
      this.paint(renderer, this.noisy.texture, this.worldPainted, PAINT.world, true);
    } else if (!this.world) {
      this.copy.uniforms.src!.value = this.layers.texture;
      this.pass(renderer, this.copy, this.worldPlain);
    }

    // 2. 人物、飛行中的東西、噴出的血和特效：沿用世界的深度和模板，只清掉顏色。
    // 影子在畫世界時已經算好（影子的相機看得到人物），後面兩層沿用，不再重算
    const shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    camera.layers.set(PAINT_LAYER.moving);
    renderer.setRenderTarget(this.layers);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);
    if (this.unitBlocks) this.blobs(renderer, this.layers.texture);
    else this.paint(renderer, this.layers.texture, this.movingPainted, PAINT.moving, false);

    // 3. 遊戲標記：也沿用深度（含人物），不套濾鏡
    camera.layers.set(PAINT_LAYER.marks);
    renderer.setRenderTarget(this.layers);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);

    scene.background = background;
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = shadowAuto;
    renderer.setClearColor(clearColor, clearAlpha);
    camera.layers.mask = layers;

    renderer.setRenderTarget(null);
    this.quad.material = this.compose;
    renderer.render(this.quad, this.quadCamera);
  }

  /** 畫面 → 筆觸方向 → 方向性 Kuwahara。world 是 true 時畫面不透明，筆觸方向參考雜訊那一步存在 alpha 的方向 */
  private paint(renderer: WebGLRenderer, src: Texture, out: WebGLRenderTarget, brush: Brush, world: boolean): void {
    const size = this.filterSize();
    const texel = new Vector2(1 / size.x, 1 / size.y);
    this.tensorMat.uniforms.opaque!.value = world;
    this.kuwahara.uniforms.opaque!.value = world;
    this.blur.uniforms.useHint!.value = world;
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
    this.kuwahara.uniforms.radius!.value = paintRadius(brush.radius, size.y);
    this.kuwahara.uniforms.sharpness!.value = brush.sharpness;
    this.pass(renderer, this.kuwahara, out);
  }

  /** 人物色塊的輪廓：模糊（橫、直）→ 切門檻 */
  private blobs(renderer: WebGLRenderer, src: Texture): void {
    const size = this.filterSize();
    this.blurRgba.uniforms.sigma!.value = Math.max(0.5, (FIGURE_PAINT.blur * size.y) / 1080);
    this.blurRgba.uniforms.src!.value = src;
    (this.blurRgba.uniforms.step!.value as Vector2).set(1 / size.x, 0);
    this.pass(renderer, this.blurRgba, this.tensor);
    this.blurRgba.uniforms.src!.value = this.tensor.texture;
    (this.blurRgba.uniforms.step!.value as Vector2).set(0, 1 / size.y);
    this.pass(renderer, this.blurRgba, this.tensorBlur);
    this.blob.uniforms.sharp!.value = src;
    this.blob.uniforms.blurred!.value = this.tensorBlur.texture;
    this.pass(renderer, this.blob, this.movingPainted);
  }

  private pass(renderer: WebGLRenderer, material: ShaderMaterial, out: WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(out);
    renderer.render(this.quad, this.quadCamera);
  }

  dispose(): void {
    for (const t of [this.layers, this.noisy, this.tensor, this.tensorBlur, this.flow, this.worldPainted, this.movingPainted, this.worldPlain]) t.dispose();
    this.depth.dispose();
    for (const m of [this.worldNoise, this.tensorMat, this.blur, this.kuwahara, this.compose, this.blurRgba, this.blob, this.copy]) m.dispose();
    (this.quad.geometry as BufferGeometry).dispose();
  }
}

/** 筆觸半徑（像素）：照 1080 高的畫面等比例縮放，有上限 */
export function paintRadius(base: number, height: number): number {
  return Math.min(PAINT_MAX_RADIUS, Math.max(1, (base * height) / 1080));
}
