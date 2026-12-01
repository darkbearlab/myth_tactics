import type { Vec2, Vec3 } from '../sim/math';
import { clamp, wrapAngle } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { CAMERA } from './viewConfig';

export interface CameraPose {
  readonly position: Vec3;
  readonly lookAt: Vec3;
}

/**
 * 鏡頭狀態（使用 sim 座標，不依賴 Three.js）。
 * yaw 是 0 時朝北看；俯角有上下限，由縮放距離決定。
 */
export class CameraRig {
  private home: Vec2;
  private x: number;
  private y: number;
  private yaw = 0;
  private distance: number = CAMERA.startDistance;

  constructor(private readonly terrain: TerrainQuery) {
    this.home = { x: terrain.width / 2, y: terrain.height / 2 };
    this.x = this.home.x;
    this.y = this.home.y;
  }

  /** 依目前的鏡頭方向平移；right、forward 通常是 -1～1 */
  pan(right: number, forward: number, seconds: number): void {
    const k = CAMERA.panSpeed * this.distance * seconds;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    this.x = clamp(this.x + (right * cos + forward * sin) * k, 0, this.terrain.width);
    this.y = clamp(this.y + (-right * sin + forward * cos) * k, 0, this.terrain.height);
  }

  /** 正值向右轉 */
  rotate(direction: number, seconds: number): void {
    this.yaw = wrapAngle(this.yaw + direction * CAMERA.rotateSpeed * seconds);
  }

  /** 正值拉遠，負值拉近 */
  zoom(steps: number): void {
    this.distance = clamp(this.distance * CAMERA.zoomStep ** steps, CAMERA.minDistance, CAMERA.maxDistance);
  }

  /** 把鏡頭移到指定位置附近，但不會太靠近地圖邊緣；重設時也會回到這裡 */
  focus(p: Vec2): void {
    const inset = (value: number, size: number): number => {
      const margin = Math.min(CAMERA.focusInset, size / 2);
      return clamp(value, margin, size - margin);
    };
    this.home = { x: inset(p.x, this.terrain.width), y: inset(p.y, this.terrain.height) };
    this.reset();
  }

  /** 鏡頭中心對準的地面位置 */
  get center(): Vec2 {
    return { x: this.x, y: this.y };
  }

  /** 只移動鏡頭，不改變角度和縮放 */
  moveTo(p: Vec2): void {
    this.x = clamp(p.x, 0, this.terrain.width);
    this.y = clamp(p.y, 0, this.terrain.height);
  }

  reset(): void {
    this.x = this.home.x;
    this.y = this.home.y;
    this.yaw = 0;
    this.distance = CAMERA.startDistance;
  }

  pose(): CameraPose {
    const k = (this.distance - CAMERA.minDistance) / (CAMERA.maxDistance - CAMERA.minDistance);
    const pitch = ((CAMERA.minPitch + (CAMERA.maxPitch - CAMERA.minPitch) * k) * Math.PI) / 180;
    const back = Math.cos(pitch) * this.distance;
    const lookAt = { x: this.x, y: this.y, z: this.terrain.heightAt(this.x, this.y) };
    const x = this.x - Math.sin(this.yaw) * back;
    const y = this.y - Math.cos(this.yaw) * back;
    const z = Math.max(lookAt.z + Math.sin(pitch) * this.distance, this.terrain.heightAt(x, y) + CAMERA.groundClearance);
    return { position: { x, y, z }, lookAt };
  }
}
