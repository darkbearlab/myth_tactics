import { MeshLambertMaterial } from 'three';
import { FIGURE_PAINT, LIGHT } from '../viewConfig';

/**
 * 人物色塊（樣品，SPEC §10.3）：方塊人的材質。開關只改一個 uniform，不用重新編譯著色器。
 * 開啟時：算光用比較圓的法線（亮暗交界斜斜地劃過整個身體），直射光只分亮、暗兩階，交界用黏在方塊上的雜訊推一推。
 */
export const FIGURE_PAINT_ON = { value: 0 };

/** 太陽的直射光在 Lambert 裡的強度（three.js 的 Lambert 會除以 π） */
const SUN = (LIGHT.sunIntensity * (((LIGHT.sunColor >> 16) & 255) + ((LIGHT.sunColor >> 8) & 255) + (LIGHT.sunColor & 255))) / (3 * 255 * Math.PI);

export function figureMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ color: 0xffffff });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paintOn = FIGURE_PAINT_ON;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float paintOn;\nvarying vec3 vPaintLocal;')
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        if (paintOn > 0.5) objectNormal = normalize(mix(objectNormal, normalize(position), ${FIGURE_PAINT.round.toFixed(3)}));`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // 每塊方塊各自的雜訊：用方塊裡的位置加上這一塊的編號
        vPaintLocal = position * ${FIGURE_PAINT.noiseScale.toFixed(3)} + float(gl_InstanceID) * 7.31;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float paintOn;
        varying vec3 vPaintLocal;
        float paintHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float paintNoise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(paintHash(i), paintHash(i + vec3(1, 0, 0)), f.x), mix(paintHash(i + vec3(0, 1, 0)), paintHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(paintHash(i + vec3(0, 0, 1)), paintHash(i + vec3(1, 0, 1)), f.x), mix(paintHash(i + vec3(0, 1, 1)), paintHash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        `vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
        if (paintOn > 0.5) {
          // 直射光有多強（0～1）；亮暗只分兩階，交界用雜訊推一推，像一筆一筆的邊
          float sun = dot(reflectedLight.directDiffuse, vec3(1.0)) / max(dot(diffuseColor.rgb, vec3(1.0)), 1e-4) / ${SUN.toFixed(4)};
          float n = paintNoise(vPaintLocal) - 0.5;
          float lit = smoothstep(-0.03, 0.03, sun + n * ${FIGURE_PAINT.noise.toFixed(3)} - ${FIGURE_PAINT.threshold.toFixed(3)});
          float level = mix(${FIGURE_PAINT.shade.toFixed(3)}, ${FIGURE_PAINT.lit.toFixed(3)}, lit);
          outgoingLight = reflectedLight.indirectDiffuse + diffuseColor.rgb * ${SUN.toFixed(4)} * level + totalEmissiveRadiance;
        }`,
      );
  };
  return material;
}
