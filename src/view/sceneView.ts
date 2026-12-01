import {
  BufferAttribute, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PerspectiveCamera, Scene, TorusGeometry, Vector3, WebGLRenderer,
} from 'three';
import type { BattleView } from '../sim/battle';
import type { TerrainHit, TerrainQuery } from '../sim/terrain/heightfield';
import type { CameraPose } from './cameraRig';
import { toSim, toThree } from './coords';
import { buildTerrainGeometry } from './terrainGeometry';
import { UnitsLayer } from './unitsLayer';
import { CAMERA, COLORS, LIGHT } from './viewConfig';

/** 標記離地面的距離（公尺），避免和地形重疊閃爍 */
const MARKER_LIFT = 0.06;
const FORWARD = new Vector3(0, 0, 1);

function terrainMesh(terrain: TerrainQuery): Mesh {
  const geometry = buildTerrainGeometry(terrain);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < terrain.vertexCount; i++) {
    const { z } = terrain.vertexAt(i);
    min = Math.min(min, z);
    max = Math.max(max, z);
  }
  // 依高度上色；搭配明暗，比較容易看出坡度
  const colors = new Float32Array(terrain.vertexCount * 3);
  const low = new Color(COLORS.terrainLow);
  const high = new Color(COLORS.terrainHigh);
  const c = new Color();
  for (let i = 0; i < terrain.vertexCount; i++) {
    c.lerpColors(low, high, (terrain.vertexAt(i).z - min) / Math.max(max - min, 1e-6)).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

function marker(color: number, radius: number): Mesh {
  const m = new Mesh(new TorusGeometry(radius, 0.06, 6, 28), new MeshBasicMaterial({ color }));
  m.visible = false;
  return m;
}

/** Three.js 場景。只讀取 BattleView，不會改變戰鬥。 */
export class SceneView {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
  private readonly units: UnitsLayer;
  private readonly hover = marker(COLORS.hover, 0.5);
  private readonly order = marker(COLORS.order, 0.8);
  private fixedSize: { width: number; height: number } | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, view: BattleView, groupSize: number) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene.background = new Color(COLORS.sky);
    const sun = new DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity);
    toThree(LIGHT.sunFrom, sun.position);
    this.units = new UnitsLayer(view.units, groupSize);
    this.scene.add(new HemisphereLight(LIGHT.skyColor, LIGHT.groundColor, LIGHT.ambientIntensity), sun, terrainMesh(view.terrain), ...this.units.objects, this.hover, this.order);
    this.resize();
  }

  /** 固定畫面解析度（效能測試用）；傳入 null 就恢復成視窗大小 */
  setFixedSize(size: { width: number; height: number } | null): void {
    this.fixedSize = size;
    this.resize();
  }

  resize(): void {
    const width = this.fixedSize?.width ?? Math.max(1, this.canvas.clientWidth);
    const height = this.fixedSize?.height ?? Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(this.fixedSize ? 1 : window.devicePixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setCamera(pose: CameraPose): void {
    toThree(pose.position, this.camera.position);
    this.camera.lookAt(toThree(pose.lookAt));
    this.camera.updateMatrixWorld();
  }

  /**
   * 畫面上的點（-1～1）對應到地面的位置。
   * 使用 sim 的地形碰撞計算，和單位腳底、之後的箭是同一套。
   */
  pickGround(ndcX: number, ndcY: number, terrain: TerrainQuery): TerrainHit | null {
    const from = this.camera.position;
    const dir = new Vector3(ndcX, ndcY, 0.5).unproject(this.camera).sub(from).normalize();
    return terrain.raycast(toSim(from), toSim(from.clone().addScaledVector(dir, CAMERA.far)));
  }

  showHover(hit: TerrainHit | null): void {
    this.place(this.hover, hit);
  }

  showOrder(hit: TerrainHit | null): void {
    this.place(this.order, hit);
  }

  private place(m: Mesh, hit: TerrainHit | null): void {
    m.visible = hit !== null;
    if (!hit) return;
    const normal = toThree(hit.normal);
    toThree(hit.point, m.position).addScaledVector(normal, MARKER_LIFT);
    m.quaternion.setFromUnitVectors(FORWARD, normal);
  }

  render(view: BattleView, alpha: number): void {
    this.units.update(view.units, view.terrain, alpha);
    this.renderer.render(this.scene, this.camera);
  }

  /** 效能報告用的顯示卡和解析度資料 */
  info(): { gpu: string; width: number; height: number; drawCalls: number; triangles: number } {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }
}
