/** 方塊人的動作資料（Mixamo 轉換）和套用方式：只影響畫面 */
import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three';
import { BODY, GEAR, STATURE } from '../src/view/figures/figureSpec';
import { KITS } from '../src/view/figures/kits';
import { JOG_SPEED, MOTION, NOCK, SAMPLE_SIZE, WALK_SPEED, animateFigure, cycleLength, makeScratch, motionMode } from '../src/view/figures/motion';
import type { FigureKind, FigureState } from '../src/view/figures/pose';
import { BONE, BONE_ARROW, BONE_STRING_TOP, makeBones } from '../src/view/figures/pose';

const HUMANS: readonly FigureKind[] = ['guard', 'polearm', 'archer', 'skirmisher', 'sapper', 'grenadier', 'giant'];
const MONSTERS: readonly FigureKind[] = ['grunt', 'hulk', 'runner', 'pouncer'];
const KINDS: readonly FigureKind[] = [...HUMANS, ...MONSTERS, 'greatsword'];
const base = (kind: FigureKind, extra: Partial<FigureState> = {}): FigureState => ({
  kind, stride: 0, speed: 0, ready: false, action: null, aimPitch: 0, flinch: 0, block: 0, fallen: 0, dead: false, time: 0, diedFor: 0, ...extra,
});
const scratch = makeScratch();
const posed = (s: FigureState): Matrix4[] => {
  const bones = makeBones();
  animateFigure(s, bones, scratch);
  return bones;
};
const at = (m: Matrix4, x = 0, y = 0, z = 0): Vector3 => new Vector3(x, y, z).applyMatrix4(m);
/** 身體方塊（骨盆到腳）在人物座標裡的上下範圍 */
function bodySpan(bones: Matrix4[], kind: FigureKind): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of KITS[kind]) {
    if (p.bone > BONE.footR) continue;
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
      const y = at(bones[p.bone]!, p.at[0] + sx * p.size[0], p.at[1] + sy * p.size[1], p.at[2] + sz * p.size[2]).y;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  return [lo, hi];
}

describe('動作資料', () => {
  it('每一格的數字個數正確、都是有限值；走路和小跑有步長，出手有打中的時間點', () => {
    for (const clip of Object.values(MOTION.clips)) {
      expect(clip.frames.length).toBeGreaterThan(1);
      for (const f of clip.frames) {
        expect(f.length).toBe(SAMPLE_SIZE);
        expect(f.every(Number.isFinite)).toBe(true);
      }
    }
    expect(WALK_SPEED).toBeGreaterThan(1.2);
    expect(WALK_SPEED).toBeLessThan(1.8);
    expect(JOG_SPEED).toBeGreaterThan(WALK_SPEED);
    for (const id of ['slash', 'thrust', 'draw'] as const) {
      expect(MOTION.clips[id].hit).toBeGreaterThan(0);
      expect(MOTION.clips[id].hit).toBeLessThanOrEqual(1);
    }
  });

  it('步長隨速度變長，不會是 0', () => {
    let last = 0;
    for (const kind of KINDS) {
      last = 0;
      for (const speed of [0, 0.5, 1.5, 2, 3, 4, 6]) {
        const c = cycleLength(kind, speed);
        expect(c).toBeGreaterThan(0.3);
        expect(c).toBeGreaterThanOrEqual(last);
        last = c;
      }
    }
  });
});

describe('套用動作', () => {
  it('各種狀態都算得出有效的矩陣，同樣的狀態每次結果相同', () => {
    const states: Partial<FigureState>[] = [
      {}, { time: 3.3 }, { speed: 1.4, stride: 0.3 }, { speed: 3.8, stride: 0.7 }, { ready: true, time: 1 },
      { ready: true, action: { kind: 'melee', phase: 'windup', progress: 0.5 } },
      { ready: true, action: { kind: 'melee', phase: 'recovery', progress: 0.2 } },
      { ready: true, action: { kind: 'shoot', phase: 'windup', progress: 0.7 }, aimPitch: 0.7 },
      { flinch: 1, block: 1 }, { dead: true, diedFor: 0.4 }, { dead: true, diedFor: 99 }, { fallen: 0.5 },
      { speed: 6, stride: 0.4 },
      { ready: true, action: { kind: 'plant', phase: 'windup', progress: 0.6 } },
      { ready: true, action: { kind: 'shoot', phase: 'recovery', progress: 0.3 } },
      { pounce: { phase: 'windup', progress: 0.5 } }, { pounce: { phase: 'leap', progress: 0.5 } }, { pounce: { phase: 'pin', progress: 1 } },
    ];
    for (const kind of KINDS) {
      for (const s of states) {
        const a = posed(base(kind, s));
        const b = posed(base(kind, s));
        a.forEach((m, i) => {
          expect(m.elements.every(Number.isFinite)).toBe(true);
          expect(m.elements).toEqual(b[i]!.elements);
        });
      }
    }
  });

  it('骨頭長度仍是身高比例，不會被動作資料改掉', () => {
    for (const s of [{ speed: 2.5, stride: 0.4 }, { ready: true, action: { kind: 'melee' as const, phase: 'windup' as const, progress: 0.8 } }]) {
      const b = posed(base('polearm', s));
      expect(at(b[BONE.armR]!).distanceTo(at(b[BONE.foreR]!))).toBeCloseTo(BODY.upperArm, 3);
      expect(at(b[BONE.thighL]!).distanceTo(at(b[BONE.shinL]!))).toBeCloseTo(BODY.thigh, 3);
      expect(at(b[BONE.shinL]!).distanceTo(at(b[BONE.footL]!))).toBeCloseTo(BODY.shin, 3);
    }
  });

  it('原地站著：腳在地面附近；人的頭頂接近身高，怪物彎著腰比較矮', () => {
    for (const kind of KINDS) {
      const b = posed(base(kind, { time: 2 }));
      const [lo] = bodySpan(b, kind);
      expect(Math.abs(lo)).toBeLessThan(0.06);
      const head = at(b[BONE.head]!).y;
      if (HUMANS.includes(kind)) expect(head).toBeGreaterThan(STATURE * 0.82 - 0.05);
      else expect(head).toBeLessThan(STATURE * 0.82);
    }
  });

  it('走路和小跑時，腳不會陷進地面太深，也不會整個人浮起來', () => {
    for (const speed of [1.5, 3]) {
      let lowest = Infinity;
      let highest = -Infinity;
      for (let i = 0; i < 20; i++) {
        const [lo] = bodySpan(posed(base('guard', { speed, stride: i / 20 })), 'guard');
        lowest = Math.min(lowest, lo);
        highest = Math.max(highest, lo);
      }
      expect(lowest).toBeGreaterThan(-0.08);
      // 小跑時雙腳都離地的瞬間，最低點也不會高過 15 cm
      expect(highest).toBeLessThan(0.15);
    }
  });

  it('陣亡的動作播完後，整個人躺在地上', () => {
    for (const kind of KINDS) {
      const [lo, hi] = bodySpan(posed(base(kind, { dead: true, diedFor: 10 })), kind);
      expect(lo, kind).toBeGreaterThan(-0.15);
      expect(hi).toBeLessThan(0.75);
    }
  });

  it('弓手準備到最後時拉滿弓，弓弦拉到下顎附近', () => {
    const b = posed(base('archer', { ready: true, action: { kind: 'shoot', phase: 'windup', progress: 1 } }));
    const grip = at(b[BONE.bow]!);
    const nock = at(b[BONE_STRING_TOP]!, 0, -0.5, 0);
    expect(nock.distanceTo(grip)).toBeGreaterThan(GEAR.longbow.draw * 0.7);
    expect(Math.abs(nock.y - BODY.chinY)).toBeLessThan(0.2);
  });

  it('弓手右手碰到弦才搭箭、拉弦；放箭後箭不在弓上，弦彈回原位', () => {
    const shoot = (phase: 'windup' | 'recovery', progress: number): Matrix4[] =>
      posed(base('archer', { ready: true, action: { kind: 'shoot', phase, progress } }));
    const pull = (b: Matrix4[]): number => at(b[BONE_STRING_TOP]!, 0, -0.5, 0).distanceTo(at(b[BONE.bow]!));
    const arrow = (b: Matrix4[]): number => new Vector3().setFromMatrixScale(b[BONE_ARROW]!).y;
    const braced = GEAR.longbow.brace + 0.01;
    // 還沒搭箭：弦在上弦的位置，沒有箭
    expect(pull(shoot('windup', 0.2))).toBeLessThan(braced);
    expect(arrow(shoot('windup', 0.2))).toBe(0);
    // 搭箭後越拉越滿
    expect(arrow(shoot('windup', NOCK.at + 0.02))).toBeGreaterThan(0);
    expect(pull(shoot('windup', 0.8))).toBeLessThan(pull(shoot('windup', 1)));
    // 放箭：箭已經射出去，弦回到原位
    for (const p of [0, 0.3, 0.7]) {
      expect(arrow(shoot('recovery', p))).toBe(0);
      expect(pull(shoot('recovery', p))).toBeLessThan(braced);
    }
    // 平常沒在射：也沒有箭
    expect(arrow(posed(base('archer')))).toBe(0);
  });

  it('拉弓動作資料裡，右手在 NOCK.at 附近離弓最近', () => {
    const gap = (progress: number): number => {
      const b = posed(base('archer', { ready: true, action: { kind: 'shoot', phase: 'windup', progress } }));
      return at(b[BONE.handL]!).distanceTo(at(b[BONE.handR]!));
    };
    let best = 0;
    for (let p = 0; p <= 1.0001; p += 0.02) if (gap(p) < gap(best)) best = p;
    expect(Math.abs(best - NOCK.at)).toBeLessThan(0.05);
    expect(gap(NOCK.at)).toBeCloseTo(NOCK.near, 1);
    expect(gap(1)).toBeCloseTo(NOCK.full, 1);
  });

  it('長柄手出手時，兩手都握在柄上', () => {
    const b = posed(base('polearm', { ready: true, action: { kind: 'melee', phase: 'windup', progress: 1 } }));
    const shaft = b[BONE.weapon]!;
    const start = at(shaft);
    const dir = at(shaft, 0, 1, 0).sub(start).normalize();
    for (const hand of [BONE.handL, BONE.handR]) {
      const g = at(b[hand]!, 0, -BODY.hand * 0.45, 0).sub(start);
      expect(g.clone().addScaledVector(dir, -g.dot(dir)).length()).toBeLessThan(0.02);
    }
  });

  it('新兵種的武器握在右手：站著、架式、出手、倒地都一樣', () => {
    const states: Partial<FigureState>[] = [
      { time: 1 }, { speed: 3, stride: 0.3 }, { ready: true, time: 2 },
      { ready: true, action: { kind: 'melee', phase: 'windup', progress: 1 } }, { dead: true, diedFor: 99 },
    ];
    for (const kind of ['skirmisher', 'sapper', 'grenadier', 'giant', 'grunt'] as const) {
      for (const s of states) {
        const b = posed(base(kind, s));
        const hand = at(b[BONE.handR]!, 0, -BODY.hand * 0.45, 0);
        // 柄尾在手下方最多 12 cm（鎬），手握在柄上
        expect(at(b[BONE.weapon]!).distanceTo(hand)).toBeLessThan(0.13);
      }
    }
  });

  it('大劍士雙手握劍：站著、走路、架式、出手時兩手都在劍柄附近；劍尖在劈下前朝後、打中時朝前', () => {
    const states: Partial<FigureState>[] = [
      { time: 1 }, { speed: 1, stride: 0.3 }, { speed: 3, stride: 0.6 }, { ready: true, time: 0.5 },
      { ready: true, action: { kind: 'melee', phase: 'windup', progress: 1 } },
    ];
    const hilt = GEAR.greatsword.length - GEAR.greatsword.blade;
    for (const s of states) {
      const b = posed(base('greatsword', s));
      const sword = b[BONE.weapon]!;
      const start = at(sword);
      const dir = at(sword, 0, 1, 0).sub(start).normalize();
      for (const hand of [BONE.handL, BONE.handR]) {
        const g = at(b[hand]!, 0, -BODY.hand * 0.45, 0).sub(start);
        const along = g.dot(dir);
        // 握在柄的範圍內（含護手上方一點），離柄的中心線不超過一個拳頭
        expect(along).toBeGreaterThan(-0.05);
        expect(along).toBeLessThan(hilt + 0.1);
        expect(g.addScaledVector(dir, -along).length()).toBeLessThan(0.13);
      }
    }
    const blade = (progress: number): Vector3 => {
      const sword = posed(base('greatsword', { ready: true, action: { kind: 'melee', phase: 'windup', progress } }))[BONE.weapon]!;
      return at(sword, 0, 1, 0).sub(at(sword));
    };
    expect(blade(0.6).x).toBeLessThan(0);
    expect(blade(1).x).toBeGreaterThan(0.5);
  });

  it('大劍士被打中時踉蹌（混入受擊動作），沒被打時不受影響', () => {
    const chest = (flinch: number): Vector3 => at(posed(base('greatsword', { ready: true, flinch }))[BONE.chest]!);
    expect(chest(1).distanceTo(chest(0))).toBeGreaterThan(0.03);
  });

  it('擲彈兵丟出榴彈後手上是空的，過一陣子才拿出下一顆', () => {
    const shown = (progress: number): boolean => {
      const b = posed(base('grenadier', { ready: true, action: { kind: 'shoot', phase: 'recovery', progress } }));
      return b[BONE.weapon]!.determinant() !== 0;
    };
    expect(shown(0.2)).toBe(false);
    expect(shown(0.9)).toBe(true);
  });

  it('爆破兵放炸藥時跪下，放完站起來', () => {
    const hip = (s: Partial<FigureState>): number => at(posed(base('sapper', s))[BONE.pelvis]!).y;
    const kneel = hip({ ready: true, action: { kind: 'plant', phase: 'windup', progress: 1 } });
    expect(kneel).toBeLessThan(BODY.hipY * 0.6);
    expect(hip({ ready: true, action: { kind: 'plant', phase: 'recovery', progress: 1 } })).toBeGreaterThan(BODY.hipY * 0.85);
  });

  it('怪物死了馬上開始倒：0.3 秒內身體已經在動，1.4 秒時已經倒在地上（設計師回報壯漢倒地遲鈍）', () => {
    const hip = (t: number): number => at(posed(base('hulk', { dead: true, diedFor: t }))[BONE.pelvis]!).y;
    expect(Math.abs(hip(0.3) - hip(0))).toBeGreaterThan(0.01);
    expect(hip(1.4)).toBeLessThan(BODY.hipY * 0.6);
  });

  it('撲倒者蓄力時蹲低，飛撲時身體離地', () => {
    const hip = (phase: 'windup' | 'leap', progress: number): number => at(posed(base('pouncer', { pounce: { phase, progress } }))[BONE.pelvis]!).y;
    const crouch = hip('windup', 1);
    const flying = hip('leap', 0.5);
    expect(flying).toBeGreaterThan(crouch + 0.3);
  });

  it('動作種類改變時，畫面才知道要淡入', () => {
    expect(motionMode(base('guard'))).toBe('free');
    expect(motionMode(base('guard', { ready: true }))).toBe('ready');
    expect(motionMode(base('guard', { action: { kind: 'melee', phase: 'windup', progress: 0 } }))).toBe('act:melee');
    expect(motionMode(base('guard', { dead: true }))).toBe('dead');
    expect(motionMode(base('pouncer', { pounce: { phase: 'leap', progress: 0 } }))).toBe('pounce:leap');
  });
});
