import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, PointLight, Points, ShaderMaterial, Vector3 } from 'three';
import type { Object3D } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { Scenery } from '../sim/terrain/mapData';
import { toThree } from './coords';
import { FIRE } from './viewConfig';

type Fire = Extract<Scenery, { kind: 'fire' }>;

/**
 * 場景裡一直在燒的火（SPEC §3.9）：火焰、火星、煙柱和光暈都是點精靈，動畫全在顯示卡上算，整張地圖只要四次繪製。
 * 火是地形的一部分，不洩漏敵人位置，所以不套迷霧：從遠處、霧裡也看得到火光和煙柱，可以當路標。
 * 戰鬥中擲彈兵丟出的火不是這個，仍照迷霧規則（SPEC §20）。
 */
export class FireLayer {
  readonly objects: Object3D[] = [];
  private readonly materials: ShaderMaterial[] = [];
  /** 每處火的位置（Three.js 座標，地面）和半徑 */
  readonly spots: { pos: Vector3; r: number }[];

  constructor(scenery: readonly Scenery[], terrain: TerrainQuery) {
    const fires = scenery.filter((s): s is Fire => s.kind === 'fire');
    this.spots = fires.map((f) => ({ pos: toThree({ x: f.x, y: f.y, z: terrain.heightAt(f.x, f.y) }), r: f.r }));
    if (fires.length === 0) return;
    const P = FIRE.particles;
    // 先畫光暈和煙，再畫火焰和火星，火焰才會在煙前面
    const layers = [
      { kind: 3, count: () => 1, blend: AdditiveBlending, order: 5 },
      { kind: 2, count: (r: number) => Math.round(P.smoke[0] + P.smoke[1] * r), blend: NormalBlending, order: 6 },
      { kind: 0, count: (r: number) => Math.round(P.flame[0] + P.flame[1] * r), blend: AdditiveBlending, order: 7 },
      { kind: 1, count: (r: number) => Math.round(P.ember[0] + P.ember[1] * r), blend: AdditiveBlending, order: 7 },
    ];
    let seed = 1;
    // 粒子的起始相位等由固定的序列決定，不用 Math.random，每次載入長得一樣
    const next = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (const layer of layers) {
      const pos: number[] = [];
      const seeds: number[] = [];
      const radii: number[] = [];
      for (const s of this.spots) {
        for (let i = 0; i < layer.count(s.r); i++) {
          pos.push(s.pos.x, s.pos.y, s.pos.z);
          seeds.push(next(), next(), next(), next());
          radii.push(s.r);
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('aSeed', new BufferAttribute(new Float32Array(seeds), 4));
      g.setAttribute('aR', new BufferAttribute(new Float32Array(radii), 1));
      const m = new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uScale: { value: 500 } },
        defines: { KIND: layer.kind },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: layer.blend,
      });
      const points = new Points(g, m);
      points.renderOrder = layer.order;
      // 粒子會飄出原本的範圍，不做視錐剔除
      points.frustumCulled = false;
      this.objects.push(points);
      this.materials.push(m);
    }
  }

  /** seconds：實際經過的時間；scale：一公尺在一單位距離外是幾個像素 */
  update(seconds: number, scale: number): void {
    for (const m of this.materials) {
      m.uniforms.uTime!.value = seconds;
      m.uniforms.uScale!.value = scale;
    }
  }
}

const S = FIRE.smoke;
const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute vec4 aSeed;
attribute float aR;
varying float vT;
void main() {
  vec3 p = position;
  float ang = aSeed.z * 6.2832;
  float t;
  float size;
#if KIND == 0
  // 火焰：從火堆裡往上竄，越高越小
  t = fract(uTime * (0.9 + aSeed.y * 0.8) + aSeed.x);
  float rr = aR * sqrt(aSeed.w) * (1.0 - 0.7 * t);
  p.x += cos(ang) * rr + sin(uTime * 3.0 + aSeed.x * 20.0) * 0.1 * t;
  p.z += sin(ang) * rr;
  p.y += t * (0.8 + aR * 0.9);
  size = (0.55 + aR * 0.35) * (1.0 - t * 0.75) * (0.7 + aSeed.w * 0.6);
#elif KIND == 1
  // 火星：飛得比較高，隨風飄
  t = fract(uTime * (0.3 + aSeed.y * 0.3) + aSeed.x);
  p.x += cos(ang) * aR * aSeed.w + sin(uTime * 2.0 + aSeed.x * 30.0) * 0.6 * t + t * ${S.drift.toFixed(2)} * 0.3;
  p.z += sin(ang) * aR * aSeed.w + cos(uTime * 1.7 + aSeed.y * 30.0) * 0.4 * t;
  p.y += 0.3 + t * (4.0 + aR * 2.0);
  size = 0.09;
#elif KIND == 2
  // 煙柱：慢慢升高、變大，往下風處偏
  t = fract(uTime * (${S.speed.toFixed(3)} + aSeed.y * 0.03) + aSeed.x);
  p.x += cos(ang) * aR * 0.6 * aSeed.w + t * t * ${S.drift.toFixed(2)};
  p.z += sin(ang) * aR * 0.6 * aSeed.w;
  p.y += 1.2 + t * ${S.height.toFixed(1)};
  size = 1.0 + aR * 0.5 + t * ${S.grow.toFixed(1)};
#else
  // 光暈：不動，亮度閃爍
  t = 0.75 + 0.15 * sin(uTime * 7.3 + aSeed.x * 10.0) + 0.1 * sin(uTime * 13.1 + aSeed.y * 10.0);
  p.y += 0.9;
  size = aR * ${FIRE.halo.toFixed(1)} + 2.0;
#endif
  vT = t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = size * uScale / max(-mv.z, 0.1);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
varying float vT;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a;
  vec3 c;
#if KIND == 0
  a = (1.0 - d * d) * (1.0 - vT) * smoothstep(0.0, 0.12, vT);
  c = mix(vec3(1.0, 0.82, 0.42), vec3(0.85, 0.22, 0.04), smoothstep(0.0, 0.65, vT)) * ${FIRE.flameGlow.toFixed(2)};
#elif KIND == 1
  a = (1.0 - d) * (1.0 - vT);
  c = vec3(1.0, 0.62, 0.22) * 2.0;
#elif KIND == 2
  a = (1.0 - d * d) * sin(3.14159 * vT) * ${S.alpha.toFixed(2)};
  c = vec3(0.15, 0.14, 0.13);
#else
  a = pow(1.0 - d, 2.2) * 0.22 * vT;
  c = vec3(1.0, 0.5, 0.18);
#endif
  gl_FragColor = vec4(c, a);
}`;

/**
 * 火光照亮周圍：固定幾盞點光源，每幀分給離鏡頭焦點最近的幾處火。
 * 光源數量不變，材質才不必重新編譯；沒有分到火的光源亮度是 0。
 */
export class FireLights {
  readonly lights: PointLight[] = [];

  constructor() {
    for (let i = 0; i < FIRE.light.count; i++) {
      const l = new PointLight(FIRE.light.color, 0, 1, 2);
      this.lights.push(l);
    }
  }

  update(spots: readonly { pos: Vector3; r: number }[], focus: Vector3, seconds: number): void {
    const L = FIRE.light;
    const near = [...spots].sort((a, b) => a.pos.distanceToSquared(focus) - b.pos.distanceToSquared(focus));
    this.lights.forEach((light, i) => {
      const s = near[i];
      if (!s) {
        light.intensity = 0;
        return;
      }
      const flicker = 0.85 + 0.1 * Math.sin(seconds * 9.1 + i * 2.3) + 0.05 * Math.sin(seconds * 23.7 + i);
      light.position.set(s.pos.x, s.pos.y + L.height, s.pos.z);
      light.intensity = L.intensity * s.r * flicker;
      light.distance = L.reach[0] + L.reach[1] * s.r;
    });
  }
}
