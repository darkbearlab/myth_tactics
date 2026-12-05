/** 方塊人的比例、裝備尺寸和動作（只影響畫面）：數字要對得上 figureSpec 裡的實物和人體比例來源 */
import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three';
import { UNIT_DEFS } from '../src/sim/data/units';
import { BODY, GEAR, RATIO, STATURE } from '../src/view/figures/figureSpec';
import { KITS } from '../src/view/figures/kits';
import type { FigureKind, FigureState } from '../src/view/figures/pose';
import { BONE, BONE_STRING_TOP, makeBones, poseFigure, reach } from '../src/view/figures/pose';

const stand = (kind: FigureKind, extra: Partial<FigureState> = {}): FigureState => ({
  kind, stride: 0, speed: 0, ready: false, action: null, aimPitch: 0, flinch: 0, block: 0, fallen: 0, dead: false, time: 0, diedFor: 0, ...extra,
});
const posed = (s: FigureState): Matrix4[] => {
  const bones = makeBones();
  poseFigure(s, bones);
  return bones;
};
const at = (m: Matrix4, x = 0, y = 0, z = 0): Vector3 => new Vector3(x, y, z).applyMatrix4(m);
/** 一塊方塊在人物座標裡的上下範圍 */
function spanY(bones: Matrix4[], kind: FigureKind, filter: (i: number) => boolean): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  KITS[kind].forEach((p, i) => {
    if (!filter(i)) return;
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
      const y = at(bones[p.bone]!, p.at[0] + sx * p.size[0], p.at[1] + sy * p.size[1], p.at[2] + sz * p.size[2]).y;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  });
  return [lo, hi];
}

describe('方塊人的比例（Drillis & Contini）', () => {
  const bones = posed(stand('archer'));

  it('站立時各關節高度等於身高比例', () => {
    expect(at(bones[BONE.thighL]!).y).toBeCloseTo(RATIO.hip * STATURE, 2);
    expect(at(bones[BONE.shinL]!).y).toBeCloseTo(RATIO.knee * STATURE, 2);
    expect(at(bones[BONE.footL]!).y).toBeCloseTo(RATIO.ankle * STATURE, 2);
    expect(at(bones[BONE.armL]!).y).toBeCloseTo(RATIO.shoulder * STATURE, 2);
  });

  it('上臂、前臂、大腿、小腿的長度等於比例', () => {
    expect(at(bones[BONE.armR]!).distanceTo(at(bones[BONE.foreR]!))).toBeCloseTo(RATIO.upperArm * STATURE, 3);
    expect(at(bones[BONE.foreR]!).distanceTo(at(bones[BONE.handR]!))).toBeCloseTo(RATIO.forearm * STATURE, 3);
    expect(at(bones[BONE.thighR]!).distanceTo(at(bones[BONE.shinR]!))).toBeCloseTo(BODY.thigh, 3);
    expect(at(bones[BONE.shinR]!).distanceTo(at(bones[BONE.footR]!))).toBeCloseTo(BODY.shin, 3);
  });

  it('頭頂在身高的位置，頭盔不超過戰鬥用的身高', () => {
    for (const kind of ['guard', 'polearm', 'archer'] as const) {
      const b = posed(stand(kind));
      const head = KITS[kind].map((p, i) => (p.bone === BONE.head && p.paint === 'skin' && p.size[1] > 0.15 ? i : -1)).filter((i) => i >= 0);
      expect(spanY(b, kind, (i) => head.includes(i))[1]).toBeCloseTo(STATURE, 2);
      const helmet = spanY(b, kind, (i) => KITS[kind][i]!.bone === BONE.head)[1];
      // 貼頭的無簷盔只高出頭頂 2～3 cm，有圓頂的鐵盔約 8 cm；都不超過戰鬥用的身高太多
      expect(helmet).toBeGreaterThan(STATURE + 0.015);
      expect(helmet).toBeLessThan(UNIT_DEFS[kind].bodyHeight + 0.03);
    }
  });

  it('自然垂手時，手腕約在 0.485 H（誤差 4 cm 內）', () => {
    expect(Math.abs(at(bones[BONE.handR]!).y - 0.485 * STATURE)).toBeLessThan(0.04);
  });
});

describe('裝備尺寸等於博物館實物', () => {
  it('長戟全長 196.5 cm、大盾高 107.95 cm、劍全長 94.3 cm', () => {
    const top = (kind: FigureKind, bone: number): number =>
      Math.max(...KITS[kind].filter((p) => p.bone === bone).map((p) => p.at[1] + p.size[1] / 2));
    expect(top('polearm', BONE.weapon)).toBeCloseTo(GEAR.halberd.length, 3);
    expect(GEAR.halberd.length).toBeCloseTo(1.965, 3);
    expect(Math.max(...KITS.guard.filter((p) => p.bone === BONE.shield).map((p) => p.size[1]))).toBeCloseTo(1.08, 2);
    expect(top('guard', BONE.weapon)).toBeCloseTo(GEAR.sword.length, 3);
  });

  it('大盾立在身前：下緣約在膝蓋上下，上緣在下巴附近（對照立盾的重演照片）', () => {
    const b = posed(stand('guard'));
    const [lo, hi] = spanY(b, 'guard', (i) => KITS.guard[i]!.bone === BONE.shield);
    expect(lo).toBeGreaterThan(0.35);
    expect(lo).toBeLessThan(0.6);
    expect(Math.abs(hi - BODY.chinY)).toBeLessThan(0.1);
    expect(at(b[BONE.shield]!).x).toBeGreaterThan(0.3);
  });

  it('長弓拉滿時，弓弦拉到下顎附近，拉距 0.76 m', () => {
    const b = posed(stand('archer', { ready: true, action: { kind: 'shoot', phase: 'windup', progress: 1 } }));
    const grip = at(b[BONE.bow]!);
    // 弦的中點（搭箭點）是上半段弓弦的一端
    const nock = at(b[BONE_STRING_TOP]!, 0, -0.5, 0);
    expect(nock.distanceTo(grip)).toBeCloseTo(GEAR.longbow.draw, 2);
    expect(Math.abs(nock.y - BODY.chinY)).toBeLessThan(0.12);
    // 右手真的握在弦上
    expect(at(b[BONE.handR]!, 0, -0.05, 0).distanceTo(nock)).toBeLessThan(0.06);
    // 弓梢之間的距離接近弓長（拉滿時會短一些）
    const tipA = at(b[BONE.bowSeg]!, 0, -0.5, 0);
    const tipB = at(b[BONE.bowSeg + 7]!, 0, 0.5, 0);
    expect(tipA.distanceTo(tipB)).toBeGreaterThan(GEAR.longbow.length * 0.85);
    expect(tipA.distanceTo(tipB)).toBeLessThanOrEqual(GEAR.longbow.length + 1e-6);
  });

  it('長柄手擺架式時，兩手都握在柄上', () => {
    const b = posed(stand('polearm', { ready: true }));
    const shaft = b[BONE.weapon]!;
    const base = at(shaft);
    const dir = at(shaft, 0, 1, 0).sub(base).normalize();
    for (const hand of [BONE.handL, BONE.handR]) {
      const grip = at(b[hand]!, 0, -0.05, 0);
      const t = grip.clone().sub(base).dot(dir);
      const off = grip.clone().sub(base).addScaledVector(dir, -t).length();
      expect(off).toBeLessThan(0.05);
    }
  });
});

describe('動作', () => {
  it('手伸得到的位置，IK 會讓手剛好握在那裡', () => {
    const bones = makeBones();
    const shoulder = new Vector3(0, 1.4, 0.19);
    const target = new Vector3(0.35, 1.0, 0.3);
    reach(bones, BONE.armR, shoulder, target, new Vector3(-1, 0, 0), new Vector3(1, 0, 0));
    expect(at(bones[BONE.handR]!, 0, -BODY.hand * 0.45, 0).distanceTo(target)).toBeLessThan(0.01);
    expect(at(bones[BONE.armR]!).distanceTo(shoulder)).toBeLessThan(1e-6);
  });

  it('各種狀態都算得出有效的矩陣，同樣的狀態每次結果相同', () => {
    const states: Partial<FigureState>[] = [
      {}, { speed: 1.4, stride: 0.3 }, { speed: 3.8, stride: 0.7 }, { ready: true },
      { ready: true, action: { kind: 'melee', phase: 'windup', progress: 0.5 } },
      { ready: true, action: { kind: 'melee', phase: 'recovery', progress: 0.2 } },
      { ready: true, action: { kind: 'shoot', phase: 'windup', progress: 0.7 }, aimPitch: 0.7 },
      { flinch: 1, block: 1 }, { fallen: 1, dead: true }, { fallen: 0.5 },
    ];
    for (const kind of ['guard', 'polearm', 'archer'] as const) {
      for (const s of states) {
        const a = posed(stand(kind, s));
        const b = posed(stand(kind, s));
        a.forEach((m, i) => {
          expect(m.elements.every(Number.isFinite)).toBe(true);
          expect(m.elements).toEqual(b[i]!.elements);
        });
      }
    }
  });

  it('倒地時整個人躺在地上', () => {
    for (const kind of ['guard', 'polearm', 'archer'] as const) {
      const b = posed(stand(kind, { fallen: 1, dead: true }));
      const [lo, hi] = spanY(b, kind, (i) => {
        const bone = KITS[kind][i]!.bone;
        return bone <= BONE.footR;
      });
      expect(lo).toBeGreaterThan(-0.15);
      expect(hi).toBeLessThan(0.75);
    }
  });
});
