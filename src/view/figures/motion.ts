import { Matrix4, Vector3 } from 'three';
import { BODY, GEAR } from './figureSpec';
import type { FigureKind, FigureState } from './pose';
import { BONE, BONE_COUNT, bendBow, frame, poseFigure } from './pose';
import motionJson from './motionData.json';
import { SAMPLE_SIZE, SLOT } from './motionFormat';
import type { MotionClip, MotionData } from './motionFormat';

/**
 * 方塊人的動作（SPEC §10）：動作資料由 Mixamo 的動作轉換而來（tools/bakeMotion.ts），
 * 只存各節骨頭的方向；套上去時長度仍用方塊人的身高比例。
 * 拿著武器的手臂沿用 pose.ts 程式產生的拿法；出手時整隻手臂照動作資料，武器跟著手。
 */
export { SAMPLE_SIZE, SLOT } from './motionFormat';
export type { ClipId, MotionClip, MotionData } from './motionFormat';

export const MOTION = motionJson as unknown as MotionData;

export type Sample = Float32Array;
export const makeSample = (): Sample => new Float32Array(SAMPLE_SIZE);

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (k: number): number => {
  const t = clamp(k, 0, 1);
  return t * t * (3 - 2 * t);
};

/** 取動作在 u（0～1）位置的姿勢；循環的動作會繞回開頭，格與格之間線性內插 */
export function sampleClip(clip: MotionClip, u: number, out: Sample): Sample {
  const n = clip.frames.length;
  let f: number;
  if (clip.loop) f = (((u % 1) + 1) % 1) * n;
  else f = clamp(u, 0, 1) * (n - 1);
  const i = Math.floor(f);
  const k = f - i;
  const a = clip.frames[i % n]!;
  const b = clip.frames[clip.loop ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
  for (let j = 0; j < SAMPLE_SIZE; j++) out[j] = a[j]! + (b[j]! - a[j]!) * k;
  return out;
}

/** out = a 和 b 依 w 混合（方向混合後不必正規化，套用時會處理） */
export function mixSample(a: Sample, b: Sample, w: number, out: Sample): Sample {
  for (let j = 0; j < SAMPLE_SIZE; j++) out[j] = a[j]! + (b[j]! - a[j]!) * w;
  return out;
}

const _p = new Vector3();
const _q = new Vector3();
const _r = new Vector3();
const _s = new Vector3();
const _t = new Vector3();
const _m = new Matrix4();
const _m2 = new Matrix4();
const v = (s: Sample, slot: number, out: Vector3): Vector3 => out.set(s[slot]!, s[slot + 1]!, s[slot + 2]!);
const SHOULDER_UP = BODY.shoulderY - BODY.hipY - BODY.waist;

/** 依動作資料擺好身體的 15 根骨頭（骨盆到腳） */
export function applyBody(s: Sample, bones: Matrix4[]): void {
  const B = BODY;
  frame(bones[BONE.pelvis]!, v(s, SLOT.pelvisAt, _p), v(s, SLOT.pelvisUp, _q), v(s, SLOT.pelvisFwd, _r));
  frame(bones[BONE.chest]!, _p.set(0, B.waist, 0).applyMatrix4(bones[BONE.pelvis]!), v(s, SLOT.chestUp, _q), v(s, SLOT.chestFwd, _r));
  const chest = bones[BONE.chest]!;
  frame(bones[BONE.head]!, _p.set(0, SHOULDER_UP + 0.025, 0).applyMatrix4(chest), v(s, SLOT.headUp, _q), v(s, SLOT.headFwd, _r));
  const forward = new Vector3(1, 0, 0).transformDirection(chest);
  for (const [bone, slot, z] of [[BONE.armL, SLOT.armL, -B.shoulderHalf], [BONE.armR, SLOT.armR, B.shoulderHalf]] as const) {
    const shoulder = _p.set(0, SHOULDER_UP, z).applyMatrix4(chest);
    const thumb = v(s, slot + 9, _t);
    v(s, slot, _q).normalize();
    frame(bones[bone]!, shoulder, _r.copy(_q).negate(), forward);
    shoulder.addScaledVector(_q, B.upperArm);
    v(s, slot + 3, _q).normalize();
    frame(bones[bone + 1]!, shoulder, _r.copy(_q).negate(), thumb);
    shoulder.addScaledVector(_q, B.forearm);
    v(s, slot + 6, _q);
    frame(bones[bone + 2]!, shoulder, _r.copy(_q).negate(), thumb);
  }
  const pelvisFwd = new Vector3(1, 0, 0).transformDirection(bones[BONE.pelvis]!);
  for (const [bone, slot, z] of [[BONE.thighL, SLOT.legL, -B.hipHalf], [BONE.thighR, SLOT.legR, B.hipHalf]] as const) {
    const hip = _p.set(0, 0, z).applyMatrix4(bones[BONE.pelvis]!);
    v(s, slot, _q).normalize();
    frame(bones[bone]!, hip, _r.copy(_q).negate(), pelvisFwd);
    hip.addScaledVector(_q, B.thigh);
    v(s, slot + 3, _q).normalize();
    frame(bones[bone + 1]!, hip, _r.copy(_q).negate(), pelvisFwd);
    hip.addScaledVector(_q, B.shin);
    frame(bones[bone + 2]!, hip, v(s, slot + 6, _s), v(s, slot + 9, _t));
  }
}

const range = (a: number, b: number): number[] => Array.from({ length: b - a }, (_, i) => a + i);
const ARM_L = [BONE.armL, BONE.foreL, BONE.handL];
const ARM_R = [BONE.armR, BONE.foreR, BONE.handR];
const BOW = [BONE.bow, ...range(BONE.bowSeg, BONE_COUNT)];
/** 不出手時，哪些骨頭沿用程式產生的拿法（拿著東西的手臂和武器） */
function carried(kind: FigureKind, ready: boolean): readonly number[] {
  if (kind === 'guard') return [...ARM_L, ...ARM_R, BONE.weapon, BONE.shield];
  if (kind === 'polearm') return ready ? [...ARM_L, ...ARM_R, BONE.weapon] : [...ARM_R, BONE.weapon];
  return [...ARM_L, ...BOW];
}

/**
 * 把 from 裡的這些骨頭搬過來，跟著新的胸部轉身和移動。
 * 站著時只跟轉身（繞垂直軸），不跟前後彎腰，武器才不會隨著身體前傾而指向地面；
 * 倒地時（whole）整個跟著胸部轉。
 */
function follow(list: readonly number[], from: readonly Matrix4[], bones: Matrix4[], whole = false): void {
  if (whole) {
    _m.copy(from[BONE.chest]!).invert().premultiply(bones[BONE.chest]!);
    for (const i of list) bones[i]!.multiplyMatrices(_m, from[i]!);
    return;
  }
  const yaw = (m: Matrix4): number => {
    const f = _s.set(1, 0, 0).transformDirection(m);
    return Math.atan2(-f.z, f.x);
  };
  const a = _p.setFromMatrixPosition(from[BONE.chest]!);
  const b = _q.setFromMatrixPosition(bones[BONE.chest]!);
  _m.makeTranslation(-a.x, -a.y, -a.z)
    .premultiply(_m2.makeRotationY(yaw(bones[BONE.chest]!) - yaw(from[BONE.chest]!)))
    .premultiply(_m2.makeTranslation(b.x, b.y, b.z));
  for (const i of list) bones[i]!.multiplyMatrices(_m, from[i]!);
}

const grip = (bones: readonly Matrix4[], hand: number, out: Vector3): Vector3 => out.set(0, -BODY.hand * 0.45, 0).applyMatrix4(bones[hand]!);

/** 出手時武器跟著手：盾在左手前、劍沿拇指方向；長戟從右手穿過左手；弓由兩手的距離決定拉多滿 */
function gearFromHands(kind: FigureKind, bones: Matrix4[]): void {
  const chest = bones[BONE.chest]!;
  const forward = new Vector3(1, 0, 0).transformDirection(chest);
  const up = new Vector3(0, 1, 0).transformDirection(chest);
  if (kind === 'guard') {
    frame(bones[BONE.shield]!, grip(bones, BONE.handL, _p).addScaledVector(forward, 0.06), up, forward);
    const blade = new Vector3(1, 0, 0).transformDirection(bones[BONE.handR]!);
    frame(bones[BONE.weapon]!, grip(bones, BONE.handR, _p).addScaledVector(blade, -0.07), blade, forward);
  } else if (kind === 'polearm') {
    const back = grip(bones, BONE.handR, _p);
    const shaft = grip(bones, BONE.handL, _q).sub(back).normalize();
    frame(bones[BONE.weapon]!, back.addScaledVector(shaft, -0.32), shaft, up);
  } else {
    const left = grip(bones, BONE.handL, _p);
    const aim = left.clone().sub(grip(bones, BONE.handR, _q));
    const L = GEAR.longbow;
    const draw = clamp((aim.length() - L.brace) / (L.draw - L.brace), 0, 1);
    const face = draw > 0.05 ? aim.normalize() : forward;
    // 弓身和箭垂直，盡量直立
    const along = up.clone().addScaledVector(face, -up.dot(face));
    frame(bones[BONE.bow]!, left, along, face);
    bendBow(bones, draw);
  }
}

/** 上半身（胸、頭、手臂和手上的東西）繞胸部原點、沿胸部的左右軸轉 angle（正值往後仰） */
const UPPER = [BONE.chest, BONE.head, ...ARM_L, ...ARM_R, BONE.weapon, BONE.shield, ...BOW];
function tiltUpper(bones: Matrix4[], angle: number): void {
  if (angle === 0) return;
  const chest = bones[BONE.chest]!;
  const pivot = _p.setFromMatrixPosition(chest);
  const axis = _q.set(0, 0, 1).transformDirection(chest);
  _m.makeTranslation(-pivot.x, -pivot.y, -pivot.z)
    .premultiply(_m2.makeRotationAxis(axis, angle))
    .premultiply(_m2.makeTranslation(pivot.x, pivot.y, pivot.z));
  for (const b of UPPER) bones[b]!.premultiply(_m);
}

const C = MOTION.clips;
/** 動作資料本身的走路和小跑速度（公尺／秒） */
export const WALK_SPEED = C.walk.cycle! / C.walk.duration;
export const JOG_SPEED = C.jog.cycle! / C.jog.duration;
const walkWeight = (speed: number): number => clamp(speed / WALK_SPEED, 0, 1);
const jogWeight = (speed: number): number => clamp((speed - WALK_SPEED) / (JOG_SPEED - WALK_SPEED), 0, 1);

/** 這個速度下，一個步伐循環前進多遠；步伐相位照實際走的距離前進，腳才不會滑 */
export function cycleLength(speed: number): number {
  const full = C.walk.cycle! + (C.jog.cycle! - C.walk.cycle!) * jogWeight(speed);
  // 比動作資料的小跑還快時，步伐拉長一些、步頻也加快（各占一半）
  return full * Math.max(0.35, walkWeight(speed)) * Math.max(1, Math.sqrt(speed / JOG_SPEED));
}

/** 動作的種類；種類改變時畫面會淡入淡出，不會跳 */
export function motionMode(s: FigureState): string {
  if (s.dead) return 'dead';
  if (s.fallen > 0) return 'pinned';
  if (s.action) return `act:${s.action.kind}`;
  return s.ready ? 'ready' : 'free';
}

function actionClip(kind: FigureKind): MotionClip {
  return kind === 'archer' ? C.draw : kind === 'polearm' ? C.thrust : C.slash;
}

export interface MotionScratch {
  readonly a: Sample;
  readonly b: Sample;
  readonly c: Sample;
  readonly carry: Matrix4[];
}
export const makeScratch = (): MotionScratch => ({
  a: makeSample(), b: makeSample(), c: makeSample(), carry: Array.from({ length: BONE_COUNT }, () => new Matrix4()),
});

/** 依狀態擺出方塊人的姿勢（人物座標）：身體照動作資料，拿武器的手照程式產生的拿法 */
export function animateFigure(s: FigureState, bones: Matrix4[], w: MotionScratch): void {
  const act = s.dead || s.fallen > 0.5 ? null : s.action;
  // 程式產生的姿勢：拿武器的手臂、弓弦等都從這裡來
  poseFigure({ ...s, action: null, fallen: 0, dead: false, flinch: 0 }, w.carry);
  for (let i = 0; i < BONE_COUNT; i++) bones[i]!.copy(w.carry[i]!);

  if (s.dead) {
    applyBody(sampleClip(C.death, s.diedFor / C.death.duration, w.a), bones);
    follow(carried(s.kind, false), w.carry, bones, true);
    return;
  }
  if (act) {
    const clip = actionClip(s.kind);
    const hit = clip.hit ?? 0.5;
    // 弓手放箭後把弓放下：倒著播拉弓
    const u = act.phase === 'windup' ? act.progress * hit : s.kind === 'archer' ? hit * (1 - smooth(act.progress)) : hit + act.progress * (1 - hit);
    applyBody(sampleClip(clip, u, w.a), bones);
    gearFromHands(s.kind, bones);
    if (act.kind === 'shoot') tiltUpper(bones, s.aimPitch);
  } else {
    // 原地：呼吸或架式；移動：走路和小跑依速度混合，再和原地的姿勢混合
    const base = s.ready && s.kind !== 'archer' ? C.guardReady : C.idle;
    sampleClip(base, s.time / base.duration, w.a);
    const walk = walkWeight(s.speed);
    if (walk > 0) {
      sampleClip(C.walk, s.stride, w.b);
      mixSample(w.b, sampleClip(C.jog, s.stride, w.c), jogWeight(s.speed), w.b);
      mixSample(w.a, w.b, walk, w.a);
    }
    applyBody(w.a, bones);
    follow(carried(s.kind, s.ready), w.carry, bones);
  }
  tiltUpper(bones, s.flinch * 0.25);
  if (s.kind === 'guard' && s.block > 0) {
    const back = _p.set(-1, 0, 0).transformDirection(bones[BONE.chest]!).multiplyScalar(0.06 * s.block);
    bones[BONE.shield]!.premultiply(_m.makeTranslation(back.x, back.y, back.z));
  }
  // 被撲倒：整個人以腳為軸往後倒
  if (s.fallen > 0) {
    _m.makeRotationZ((Math.PI / 2) * s.fallen).setPosition(0, 0.13 * s.fallen, 0);
    for (const m of bones) m.premultiply(_m);
  }
}
