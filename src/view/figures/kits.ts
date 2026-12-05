import { BODY, GEAR } from './figureSpec';
import type { Paint } from './figureSpec';
import type { FigureKind } from './pose';
import { BONE, BONE_ARROW, BONE_STRING_BOTTOM, BONE_STRING_TOP, BOW_SEGMENTS } from './pose';

/** 一塊方塊：掛在哪根骨頭、在骨頭座標裡的中心、大小（x 前後、y 上下、z 左右）、旋轉和顏色 */
export interface Part {
  readonly bone: number;
  readonly at: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  /** 依序繞 x、y、z 旋轉（弧度） */
  readonly turn?: readonly [number, number, number];
  readonly paint: Paint;
}

const B = BODY;
/** 胸部方塊從腰到肩膀上緣的高度 */
const TORSO = B.shoulderY - B.hipY - B.waist + 0.04;
/** 頭部方塊：下巴到頭頂，頭骨的原點在脖子底部 */
const HEAD_BASE = B.shoulderY + 0.025;
const HEAD_MID = (B.chinY + 1.72) / 2 - HEAD_BASE;
const HEAD_TOP = 1.72 - HEAD_BASE;

interface Clothes {
  /** 上衣（含下擺）、袖子、褲襪的顏色 */
  readonly coat: Paint;
  readonly sleeve: Paint;
  /** 上衣下擺離髖關節往下多長 */
  readonly skirt: number;
  /** 襯墊衣讓身體看起來厚多少 */
  readonly pad: number;
  /** 手套（皮）或空手 */
  readonly hands: Paint;
}

function part(bone: number, at: Part['at'], size: Part['size'], paint: Paint, turn?: Part['turn']): Part {
  return turn ? { bone, at, size, paint, turn } : { bone, at, size, paint };
}

/** 人的身體：腳、腿、軀幹、手臂和頭；大小全部來自身高比例 */
function body(c: Clothes): Part[] {
  const out: Part[] = [];
  for (const [thigh, foot] of [[BONE.thighL, BONE.footL], [BONE.thighR, BONE.footR]] as const) {
    out.push(part(thigh, [0, -B.thigh / 2, 0], [0.17, B.thigh, 0.16], 'hose'));
    out.push(part(thigh + 1, [0, -B.shin / 2, 0], [0.125, B.shin, 0.12], 'hose'));
    // 鞋：腳長 0.152 H，腳跟在踝關節後方一點
    out.push(part(foot, [B.foot / 2 - 0.06, -B.ankleY / 2, 0], [B.foot, B.ankleY, 0.1], 'leather'));
  }
  out.push(part(BONE.pelvis, [0, 0.03, 0], [0.24, 0.18, B.hipWidth], c.coat));
  // 上衣下擺：從腰往下
  out.push(part(BONE.pelvis, [0, 0.1 - c.skirt / 2, 0], [0.26 + c.pad, c.skirt, B.hipWidth + 0.04 + c.pad], c.coat));
  // 腰帶在腰部（髖關節上方約 0.1 m），重演照片裡的士兵都繫在這裡
  out.push(part(BONE.pelvis, [0, 0.1, 0], [0.27 + c.pad, 0.045, B.hipWidth + 0.05 + c.pad], 'leather'));
  out.push(part(BONE.chest, [0, TORSO / 2, 0], [B.chestDepth + c.pad, TORSO, B.chestWidth + c.pad], c.coat));
  // 襯墊衣的高領蓋住脖子（重演照片裡的 jack 和 gambeson 都是這樣）
  if (c.pad > 0) out.push(part(BONE.chest, [0, TORSO + 0.03, 0], [0.17 + c.pad, 0.07, 0.17 + c.pad], c.coat));
  for (const arm of [BONE.armL, BONE.armR]) {
    out.push(part(arm, [0, -B.upperArm / 2, 0], [0.1 + c.pad / 2, B.upperArm + 0.04, 0.1 + c.pad / 2], c.sleeve));
    out.push(part(arm + 1, [0, -B.forearm / 2, 0], [0.085 + c.pad / 2, B.forearm, 0.085 + c.pad / 2], c.sleeve));
    // 握拳的手：約手長的一半
    out.push(part(arm + 2, [0, -0.05, 0], [0.08, 0.1, 0.07], c.hands));
  }
  out.push(part(BONE.head, [0, 0.04, 0], [0.11, 0.09, 0.11], 'skin'));
  out.push(part(BONE.head, [0.01, HEAD_MID, 0], [B.headLength, HEAD_TOP - (B.chinY - HEAD_BASE), B.headWidth], 'skin'));
  // 眼睛的位置（頭高約一半）
  out.push(part(BONE.head, [0.01 + B.headLength / 2, HEAD_MID + 0.01, 0], [0.012, 0.022, 0.1], 'dark'));
  return out;
}

/** 鐵盔（kettle hat）：寬簷在額頭的高度，上面是圓頂（用兩層方塊表現） */
function warHat(): Part[] {
  const H = GEAR.warHat;
  const brim = HEAD_TOP - 0.06;
  return [
    part(BONE.head, [0, brim, 0], [H.depth, 0.02, H.width], 'steel'),
    part(BONE.head, [0, brim + 0.05, 0], [0.22, 0.09, 0.19], 'steel'),
    part(BONE.head, [0, brim + 0.115, 0], [0.15, 0.04, 0.13], 'steel'),
  ];
}

/** 無簷盔（sallet）：包住頭頂，後面有往下斜的尾 */
function sallet(): Part[] {
  return [
    part(BONE.head, [-0.01, HEAD_TOP - 0.04, 0], [0.235, 0.13, 0.19], 'steel'),
    part(BONE.head, [-0.14, HEAD_TOP - 0.085, 0], [0.11, 0.025, 0.19], 'steel', [0, 0, 0.35]),
  ];
}

function guard(): Part[] {
  const P = GEAR.pavise;
  const S = GEAR.sword;
  // 大盾：中間一條隆起，兩側往後彎（實物中央的弧深約 12.7 cm）
  const ridge = 0.12;
  const wing = (P.width - ridge) / 2 / Math.cos(0.35);
  const wingAt = (side: number): Part =>
    part(BONE.shield, [-(wing / 2) * Math.sin(0.35), 0, side * (ridge / 2 + (wing / 2) * Math.cos(0.35))], [0.03, P.height, wing], 'team', [0, side * -0.35, 0]);
  const grip = 0.12;
  return [
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.34, pad: 0.08, hands: 'leather' }),
    ...warHat(),
    part(BONE.shield, [0.01, 0, 0], [0.04, P.height, ridge], 'pad'),
    wingAt(-1),
    wingAt(1),
    // 劍：柄頭、握柄、護手、劍身（全長和劍身長度取自實物）
    part(BONE.weapon, [0, 0, 0], [0.04, 0.035, 0.04], 'steel'),
    part(BONE.weapon, [0, grip / 2, 0], [0.03, grip, 0.03], 'leather'),
    part(BONE.weapon, [0, grip + 0.012, 0], [0.025, 0.025, S.guard], 'steel'),
    part(BONE.weapon, [0, S.length - S.blade / 2, 0], [0.014, S.blade, 0.045], 'steel'),
  ];
}

function polearm(): Part[] {
  const H = GEAR.halberd;
  const top = H.length;
  return [
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.3, pad: 0.07, hands: 'leather' }),
    ...warHat(),
    // 胸甲和腹甲
    part(BONE.chest, [0.01, TORSO / 2 - 0.02, 0], [B.chestDepth + 0.1, TORSO - 0.1, B.chestWidth + 0.1], 'steel'),
    part(BONE.pelvis, [0, 0.02, 0], [0.35, 0.1, B.hipWidth + 0.12], 'steel'),
    // 長戟：柄、套管、頂端的尖刺、斧刃和後面的鉤（全長、戟頭長和寬取自實物）
    part(BONE.weapon, [0, top / 2, 0], [0.035, top, 0.035], 'wood'),
    part(BONE.weapon, [0, top - H.head + 0.08, 0], [0.045, 0.16, 0.045], 'steel'),
    part(BONE.weapon, [0, top - 0.11, 0], [0.025, 0.22, 0.025], 'steel'),
    part(BONE.weapon, [0.0175 + 0.055, top - 0.3, 0], [0.11, 0.2, 0.012], 'steel'),
    part(BONE.weapon, [-0.0175 - 0.035, top - 0.29, 0], [0.07, 0.035, 0.012], 'steel'),
  ];
}

function archer(): Part[] {
  const bow: Part[] = [];
  for (let i = 0; i < BOW_SEGMENTS; i++) {
    // 弓身中段（握把附近）比弓梢粗
    const mid = 1 - Math.abs(i + 0.5 - BOW_SEGMENTS / 2) / (BOW_SEGMENTS / 2);
    bow.push(part(BONE.bowSeg + i, [0, 0, 0], [0.025 + 0.015 * mid, 1.02, 0.025], 'wood'));
  }
  return [
    ...body({ coat: 'team', sleeve: 'pad', skirt: 0.26, pad: 0.06, hands: 'skin' }),
    ...sallet(),
    ...bow,
    part(BONE_STRING_TOP, [0, 0, 0], [0.008, 1, 0.008], 'string'),
    part(BONE_STRING_BOTTOM, [0, 0, 0], [0.008, 1, 0.008], 'string'),
    part(BONE_ARROW, [0, 0, 0], [0.012, 1, 0.012], 'wood'),
    // 右後腰的箭袋，上面露出箭羽
    part(BONE.pelvis, [-0.12, -0.04, 0.2], [0.09, 0.32, 0.09], 'leather', [0, 0, 0.25]),
    part(BONE.pelvis, [-0.08, 0.14, 0.2], [0.07, 0.08, 0.07], 'pad', [0, 0, 0.25]),
  ];
}

export const KITS: Readonly<Record<FigureKind, readonly Part[]>> = {
  guard: guard(),
  polearm: polearm(),
  archer: archer(),
};
