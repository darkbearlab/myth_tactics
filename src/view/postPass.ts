import { BufferAttribute, BufferGeometry, HalfFloatType, Mesh, OrthographicCamera, ShaderMaterial, WebGLRenderTarget } from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { GRADE } from './viewConfig';

const v3 = (a: readonly number[]): string => `vec3(${a.map((n) => n.toFixed(3)).join(', ')})`;

/** 調色：線性色彩 → 螢幕色彩，套上偏色、S 曲線、飽和度和暈影；厚塗濾鏡最後也用這一段 */
export const GRADE_GLSL = /* glsl */ `
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 grade(vec3 linear, vec2 uv) {
  vec3 c = toSrgb(linear);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // 中間調才偏色，白色和黑色不變
  float mid = 4.0 * l * (1.0 - l);
  c *= mix(vec3(1.0), mix(${v3(GRADE.shadowTint)}, ${v3(GRADE.highlightTint)}, smoothstep(0.25, 0.75, l)), mid);
  c = mix(vec3(l), c, ${GRADE.saturation.toFixed(3)});
  c = mix(c, c * c * (3.0 - 2.0 * c), ${GRADE.contrast.toFixed(3)});
  vec2 d = uv - 0.5;
  c *= 1.0 - ${GRADE.vignette.toFixed(3)} * smoothstep(0.2, 0.75, dot(d, d) * 2.0);
  return clamp(c, 0.0, 1.0);
}`;

/**
 * 調色（只影響畫面）：場景先畫進一張高精度、有反鋸齒的畫布，
 * 再轉成螢幕色彩，套上暗部偏青、亮部偏暖、輕微 S 曲線、飽和度和暈影。
 * 純白和純黑不變，所以介面標記的顏色不會跑掉。
 */
export class PostPass {
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, stencilBuffer: true });
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh;
  private readonly material: ShaderMaterial;

  constructor() {
    // 只用到顏色：深度和模板不用解析（在 D3D 上解析模板很慢，1080p 一幀約多 5 ms）
    this.target.resolveDepthBuffer = false;
    this.target.resolveStencilBuffer = false;
    const geometry = new BufferGeometry();
    // 一個蓋滿畫面的三角形
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.material = new ShaderMaterial({
      uniforms: { scene: { value: this.target.texture } },
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
uniform sampler2D scene;
varying vec2 vUv;
${GRADE_GLSL}
void main() {
  gl_FragColor = vec4(grade(texture2D(scene, vUv).rgb, vUv), 1.0);
}`,
    });
    this.quad = new Mesh(geometry, this.material);
    this.quad.frustumCulled = false;
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, width), Math.max(1, height));
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
