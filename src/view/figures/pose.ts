import type { DeathFall } from './deathFall';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { UnitKind } from '../../sim/data/units';
import { BODY, GEAR } from './figureSpec';

/**
 * 人形單位的骨架和動作（只影響畫面，不改任何戰鬥狀態）。
 * 每一幀依 FigureState 算出每根骨頭在「人物座標」裡的矩陣：
 * 原點在兩腳中間的地面，+x 是面向、+y 往上、+z 是右側。
 * 手臂用兩節 IK 追手的位置，所以拿武器、拉弓時手會真的握在武器上。
 */

/** 所有兵種都畫成方塊人；盾衛、長柄手、弓手拿武器的手臂另外用程式算（PROCEDURAL_KINDS） */
export type FigureKind = UnitKind;
export const PROCEDURAL_KINDS: readonly FigureKind[] = ['guard', 'polearm', 'militia', 'archer'];
/** 拿長柄武器的兵種：民兵的動作和長柄手相同（設計師在 2026-12-06 要求） */
export const isSpear = (kind: FigureKind): boolean => kind === 'polearm' || kind === 'militia';

/** 動作需要的狀態；由 unitsLayer 從單位的公開狀態換算，也能在外觀檢視裡直接指定 */
export interface FigureState {
  readonly kind: FigureKind;
  /** 步伐相位：走一個完整的步伐（左右各一步）是 0 → 1 */
  readonly stride: number;
  /** 移動速度（公尺／秒） */
  readonly speed: number;
  /** 有交戰的敵人：擺出戰鬥架式 */
  readonly ready: boolean;
  /** 正在出手：progress 是這一段（準備或恢復）的進度 0～1 */
  readonly action: { readonly kind: 'melee' | 'shoot' | 'plant'; readonly phase: 'windup' | 'recovery'; readonly progress: number } | null;
  /** 撲倒者的撲擊：蓄力、飛撲、壓住；progress 是這一段的進度 0～1 */
  readonly pounce?: { readonly phase: 'windup' | 'leap' | 'pin'; readonly progress: number } | null;
  /** 弓手瞄準的仰角（弧度） */
  readonly aimPitch: number;
  /** 剛被打中（1 → 0） */
  readonly flinch: number;
  /** 盾剛擋下攻擊（1 → 0） */
  readonly block: number;
  /** 倒在地上的程度：0 站著，1 平躺（陣亡或被撲倒） */
  readonly fallen: number;
  readonly dead: boolean;
  /** 這個人的動作時鐘（秒）：原地待命的呼吸、架式的晃動照這個播 */
  readonly time: number;
  /** 陣亡後過了幾秒（還活著是 0） */
  readonly diedFor: number;
  /** 陣亡時往哪裡倒（沒有就是原本的往後倒） */
  readonly fall?: DeathFall;
}

/** 骨頭編號；弓身、弓弦和箭也當成骨頭，矩陣裡含有長度的縮放 */
export const BONE = {
  pelvis: 0,
  chest: 1,
  head: 2,
  armL: 3,
  foreL: 4,
  handL: 5,
  armR: 6,
  foreR: 7,
  handR: 8,
  thighL: 9,
  shinL: 10,
  footL: 11,
  thighR: 12,
  shinR: 13,
  footR: 14,
  /** 主要武器：盾衛的劍、長柄手的長戟等（原點在柄尾、+y 沿著柄）；擲彈兵手上的榴彈 */
  weapon: 15,
  /** 盾衛的大盾、輕裝手的小圓盾（原點在盾的中心、+x 朝外） */
  shield: 16,
  /** 弓（原點在握把、+x 朝目標、+y 沿著弓身往上） */
  bow: 17,
  /** 弓身分成 BOW_SEGMENTS 段，每段是單位長度的方塊沿 +y 縮放 */
  bowSeg: 18,
} as const;
export const BOW_SEGMENTS = 8;
export const BONE_STRING_TOP = BONE.bowSeg + BOW_SEGMENTS;
export const BONE_STRING_BOTTOM = BONE_STRING_TOP + 1;
export const BONE_ARROW = BONE_STRING_TOP + 2;
export const BONE_COUNT = BONE_ARROW + 1;

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (k: number): number => {
  const t = clamp(k, 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

// 暫存，避免每幀配置
const _q = new Quaternion();
const _q2 = new Quaternion();
const _v = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _m = new Matrix4();
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** 依序繞 y（轉身）、z（前後彎）、x（左右傾）旋轉 */
function rot(out: Quaternion, yaw: number, pitch: number, roll: number): Quaternion {
  out.setFromAxisAngle(Y, yaw);
  out.multiply(_q2.setFromAxisAngle(Z, pitch));
  return out.multiply(_q2.setFromAxisAngle(X, roll));
}

/** 原點在 origin、局部 +y 指向 yDir、局部 +x 盡量貼近 xHint 的座標框 */
export function frame(out: Matrix4, origin: Vector3, yDir: Vector3, xHint: Vector3, yScale = 1): Matrix4 {
  _y.copy(yDir).normalize();
  _x.copy(xHint).addScaledVector(_y, -xHint.dot(_y));
  if (_x.lengthSq() < 1e-6) {
    const axis = Math.abs(_y.x) < 0.9 ? X : Z;
    _x.copy(axis).addScaledVector(_y, -axis.dot(_y));
  }
  _x.normalize();
  _z.crossVectors(_x, _y);
  out.makeBasis(_x, _y.multiplyScalar(yScale), _z);
  return out.setPosition(origin);
}

/** 骨頭往下垂（局部 -y）的長度 */
const LEN = { upperArm: BODY.upperArm, forearm: BODY.forearm, thigh: BODY.thigh, shin: BODY.shin } as const;
/** 手握東西的位置：從手腕往下約手長的 0.45 */
const GRIP = BODY.hand * 0.45;
/** 肩關節在胸部座標中的高度 */
const SHOULDER_UP = BODY.shoulderY - BODY.hipY - BODY.waist;

/**
 * 兩節 IK：肩膀在 shoulder，手要握在 target，手肘往 pole 的方向彎。
 * 寫入上臂、前臂、手三根骨頭的矩陣。手伸不到時，沿著方向伸到最長。
 */
export function reach(bones: Matrix4[], arm: number, shoulder: Vector3, target: Vector3, pole: Vector3, palm: Vector3): void {
  const a = LEN.upperArm;
  const b = LEN.forearm + GRIP;
  _a.subVectors(target, shoulder);
  const d = clamp(_a.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  _a.normalize();
  // 手肘在 a、b 兩段的交點，往 pole 那一側
  const along = (a * a + d * d - b * b) / (2 * d);
  const side = Math.sqrt(Math.max(0, a * a - along * along));
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a));
  if (_b.lengthSq() < 1e-6) _b.set(0, -1, 0).addScaledVector(_a, _a.y);
  _b.normalize();
  const elbow = _c.copy(shoulder).addScaledVector(_a, along).addScaledVector(_b, side);
  frame(bones[arm]!, shoulder, _v.subVectors(shoulder, elbow), palm);
  const wrist = _v.copy(shoulder).addScaledVector(_a, d);
  frame(bones[arm + 1]!, elbow, _x.subVectors(elbow, wrist).clone(), palm);
  bones[arm + 2]!.copy(bones[arm + 1]!).multiply(_m.makeTranslation(0, -LEN.forearm, 0));
}

/** 胸部座標裡的一點換到人物座標 */
function fromChest(bones: Matrix4[], x: number, y: number, z: number, out: Vector3): Vector3 {
  return out.set(x, y, z).applyMatrix4(bones[BONE.chest]!);
}

/** 長弓的形狀：握把在原點，弓身是拋物線，draw 是 0（上弦）到 1（拉滿） */
export function bendBow(bones: Matrix4[], draw: number, arrow = draw >= 0.02): void {
  const L = GEAR.longbow;
  const half = L.length / 2;
  // 弓梢往弓弦那一側彎的距離：上弦時約等於弦高，拉滿時更深【依實物外形估計】
  const tip = lerp(L.brace, 0.32, draw);
  const k = tip / (half * half);
  const at = (s: number, out: Vector3): Vector3 => out.set(-k * s * s, s, 0);
  const bow = bones[BONE.bow]!;
  for (let i = 0; i < BOW_SEGMENTS; i++) {
    const s0 = -half + (L.length * i) / BOW_SEGMENTS;
    const s1 = s0 + L.length / BOW_SEGMENTS;
    at(s0, _a);
    at(s1, _b);
    const len = _a.distanceTo(_b);
    frame(bones[BONE.bowSeg + i]!, _c.addVectors(_a, _b).multiplyScalar(0.5), _v.subVectors(_b, _a), X, len);
    bones[BONE.bowSeg + i]!.premultiply(bow);
  }
  // 弓弦：從上下弓梢到搭箭點
  const nock = _c.set(-lerp(L.brace, L.draw, draw), 0, 0);
  for (const [bone, s] of [[BONE_STRING_TOP, half], [BONE_STRING_BOTTOM, -half]] as const) {
    at(s, _a);
    const len = _a.distanceTo(nock);
    frame(bones[bone]!, _b.addVectors(_a, nock).multiplyScalar(0.5), _v.subVectors(_a, nock), X, len);
    bones[bone]!.premultiply(bow);
  }
  // 箭：從搭箭點往前，長度等於拉距；沒搭箭時不畫
  if (!arrow) bones[BONE_ARROW]!.makeScale(0, 0, 0);
  else frame(bones[BONE_ARROW]!, _a.set(nock.x + L.draw / 2, 0, 0), X, Y, L.draw).premultiply(bow);
}

/** 依狀態算出所有骨頭的矩陣（人物座標）；bones 要有 BONE_COUNT 個 */
export function poseFigure(s: FigureState, bones: Matrix4[]): void {
  const B = BODY;
  // ── 步伐：速度越快步伐越大，超過約 2 m/s 變成小跑 ──
  const amp = clamp(s.speed / 3, 0, 1);
  const run = clamp((s.speed - 1.6) / 1.4, 0, 1);
  const phi = s.stride * TAU;
  const act = s.action;
  const windup = act?.phase === 'windup' ? act.progress : act ? 1 : 0;
  const recover = act?.phase === 'recovery' ? act.progress : 0;
  // 出手的力道曲線：準備時往後收，出手瞬間往前送，恢復時慢慢回來
  const strike = act ? (act.phase === 'windup' ? -smooth(windup) : (1 - recover) * (1 - recover)) : 0;

  // ── 骨盆和身體 ──
  const bob = -amp * lerp(0.015, 0.04, run) * (0.5 + 0.5 * Math.cos(2 * phi));
  let twist = 0;
  let lean = -amp * lerp(0.04, 0.14, run) + s.flinch * 0.25;
  let stanceL = 0;
  let stanceR = 0;
  let crouch = 0;
  if (isSpear(s.kind) && (s.ready || act)) {
    twist = -0.35;
    stanceL = 0.28;
    stanceR = -0.2;
    crouch = 0.12;
    lean -= 0.06 + 0.1 * Math.max(0, strike);
  } else if (s.kind === 'guard' && (s.ready || act)) {
    stanceL = 0.22;
    stanceR = -0.18;
    crouch = 0.14;
    lean -= 0.08 + 0.08 * Math.max(0, strike);
    twist = act?.kind === 'melee' ? 0.25 * strike : 0;
  } else if (s.kind === 'archer' && act?.kind === 'shoot') {
    // 側身拉弓：左肩朝目標
    const into = act.phase === 'windup' ? smooth(windup * 4) : 1 - smooth((recover - 0.4) / 0.6);
    twist = -1.05 * into;
    stanceL = 0.12 * into;
    stanceR = -0.12 * into;
  }
  const pelvisY = B.hipY + bob - crouch * 0.12;
  bones[BONE.pelvis]!.compose(_v.set(0, pelvisY, 0), rot(_q, twist * 0.4 - amp * 0.08 * Math.sin(phi), 0, 0), _a.set(1, 1, 1));
  bones[BONE.chest]!
    .copy(bones[BONE.pelvis]!)
    .multiply(_m.compose(_v.set(0, B.waist, 0), rot(_q, twist * 0.6 + amp * 0.12 * Math.sin(phi), lean, 0), _a.set(1, 1, 1)));
  bones[BONE.head]!
    .copy(bones[BONE.chest]!)
    .multiply(_m.compose(_v.set(0, SHOULDER_UP + 0.025, 0), rot(_q, -twist, -lean * 0.6 - s.flinch * 0.2, 0), _a.set(1, 1, 1)));

  // ── 腿：髖關節前後擺、膝蓋只往後彎、腳掌盡量保持水平 ──
  for (const [thigh, offset, side, stance] of [[BONE.thighL, 0, -1, stanceL], [BONE.thighR, Math.PI, 1, stanceR]] as const) {
    const p = phi + offset;
    const swing = amp * lerp(0.42, 0.5, run) * Math.sin(p) + stance;
    const knee = amp * (lerp(0.15, 0.25, run) + lerp(0.75, 1.1, run) * Math.max(0, Math.cos(p))) + crouch + (s.dead ? 0.3 : 0);
    const ankle = -(swing - knee) * 0.85;
    bones[thigh]!
      .copy(bones[BONE.pelvis]!)
      .multiply(_m.compose(_v.set(0, 0, side * B.hipHalf), rot(_q, 0, swing, side * -0.03), _a.set(1, 1, 1)));
    bones[thigh + 1]!.copy(bones[thigh]!).multiply(_m.compose(_v.set(0, -LEN.thigh, 0), rot(_q, 0, -knee, 0), _a.set(1, 1, 1)));
    bones[thigh + 2]!.copy(bones[thigh + 1]!).multiply(_m.compose(_v.set(0, -LEN.shin, 0), rot(_q, 0, ankle, 0), _a.set(1, 1, 1)));
  }

  // ── 手臂和武器 ──
  const shoulderL = fromChest(bones, 0, SHOULDER_UP, -B.shoulderHalf, new Vector3());
  const shoulderR = fromChest(bones, 0, SHOULDER_UP, B.shoulderHalf, new Vector3());
  const forward = _z.set(1, 0, 0).transformDirection(bones[BONE.chest]!).clone();
  const handSwing = (side: number): number => amp * lerp(0.1, 0.18, run) * Math.sin(phi + (side < 0 ? Math.PI : 0));
  /** 沒拿東西的手：垂在身側，走路時前後擺 */
  const freeHand = (side: number, out: Vector3): Vector3 =>
    fromChest(bones, 0.04 + handSwing(side) + run * 0.12, SHOULDER_UP - (LEN.upperArm + LEN.forearm + GRIP) * 0.96 + run * 0.2, side * (B.shoulderHalf + 0.03), out);
  // 手肘自然往後、稍微朝外彎
  const pole = (side: number): Vector3 => new Vector3(-1, -0.2, side * 0.35).transformDirection(bones[BONE.chest]!);

  if (s.kind === 'guard') {
    // 大盾掛在左臂、擋在正面；被擋下時往後震一下，推擠時往前送
    const push = Math.max(0, strike) * 0.12 - s.block * 0.06;
    bones[BONE.shield]!
      .copy(bones[BONE.chest]!)
      .multiply(_m.compose(_v.set(0.4 + push, 0.0 - crouch * 0.05, -0.05), rot(_q, 0.06, lean * -0.8 - 0.04, 0), _a.set(1, 1, 1)));
    const grip = _v.set(-0.08, 0.02, 0.04).applyMatrix4(bones[BONE.shield]!).clone();
    reach(bones, BONE.armL, shoulderL, grip, pole(-1), forward);
    // 劍：平時扛在右肩（行軍時常見的拿法），準備時舉到肩後，出手時從盾牌上方往前劈
    const rest = fromChest(bones, 0.14 + handSwing(1) * 0.3, SHOULDER_UP - 0.32, B.shoulderHalf + 0.02, new Vector3());
    const raised = fromChest(bones, -0.08, SHOULDER_UP + 0.22, B.shoulderHalf + 0.02, new Vector3());
    const struck = fromChest(bones, 0.5, SHOULDER_UP + 0.1, 0.08, new Vector3());
    const hand = act?.kind === 'melee' ? (act.phase === 'windup' ? rest.lerp(raised, smooth(windup)) : struck.lerp(rest, smooth(recover))) : rest;
    reach(bones, BONE.armR, shoulderR, hand, pole(1), forward);
    // 扛在肩上：劍身往後上方靠著肩膀
    const restDir = new Vector3(-0.45, 1, 0.05);
    const upDir = new Vector3(-0.35, 1, 0.1);
    const chopDir = new Vector3(1, -0.15, -0.1);
    const blade = act?.kind === 'melee' ? (act.phase === 'windup' ? restDir.lerp(upDir, smooth(windup)) : chopDir.lerp(restDir, smooth(recover))) : restDir;
    blade.transformDirection(bones[BONE.chest]!);
    const handPos = _a.setFromMatrixPosition(bones[BONE.handR]!).addScaledVector(_b.set(0, -GRIP, 0).transformDirection(bones[BONE.handR]!), GRIP);
    // 柄尾在手下方一點，讓手握在柄的中間
    frame(bones[BONE.weapon]!, handPos.addScaledVector(blade, -0.07), blade, forward);
  } else if (isSpear(s.kind)) {
    const ready = s.ready || act !== null;
    const dir = new Vector3();
    const butt = new Vector3();
    if (ready) {
      // 架式：柄放平到腰部，戟尖稍微朝上；右手握後段、左手握前段，出手時整支往前刺
      dir.set(Math.cos(0.2), Math.sin(0.2), -0.12).normalize();
      butt.set(-0.38 + strike * (strike > 0 ? 0.45 : 0.3), B.hipY - 0.02 - crouch * 0.1, 0.22);
    } else {
      // 平常：直立拿在右側，走路時往前傾，柄尾離地
      const tilt = 0.12 + amp * 0.25;
      dir.set(Math.sin(tilt), Math.cos(tilt), -0.03).normalize();
      butt.set(0.08 - amp * 0.1, 0.02 + amp * 0.16, B.shoulderHalf + 0.1);
    }
    frame(bones[BONE.weapon]!, butt, dir, ready ? Y : X);
    const at = (t: number): Vector3 => butt.clone().addScaledVector(dir, t);
    if (ready) {
      reach(bones, BONE.armR, shoulderR, at(0.32), pole(1), forward);
      reach(bones, BONE.armL, shoulderL, at(0.95), pole(-1), forward);
    } else {
      // 照片裡站著拿長柄時，手大約在胸口高度、手肘彎曲
      reach(bones, BONE.armR, shoulderR, at(1.2 - amp * 0.2), pole(1), forward);
      reach(bones, BONE.armL, shoulderL, freeHand(-1, new Vector3()), pole(-1), forward);
    }
  } else {
    // 弓手：左手持弓；拉弓時左臂伸直朝目標，右手把弦拉到下顎
    const shooting = act?.kind === 'shoot';
    let draw = 0;
    let raise = 0;
    if (shooting && act) {
      if (act.phase === 'windup') {
        raise = smooth(windup / 0.3);
        draw = smooth((windup - 0.25) / 0.6);
      } else {
        raise = 1 - smooth((recover - 0.35) / 0.65);
        draw = 0;
      }
    }
    const aim = new Vector3(Math.cos(s.aimPitch), Math.sin(s.aimPitch), 0);
    // 搭箭點高度在下顎（約 0.87 H），所以弓的握把也在這個高度
    const anchorY = B.chinY + 0.01;
    const restGrip = freeHand(-1, new Vector3());
    // 持弓的手臂幾乎伸直（約 0.6 m），握把略高於肩、靠近身體中線
    const aimGrip = new Vector3(shoulderL.x, anchorY - 0.06, shoulderL.z * 0.6).addScaledVector(aim, 0.6);
    const grip = restGrip.clone().lerp(aimGrip, raise);
    reach(bones, BONE.armL, shoulderL, grip, pole(-1), forward);
    // 弓的方向：拉弓時弓身直立、朝目標；平常斜拿在身側，下梢在後
    const upright = new Vector3(-Math.sin(s.aimPitch), Math.cos(s.aimPitch), 0);
    const carried = new Vector3(0.62, 0.78, 0);
    const along = carried.lerp(upright, raise).normalize();
    const face = new Vector3(1, 0, 0).lerp(aim, raise);
    frame(bones[BONE.bow]!, grip, along, face);
    bendBow(bones, draw);
    // 右手：拉弓時在弓弦上；平常自然下垂
    const nock = new Vector3(-lerp(GEAR.longbow.brace, GEAR.longbow.draw, draw), 0, 0.02).applyMatrix4(bones[BONE.bow]!);
    const restR = freeHand(1, new Vector3());
    // 拉弓的手肘往後、約在肩膀高度（對照重演照片）
    const drawPole = pole(1).lerp(new Vector3(-1, -0.1, 0.45), raise).normalize();
    reach(bones, BONE.armR, shoulderR, restR.lerp(nock, smooth(raise * 1.5 - 0.3)), drawPole, forward);
  }

  // ── 倒地：整個人以腳為軸往後倒 ──
  if (s.fallen > 0) {
    const k = s.fallen;
    _m.makeRotationZ((Math.PI / 2) * k).setPosition(0, 0.13 * k, 0);
    for (const m of bones) m.premultiply(_m);
  }
}

/** 建立一組骨頭矩陣 */
export function makeBones(): Matrix4[] {
  return Array.from({ length: BONE_COUNT }, () => new Matrix4());
}
