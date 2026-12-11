import { AlwaysStencilFunc, Color, EqualStencilFunc, GreaterDepth, IncrementStencilOp, KeepStencilOp, ReplaceStencilOp, ShaderMaterial, Vector3, Vector4 } from 'three';
import type { Material, PerspectiveCamera } from 'three';
import type { Vec3 } from '../sim/math';
import { toThree } from './coords';
import { OCCLUSION } from './viewConfig';

/**
 * 建築擋住鏡頭時的處理（SPEC §10，設計師在 2026-12-06 同意）。只影響畫面。
 * 1. 挖洞：擋在鏡頭和「要看的點」之間的建築，在那一點周圍用網點淡出，看得到後面的人和地面。
 *    要看的點是我方每個人、滑鼠指到的地面，以及看得到的敵人。比那一點遠的建築不受影響，影子也不變。
 * 2. 剪影：建築會在模板緩衝寫 1；人被建築擋住的部分，用隊伍顏色畫成半透明的剪影。
 *    看不到的敵人本來就不畫，所以剪影不會透露躲著的伏兵。
 */

/** 要挖洞的點；每幀由 SceneView 設定 */
export interface CutPoint {
  readonly pos: Vec3;
  /** 洞的半徑（公尺） */
  readonly radius: number;
}

const MAX = OCCLUSION.maxHoles;

export class Cutaway {
  private readonly holes = Array.from({ length: MAX }, () => new Vector4());
  private readonly count = { value: 0 };
  private readonly patched = new Set<Material>();
  private readonly v = new Vector3();

  /** 讓材質會被挖洞，並在畫出來的地方寫入模板（給剪影用）。同一個材質只處理一次 */
  patch(material: Material): void {
    if (this.patched.has(material)) return;
    this.patched.add(material);
    material.stencilWrite = true;
    material.stencilRef = 1;
    material.stencilFunc = AlwaysStencilFunc;
    material.stencilZPass = ReplaceStencilOp;
    const before = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    const holes = this.holes;
    const count = this.count;
    const O = OCCLUSION;
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      shader.uniforms.cutHoles = { value: holes };
      shader.uniforms.cutCount = count;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vCutDepth;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCutDepth = -mvPosition.z;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec4 cutHoles[${MAX}];
uniform int cutCount;
varying float vCutDepth;`)
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
{
  // 洞：x、y 是畫面上的像素位置，z 是那一點離鏡頭多遠，w 是洞的半徑（像素）
  float cutK = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= cutCount) break;
    vec4 h = cutHoles[i];
    if (vCutDepth < h.z - ${O.depthMargin.toFixed(2)}) {
      float d = length(gl_FragCoord.xy - h.xy) / h.w;
      cutK = max(cutK, 1.0 - smoothstep(${O.soft.toFixed(2)}, 1.0, d));
    }
  }
  // 網點淡出：每個像素一個固定的門檻，畫面不會閃
  float cutN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (cutK * ${O.strength.toFixed(2)} > cutN) discard;
}`,
        );
    };
    material.customProgramCacheKey = () => `${key}+cut`;
    material.needsUpdate = true;
  }

  /** bufferHeight：畫布實際的像素高度（洞用畫布像素計算） */
  update(points: readonly CutPoint[], camera: PerspectiveCamera, bufferWidth: number, bufferHeight: number): void {
    const scale = bufferHeight / (2 * Math.tan(((camera.fov / 2) * Math.PI) / 180));
    let n = 0;
    for (const p of points) {
      if (n >= MAX) break;
      toThree(p.pos, this.v);
      const depth = -this.v.clone().applyMatrix4(camera.matrixWorldInverse).z;
      if (depth <= camera.near) continue;
      this.v.project(camera);
      if (Math.abs(this.v.x) > 1.3 || Math.abs(this.v.y) > 1.3) continue;
      this.holes[n]!.set(((this.v.x + 1) / 2) * bufferWidth, ((this.v.y + 1) / 2) * bufferHeight, depth, (p.radius * scale) / depth);
      n++;
    }
    this.count.value = n;
  }

  /** 目前有幾個洞（測試用） */
  get holeCount(): number {
    return this.count.value;
  }

  hole(i: number): Vector4 {
    return this.holes[i]!;
  }
}

/**
 * 剪影的材質：和方塊人共用位置，顏色是每個方塊的隊伍顏色；陣亡的人顏色是黑色，不畫。
 * 只畫在建築後面（深度比畫面上已有的東西遠、模板是 1）；畫過的地方模板加 1，重疊處不會越疊越深。
 */
export function silhouetteMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: /* glsl */ `
varying vec3 vColor;
void main() {
  vColor = vec3(0.0);
#ifdef USE_INSTANCING_COLOR
  vColor = instanceColor;
#endif
  vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vColor;
void main() {
  if (dot(vColor, vec3(1.0)) < 0.01) discard;
  gl_FragColor = vec4(vColor, ${OCCLUSION.silhouetteOpacity.toFixed(2)});
}`,
    transparent: true,
    depthWrite: false,
    depthFunc: GreaterDepth,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: EqualStencilFunc,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
    stencilZPass: IncrementStencilOp,
  });
}

/**
 * 模型人物的剪影（SPEC §10.4）：和方塊人的剪影規則相同，只是跟著骨架變形；
 * uColor 是黑色時（陣亡）不畫，uParts 是還在身上的部位（斷掉的不畫）。
 */
export function skinnedSilhouetteMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(0, 0, 0) }, uParts: { value: 0x3ff } },
    vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute float meshPart;
flat varying float vPart;
void main() {
  vPart = meshPart;
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform int uParts;
flat varying float vPart;
void main() {
  if (dot(uColor, vec3(1.0)) < 0.01) discard;
  if (((uParts >> int(vPart + 0.5)) & 1) == 0) discard;
  gl_FragColor = vec4(uColor, ${OCCLUSION.silhouetteOpacity.toFixed(2)});
}`,
    transparent: true,
    depthWrite: false,
    depthFunc: GreaterDepth,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: EqualStencilFunc,
    stencilFail: KeepStencilOp,
    stencilZFail: KeepStencilOp,
    stencilZPass: IncrementStencilOp,
  });
}
