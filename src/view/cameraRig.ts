import type { Vec2, Vec3 } from '../sim/math';
import { clamp, wrapAngle } from '../sim/math';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import { CAMERA } from './viewConfig';

/** 可以即時調整的鏡頭參數：最遠距離，以及拉到最近和最遠時的俯角（度） */
export interface CameraTuning {
  readonly maxDistance: number;
  readonly nearPitch: number;
  readonly farPitch: number;
}

/** 鏡頭限制（SPEC §3.6）：最遠距離，以及鏡頭中心能不能移到某處 */
export interface CameraLimits {
  readonly maxDistance: number;
  /** 沒有設定時，地圖內都可以 */
  readonly allowed?: (p: Vec2) => boolean;
}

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
  private distance: number;
  private maxDistance: number;
  private nearPitch: number = CAMERA.minPitch;
  private farPitch: number = CAMERA.maxPitch;

  constructor(
    private readonly terrain: TerrainQuery,
    private readonly limits: CameraLimits = { maxDistance: CAMERA.maxDistance },
  ) {
    this.home = { x: terrain.width / 2, y: terrain.height / 2 };
    this.x = this.home.x;
    this.y = this.home.y;
    this.maxDistance = Math.max(CAMERA.minDistance + 1, limits.maxDistance);
    this.distance = this.startDistance;
  }

  private get startDistance(): number {
    return Math.min(CAMERA.startDistance, this.maxDistance);
  }

  /** 移到 (x, y)；不允許時，試著只沿一個方向移動，所以可以沿著邊界滑動 */
  private go(x: number, y: number): void {
    const nx = clamp(x, 0, this.terrain.width);
    const ny = clamp(y, 0, this.terrain.height);
    const ok = this.limits.allowed ?? (() => true);
    if (ok({ x: nx, y: ny })) {
      this.x = nx;
      this.y = ny;
    } else if (ok({ x: nx, y: this.y })) this.x = nx;
    else if (ok({ x: this.x, y: ny })) this.y = ny;
  }

  /** 依目前的鏡頭方向平移；right、forward 通常是 -1～1 */
  pan(right: number, forward: number, seconds: number): void {
    const k = CAMERA.panSpeed * this.distance * seconds;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    this.go(this.x + (right * cos + forward * sin) * k, this.y + (-right * sin + forward * cos) * k);
  }

  /** 正值向右轉 */
  rotate(direction: number, seconds: number): void {
    this.yaw = wrapAngle(this.yaw + direction * CAMERA.rotateSpeed * seconds);
  }

  get tuning(): CameraTuning {
    return { maxDistance: this.maxDistance, nearPitch: this.nearPitch, farPitch: this.farPitch };
  }

  /** 測試用的鏡頭調整；只影響畫面 */
  setTuning(t: CameraTuning): void {
    this.maxDistance = Math.max(CAMERA.minDistance + 1, t.maxDistance);
    this.nearPitch = t.nearPitch;
    this.farPitch = t.farPitch;
    this.distance = Math.min(this.distance, this.maxDistance);
  }

  /** 正值拉遠，負值拉近 */
  zoom(steps: number): void {
    this.distance = clamp(this.distance * CAMERA.zoomStep ** steps, CAMERA.minDistance, this.maxDistance);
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
    this.go(p.x, p.y);
  }

  reset(): void {
    this.x = this.home.x;
    this.y = this.home.y;
    this.yaw = 0;
    this.distance = this.startDistance;
  }

  pose(): CameraPose {
    // 俯角依這張地圖允許的縮放範圍分配，拉到最遠時最陡
    const k = (this.distance - CAMERA.minDistance) / (this.maxDistance - CAMERA.minDistance);
    const pitch = ((this.nearPitch + (this.farPitch - this.nearPitch) * k) * Math.PI) / 180;
    const back = Math.cos(pitch) * this.distance;
    const lookAt = { x: this.x, y: this.y, z: this.terrain.heightAt(this.x, this.y) };
    const x = this.x - Math.sin(this.yaw) * back;
    const y = this.y - Math.cos(this.yaw) * back;
    const z = Math.max(lookAt.z + Math.sin(pitch) * this.distance, this.terrain.heightAt(x, y) + CAMERA.groundClearance);
    return { position: { x, y, z }, lookAt };
  }
}
