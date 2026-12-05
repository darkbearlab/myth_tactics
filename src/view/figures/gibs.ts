import { Matrix4, Quaternion, Vector3 } from 'three';
import { GORE } from '../fx/goreConfig';

/**
 * 斷下來的一塊（頭、手、炸碎的身體部位）：幾塊方塊黏在一起，像剛體一樣飛出去、旋轉、
 * 在地上彈跳，最後停在地上（SPEC §10）。Three.js 座標（y 往上）。只是畫面
 */
export interface Chunk {
  /** 這一塊包含的方塊（方塊人裡的編號），以及每塊相對於中心的矩陣 */
  readonly parts: readonly number[];
  readonly rel: readonly Matrix4[];
  readonly pos: Vector3;
  readonly vel: Vector3;
  readonly quat: Quaternion;
  /** 旋轉軸乘上每秒的弧度 */
  readonly spin: Vector3;
  /** 中心離地多高時算碰到地面 */
  readonly radius: number;
  resting: boolean;
  /** 留下血滴的累計（每滿 1 滴一滴） */
  trail: number;
}

const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _m = new Matrix4();
const _dq = new Quaternion();
const _axis = new Vector3();

/** worlds 是這些方塊目前的世界矩陣 */
export function makeChunk(parts: readonly number[], worlds: readonly Matrix4[], vel: Vector3, spin: Vector3): Chunk {
  const center = new Vector3();
  let biggest = 0;
  let radius = 0.05;
  for (const w of worlds) {
    w.decompose(_p, _q, _s);
    center.add(_p);
    const volume = _s.x * _s.y * _s.z;
    if (volume > biggest) {
      biggest = volume;
      radius = Math.max(0.03, Math.min(_s.x, _s.y, _s.z) / 2);
    }
  }
  center.divideScalar(Math.max(1, worlds.length));
  const toCenter = new Matrix4().makeTranslation(-center.x, -center.y, -center.z);
  return {
    parts,
    rel: worlds.map((w) => new Matrix4().multiplyMatrices(toCenter, w)),
    pos: center,
    vel: vel.clone(),
    quat: new Quaternion(),
    spin: spin.clone(),
    radius,
    resting: false,
    trail: 0,
  };
}

/** 移動一塊；groundAt(x, z) 回傳該處的地面高度。回傳這一步是否第一次碰到地面 */
export function stepChunk(c: Chunk, dt: number, groundAt: (x: number, z: number) => number): boolean {
  if (c.resting || dt <= 0) return false;
  const G = GORE.gib;
  c.vel.y -= GORE.gravity * dt;
  c.pos.addScaledVector(c.vel, dt);
  const rate = c.spin.length();
  if (rate > 1e-6) c.quat.premultiply(_dq.setFromAxisAngle(_axis.copy(c.spin).divideScalar(rate), rate * dt));
  const floor = groundAt(c.pos.x, c.pos.z) + c.radius;
  if (c.pos.y > floor) return false;
  // 碰到地面：往上彈一點，水平速度和旋轉變慢；夠慢就停下
  const hard = c.vel.y < -1;
  c.pos.y = floor;
  c.vel.y = -c.vel.y * G.bounce;
  c.vel.x *= G.friction;
  c.vel.z *= G.friction;
  c.spin.multiplyScalar(G.friction);
  if (c.vel.length() < G.rest) {
    c.resting = true;
    c.vel.set(0, 0, 0);
  }
  return hard;
}

/** 這一塊裡第 k 個方塊的世界矩陣 */
export function chunkMatrix(c: Chunk, k: number, out: Matrix4): Matrix4 {
  return out.multiplyMatrices(_m.compose(c.pos, c.quat, _s.set(1, 1, 1)), c.rel[k]!);
}
