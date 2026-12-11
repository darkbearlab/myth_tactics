import { Matrix4, Vector3 } from 'three';
import { BODY, GEAR } from './figureSpec';
import type { DeathFall } from './deathFall';
import type { FigureKind, FigureState } from './pose';
import { BONE, BONE_COUNT, PROCEDURAL_KINDS, bendBow, isSpear, frame, poseFigure } from './pose';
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
  if (isSpear(kind)) return ready ? [...ARM_L, ...ARM_R, BONE.weapon] : [...ARM_R, BONE.weapon];
  if (kind === 'archer') return [...ARM_L, ...BOW];
  return [];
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

const DOWN = new Vector3(0, -1, 0);
/**
 * 武器跟著手：盾在左手前、劍沿拇指方向；長戟從右手穿過左手；弓由兩手的距離決定拉多滿。
 * 其他兵種沒有程式產生的拿法：舉起或出手時（hold），右手的武器沿拇指方向、小圓盾的盾面朝手指的方向；
 * 垂手拿著時，手的方向在動作資料裡偏向身體內側，改成依身體的前方往前下垂（CARRY）。
 */
function gearFromHands(kind: FigureKind, bones: Matrix4[], hold: boolean, act: FigureState['action'] = null): void {
  const chest = bones[BONE.chest]!;
  const forward = new Vector3(1, 0, 0).transformDirection(chest);
  const up = new Vector3(0, 1, 0).transformDirection(chest);
  const thumb = (hand: number): Vector3 => new Vector3(1, 0, 0).transformDirection(bones[hand]!);
  if (kind === 'guard') {
    frame(bones[BONE.shield]!, grip(bones, BONE.handL, _p).addScaledVector(forward, 0.06), up, forward);
    const blade = thumb(BONE.handR);
    frame(bones[BONE.weapon]!, grip(bones, BONE.handR, _p).addScaledVector(blade, -0.07), blade, forward);
  } else if (isSpear(kind)) {
    const back = grip(bones, BONE.handR, _p);
    const shaft = grip(bones, BONE.handL, _q).sub(back).normalize();
    frame(bones[BONE.weapon]!, back.addScaledVector(shaft, -0.32), shaft, up);
  } else if (kind === 'archer') {
    const left = grip(bones, BONE.handL, _p);
    const aim = left.clone().sub(grip(bones, BONE.handR, _q));
    // 兩手垂在身側時距離也很遠，不能只看距離：右手碰到弦（NOCK.at）之後才搭箭、拉弦；
    // 放箭後（恢復）箭已經射出去，弦彈回上弦的位置
    const nocked = act !== null && act.phase === 'windup' && act.progress >= NOCK.at;
    const draw = nocked ? clamp((aim.length() - NOCK.near) / (NOCK.full - NOCK.near), 0, 1) : 0;
    const face = nocked ? aim.normalize() : forward;
    // 弓身和箭垂直，盡量直立
    const along = up.clone().addScaledVector(face, -up.dot(face));
    frame(bones[BONE.bow]!, left, along, face);
    bendBow(bones, draw, nocked);
  } else {
    const ahead = new Vector3(forward.x, 0, forward.z).normalize();
    // 大劍士的動作資料一直是雙手握劍（拳頭握柄時，劍沿著拇指方向），垂手時也不改拿法
    const dir = hold || kind === 'greatsword' ? thumb(BONE.handR) : ahead.clone().multiplyScalar(CARRY[kind] ?? 0.6).add(DOWN).normalize();
    // 柄尾在手下方一點，讓手握在柄的中間；榴彈直接放在手心；大劍的手握在護手下方
    const back = kind === 'grenadier' ? 0 : kind === 'sapper' ? 0.12 : kind === 'greatsword' ? GEAR.greatsword.length - GEAR.greatsword.blade - 0.06 : 0.06;
    const at = grip(bones, BONE.handR, _p);
    if (kind === 'greatsword') {
      // 雙手握：劍柄的中心線從兩手中間穿過（方向仍照右手）；動作資料換成方塊人的手臂長度後，兩手會稍微錯開
      const off = grip(bones, BONE.handL, _q).sub(at);
      at.addScaledVector(off.addScaledVector(dir, -off.dot(dir)), 0.5);
    }
    frame(bones[BONE.weapon]!, at.addScaledVector(dir, -back), dir, ahead);
    if (kind === 'skirmisher') {
      const fingers = new Vector3(0, -1, 0).transformDirection(bones[BONE.handL]!);
      // 垂手時盾面朝前、直立；舉起時盾面朝手指的方向
      const face = hold ? fingers : ahead;
      frame(bones[BONE.shield]!, grip(bones, BONE.handL, _q).addScaledVector(face, 0.03), hold ? thumb(BONE.handL) : up, face);
    }
  }
}
/**
 * 拉弓動作（Mixamo 的 draw）裡，右手在 at（準備動作的進度）碰到弦，這時兩手相距 near 公尺；
 * 準備結束時拉滿，兩手相距 full 公尺。從動作資料量出來的，換動作資料要重量（測試會檢查）
 */
export const NOCK = { at: 0.56, near: 0.39, full: 0.84 } as const;

/** 垂手拿著時，武器往前伸的程度（往下是 1）：彎刀往前下、鎬幾乎垂直、棍子斜向前下 */
const CARRY: Partial<Record<FigureKind, number>> = { skirmisher: 1.2, sapper: 0.25, giant: 0.8, grunt: 0.7 };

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

/** 每個兵種用哪些動作；gaits 由慢到快，依速度混合 */
interface Moves {
  readonly idle: MotionClip;
  readonly ready: MotionClip;
  readonly gaits: readonly MotionClip[];
  readonly melee: MotionClip;
  readonly shoot?: MotionClip;
  readonly plant?: MotionClip;
  readonly death: MotionClip;
  /** 受擊：有的話，被打中時混入這個動作，取代上半身往後仰 */
  readonly hurt?: MotionClip;
  /** 倒地動作從第幾秒開始播：Mutant 的倒地動作開頭約 0.55 秒幾乎不動，跳過才不會死了還站著 */
  readonly deathFrom?: number;
}
const HUMAN = { idle: C.idle, ready: C.guardReady, gaits: [C.walk, C.jog], death: C.death, melee: C.slash } as const;
const MONSTER = { idle: C.mIdle, ready: C.mIdle, gaits: [C.mWalk, C.mRun], death: C.mDeath, deathFrom: 0.55, melee: C.mSwipe } as const;
const MOVES: Readonly<Record<FigureKind, Moves>> = {
  guard: HUMAN,
  polearm: { ...HUMAN, melee: C.thrust },
  militia: { ...HUMAN, melee: C.thrust },
  herbalist: HUMAN,
  maiden: { ...HUMAN, shoot: C.toss },
  // 弓手原本就用拉弓的動作出手（近戰也是），維持不變
  archer: { ...HUMAN, ready: C.idle, melee: C.draw, shoot: C.draw },
  // 輕裝手很快：比小跑還快時換成跑步
  skirmisher: { ...HUMAN, gaits: [C.walk, C.jog, C.run], shoot: C.toss },
  sapper: { ...HUMAN, plant: C.kneel },
  grenadier: { ...HUMAN, shoot: C.toss },
  giant: { ...HUMAN, melee: C.overhead },
  grunt: MONSTER,
  hulk: { ...MONSTER, melee: C.mPunch },
  runner: MONSTER,
  pouncer: MONSTER,
  // 大劍士：Mixamo 的 Great Sword 系列（設計師在 2026-12-05 選定）；架式是雙手舉劍格擋，倒地沿用人類的
  greatsword: { idle: C.gsIdle, ready: C.gsBlock, gaits: [C.gsWalk, C.gsRun], death: C.death, melee: C.gsSlash, hurt: C.gsImpact },
};

/**
 * 依方向倒地的動作（SPEC §10）：Mixamo 的 Standing React Death 開頭先踉蹌一陣子才倒，
 * 從第幾秒開始播，倒得才不會拖太久【暫定】
 */
const FALLS: Readonly<Record<Exclude<DeathFall, 'classic'>, { readonly clip: MotionClip; readonly from: number }>> = {
  back: { clip: C.deathBack, from: 1.2 },
  fwd: { clip: C.deathFwd, from: 0.5 },
  left: { clip: C.deathLeft, from: 0.75 },
  right: { clip: C.deathRight, from: 0.7 },
  fly: { clip: C.deathFly, from: 0.2 },
};

/** 陣亡時播哪個動作：原本的往後倒用兵種自己的（怪物是 Mutant 的倒地） */
function deathClip(moves: Moves, fall: DeathFall | undefined): { clip: MotionClip; from: number } {
  if (!fall || fall === 'classic') return { clip: moves.death, from: moves.deathFrom ?? 0 };
  return FALLS[fall];
}

const gaitSpeed = (c: MotionClip): number => c.cycle! / c.duration;
/** 動作資料本身的走路和小跑速度（公尺／秒） */
export const WALK_SPEED = gaitSpeed(C.walk);
export const JOG_SPEED = gaitSpeed(C.jog);

/** 這個速度落在哪兩種步伐之間（i 和 i + 1，混合 k），以及和原地姿勢的混合 walk */
function gait(gaits: readonly MotionClip[], speed: number): { i: number; k: number; walk: number } {
  let i = 0;
  while (i < gaits.length - 2 && speed > gaitSpeed(gaits[i + 1]!)) i++;
  const a = gaitSpeed(gaits[i]!);
  const k = gaits.length > 1 ? clamp((speed - a) / (gaitSpeed(gaits[i + 1]!) - a), 0, 1) : 0;
  return { i, k, walk: clamp(speed / gaitSpeed(gaits[0]!), 0, 1) };
}

/** 這個速度下，一個步伐循環前進多遠；步伐相位照實際走的距離前進，腳才不會滑。speed 是人物座標的速度 */
export function cycleLength(kind: FigureKind, speed: number): number {
  const g = MOVES[kind].gaits;
  const { i, k, walk } = gait(g, speed);
  const next = g[Math.min(g.length - 1, i + 1)]!;
  const full = g[i]!.cycle! + (next.cycle! - g[i]!.cycle!) * k;
  // 比最快的步伐還快時，步伐拉長一些、步頻也加快（各占一半）
  return full * Math.max(0.35, walk) * Math.max(1, Math.sqrt(speed / gaitSpeed(g[g.length - 1]!)));
}

/** 動作的種類；種類改變時畫面會淡入淡出，不會跳 */
export function motionMode(s: FigureState): string {
  if (s.dead) return 'dead';
  if (s.fallen > 0) return 'pinned';
  if (s.action) return `act:${s.action.kind}`;
  if (s.pounce) return `pounce:${s.pounce.phase}`;
  return s.ready ? 'ready' : 'free';
}

function actionClip(kind: FigureKind, act: NonNullable<FigureState['action']>): MotionClip {
  const m = MOVES[kind];
  if (act.kind === 'shoot') return m.shoot ?? m.melee;
  if (act.kind === 'plant') return m.plant ?? m.melee;
  return m.melee;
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

/** 受擊動作從哪裡開始取（0～1），flinch 從 1 降到 0 時往後播多少 */
const HURT_FROM = 0.15;
const HURT_SPAN = 0.35;

/** 撲擊時骨盆往上的高度只留這個比例：原動作原地跳得很高，飛撲的距離由 sim 決定 */
const LEAP_HEIGHT = 0.45;

/** 依狀態擺出方塊人的姿勢（人物座標）：身體照動作資料，盾衛、長柄手、弓手拿武器的手照程式產生的拿法 */
export function animateFigure(s: FigureState, bones: Matrix4[], w: MotionScratch): void {
  const moves = MOVES[s.kind];
  const act = s.dead || s.fallen > 0.5 ? null : s.action;
  const procedural = PROCEDURAL_KINDS.includes(s.kind);
  // 程式產生的姿勢：拿武器的手臂、弓弦等都從這裡來
  if (procedural) {
    poseFigure({ ...s, action: null, fallen: 0, dead: false, flinch: 0 }, w.carry);
    for (let i = 0; i < BONE_COUNT; i++) bones[i]!.copy(w.carry[i]!);
  } else {
    for (const m of bones) m.identity();
  }

  if (s.dead) {
    const fall = deathClip(moves, s.fall);
    applyBody(sampleClip(fall.clip, (s.diedFor + fall.from) / fall.clip.duration, w.a), bones);
    if (procedural) follow(carried(s.kind, false), w.carry, bones, true);
    else gearFromHands(s.kind, bones, true);
    return;
  }
  if (act) {
    const clip = actionClip(s.kind, act);
    const hit = clip.hit ?? 1;
    // 弓手放箭後把弓放下：倒著播拉弓；爆破兵放好炸藥後站起來：倒著播跪下
    const reverse = s.kind === 'archer' || act.kind === 'plant';
    const u = act.phase === 'windup' ? act.progress * hit : reverse ? hit * (1 - smooth(act.progress)) : hit + act.progress * (1 - hit);
    applyBody(sampleClip(clip, u, w.a), bones);
    gearFromHands(s.kind, bones, true, act);
    if (s.kind === 'archer' && act.kind === 'shoot') tiltUpper(bones, s.aimPitch);
    // 榴彈丟出去之後，手上暫時是空的，過一陣子才拿出下一顆
    if (s.kind === 'grenadier' && act.kind === 'shoot' && act.phase === 'recovery' && act.progress < 0.7) bones[BONE.weapon]!.makeScale(0, 0, 0);
  } else if (s.pounce && C.mLeap.leap) {
    // 撲擊：蓄力是起跳前的下蹲，飛撲停在空中的那一段，壓住時播落地後的部分
    const [up, down] = C.mLeap.leap;
    const p = s.pounce;
    const u = p.phase === 'windup' ? p.progress * up : p.phase === 'leap' ? up + (down - up) * 0.9 * p.progress : down + (1 - down) * 0.5 * p.progress;
    sampleClip(C.mLeap, u, w.a);
    const rest = C.mLeap.frames[0]![1]!;
    w.a[1] = rest + (w.a[1]! - rest) * LEAP_HEIGHT;
    applyBody(w.a, bones);
    gearFromHands(s.kind, bones, true);
  } else {
    // 原地：呼吸或架式；移動：步伐依速度混合，再和原地的姿勢混合
    const base = s.ready ? moves.ready : moves.idle;
    sampleClip(base, s.time / base.duration, w.a);
    const g = gait(moves.gaits, s.speed);
    if (g.walk > 0) {
      sampleClip(moves.gaits[g.i]!, s.stride, w.b);
      if (g.k > 0) mixSample(w.b, sampleClip(moves.gaits[g.i + 1]!, s.stride, w.c), g.k, w.b);
      mixSample(w.a, w.b, g.walk, w.a);
    }
    // 受擊：踉蹌的程度隨 flinch 淡出，動作也往後播
    if (moves.hurt && s.flinch > 0) mixSample(w.a, sampleClip(moves.hurt, HURT_FROM + HURT_SPAN * (1 - s.flinch), w.b), s.flinch, w.a);
    applyBody(w.a, bones);
    if (procedural) follow(carried(s.kind, s.ready), w.carry, bones);
    // 人類兵種的架式把武器舉起來；怪物的架式只是彎腰，照樣垂手拿著
    else gearFromHands(s.kind, bones, s.ready && moves.ready !== C.mIdle);
  }
  if (!moves.hurt || act || s.dead) tiltUpper(bones, s.flinch * 0.25);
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
