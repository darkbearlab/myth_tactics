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
export const TORSO = B.shoulderY - B.hipY - B.waist + 0.04;
/** 頭部方塊：下巴到頭頂，頭骨的原點在脖子底部 */
export const HEAD_BASE = B.shoulderY + 0.025;
export const HEAD_MID = (B.chinY + 1.72) / 2 - HEAD_BASE;
export const HEAD_TOP = 1.72 - HEAD_BASE;

export interface Clothes {
  /** 上衣（含下擺）、袖子、褲襪的顏色 */
  readonly coat: Paint;
  readonly sleeve: Paint;
  /** 上衣下擺離髖關節往下多長 */
  readonly skirt: number;
  /** 襯墊衣讓身體看起來厚多少 */
  readonly pad: number;
  /** 手套（皮）或空手 */
  readonly hands: Paint;
  /** 加粗：身體、手腳的寬和厚乘上這個倍數（壯漢、巨人）；長度不變 */
  readonly bulk?: number;
  /** 臉和頭的顏色、褲子、鞋（怪物是皮膚和赤腳） */
  readonly skin?: Paint;
  readonly legs?: Paint;
  readonly feet?: Paint;
  /** 眼睛的顏色（怪物是混濁發黃） */
  readonly eyes?: Paint;
  /** 手臂再加粗多少（壯漢）；乘在 bulk 上 */
  readonly arms?: number;
  /** 跳色（敵我的第二個顏色）放在哪裡：下擺滾邊、袖口、領口、斜背帶、臂章 */
  readonly trim?: readonly Trim[];
}

type Trim = 'hem' | 'cuffs' | 'collar' | 'sash' | 'armband';

/** 英雄的個人配色：把派系色（team）和跳色（trim）換成固定的顏色 */
export function personal(parts: readonly Part[], main: Paint, accent: Paint): Part[] {
  return parts.map((p) => (p.paint === 'team' ? { ...p, paint: main } : p.paint === 'trim' ? { ...p, paint: accent } : p));
}

export function part(bone: number, at: Part['at'], size: Part['size'], paint: Paint, turn?: Part['turn']): Part {
  return turn ? { bone, at, size, paint, turn } : { bone, at, size, paint };
}

/** 人的身體：腳、腿、軀幹、手臂和頭；長度全部來自身高比例 */
export function body(c: Clothes): Part[] {
  const k = c.bulk ?? 1;
  const skin = c.skin ?? 'skin';
  const legs = c.legs ?? 'hose';
  const out: Part[] = [];
  for (const [thigh, foot] of [[BONE.thighL, BONE.footL], [BONE.thighR, BONE.footR]] as const) {
    out.push(part(thigh, [0, -B.thigh / 2, 0], [0.17 * k, B.thigh, 0.16 * k], legs));
    out.push(part(thigh + 1, [0, -B.shin / 2, 0], [0.125 * k, B.shin, 0.12 * k], legs));
    // 鞋：腳長 0.152 H，腳跟在踝關節後方一點
    out.push(part(foot, [B.foot / 2 - 0.06, -B.ankleY / 2, 0], [B.foot, B.ankleY, 0.1 * k], c.feet ?? 'leather'));
  }
  const hipW = B.hipWidth * k;
  out.push(part(BONE.pelvis, [0, 0.03, 0], [0.24 * k, 0.18, hipW], c.coat));
  // 上衣下擺：從腰往下
  out.push(part(BONE.pelvis, [0, 0.1 - c.skirt / 2, 0], [0.26 * k + c.pad, c.skirt, hipW + 0.04 + c.pad], c.coat));
  // 腰帶在腰部（髖關節上方約 0.1 m），重演照片裡的士兵都繫在這裡
  out.push(part(BONE.pelvis, [0, 0.1, 0], [0.27 * k + c.pad, 0.045, hipW + 0.05 + c.pad], 'leather'));
  out.push(part(BONE.chest, [0, TORSO / 2, 0], [B.chestDepth * k + c.pad, TORSO, B.chestWidth * k + c.pad], c.coat));
  // 襯墊衣的高領蓋住脖子（重演照片裡的 jack 和 gambeson 都是這樣）
  if (c.pad > 0) out.push(part(BONE.chest, [0, TORSO + 0.03, 0], [0.17 + c.pad, 0.07, 0.17 + c.pad], c.coat));
  const ka = k * (c.arms ?? 1);
  const upper = (0.1 + c.pad / 2) * ka;
  const fore = (0.085 + c.pad / 2) * ka;
  for (const arm of [BONE.armL, BONE.armR]) {
    out.push(part(arm, [0, -B.upperArm / 2, 0], [upper, B.upperArm + 0.04, upper], c.sleeve));
    out.push(part(arm + 1, [0, -B.forearm / 2, 0], [fore, B.forearm, fore], c.sleeve));
    // 握拳的手：約手長的一半
    out.push(part(arm + 2, [0, -0.05, 0], [0.08 * ka, 0.1, 0.07 * ka], c.hands));
  }
  out.push(...trims(c, k, upper, fore));
  out.push(part(BONE.head, [0, 0.04, 0], [0.11 * k, 0.09, 0.11 * k], skin));
  out.push(part(BONE.head, [0.01, HEAD_MID, 0], [B.headLength, HEAD_TOP - (B.chinY - HEAD_BASE), B.headWidth], skin));
  // 眼睛的位置（頭高約一半）
  out.push(part(BONE.head, [0.01 + B.headLength / 2, HEAD_MID + 0.01, 0], [0.012, 0.022, 0.1], c.eyes ?? 'dark'));
  return out;
}

/** 跳色的滾邊和帶子：比底下的衣服稍微大一圈，蓋在外面 */
function trims(c: Clothes, k: number, upper: number, fore: number): Part[] {
  const out: Part[] = [];
  const over = 0.014;
  const hipW = B.hipWidth * k;
  const chestD = B.chestDepth * k + c.pad;
  const chestW = B.chestWidth * k + c.pad;
  for (const t of c.trim ?? []) {
    if (t === 'hem') out.push(part(BONE.pelvis, [0, 0.1 - c.skirt + 0.025, 0], [0.26 * k + c.pad + over, 0.05, hipW + 0.04 + c.pad + over], 'trim'));
    else if (t === 'collar') out.push(part(BONE.chest, [0, TORSO - 0.02, 0], [chestD + over, 0.045, chestW + over], 'trim'));
    else if (t === 'sash') {
      // 從左肩斜到右腰，前後都看得到
      out.push(part(BONE.chest, [0, TORSO * 0.5, 0], [chestD + over, 0.065, chestW * 1.15], 'trim', [0.75, 0, 0]));
    } else if (t === 'cuffs') {
      for (const arm of [BONE.foreL, BONE.foreR]) out.push(part(arm, [0, -B.forearm + 0.035, 0], [fore + over, 0.05, fore + over], 'trim'));
    } else if (t === 'armband') out.push(part(BONE.armL, [0, -B.upperArm * 0.35, 0], [upper + over, 0.06, upper + over], 'trim'));
  }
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
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.34, pad: 0.08, hands: 'leather', trim: ['hem', 'cuffs', 'collar'] }),
    ...warHat(),
    // 盾中央隆起漆成跳色的直條
    part(BONE.shield, [0.01, 0, 0], [0.04, P.height, ridge], 'trim'),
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
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.3, pad: 0.07, hands: 'leather', trim: ['hem', 'cuffs'] }),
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

/** 民兵【暫定】：沒有盔甲，只有上衣和布頭巾，拿一支簡單的長矛；跳色只有臂章（分辨敵我用的布條） */
function militia(): Part[] {
  const S = GEAR.spear;
  return [
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.28, pad: 0.02, hands: 'skin', trim: ['armband'] }),
    // 布頭巾：蓋住頭頂和後腦
    part(BONE.head, [0, HEAD_TOP - 0.04, 0], [0.22, 0.09, 0.185], 'pad'),
    part(BONE.head, [-0.07, HEAD_MID, 0], [0.09, 0.16, 0.19], 'pad'),
    part(BONE.weapon, [0, S.length / 2, 0], [0.032, S.length, 0.032], 'wood'),
    part(BONE.weapon, [0, S.length - S.head / 2, 0], [0.012, S.head, 0.05], 'steel'),
  ];
}

/** 草藥婦【暫定，之後要照史料修】：長裙、頭巾，腰間掛藥草袋，手上只有一把小刀；跳色只有臂章 */
function herbalist(): Part[] {
  return [
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.6, pad: 0.02, hands: 'skin', trim: ['armband'] }),
    part(BONE.head, [0, HEAD_TOP - 0.04, 0], [0.22, 0.09, 0.185], 'pad'),
    part(BONE.head, [-0.07, HEAD_MID - 0.02, 0], [0.1, 0.2, 0.2], 'pad'),
    part(BONE.pelvis, [0, 0.02, 0.17], [0.16, 0.18, 0.07], 'leather'),
    part(BONE.weapon, [0, 0.05, 0], [0.025, 0.1, 0.025], 'wood'),
    part(BONE.weapon, [0, 0.16, 0], [0.01, 0.12, 0.03], 'steel'),
  ];
}

/**
 * 湖的化身：照 AI 參考圖（見 figureSpec.ts 開頭）。灰色長袍到腳踝、外面一件敞開的長罩衫（敵我顏色），
 * 白色兜帽、深青色的寬袖內襯、麻繩腰帶，赤腳；雙手捧著一團湖水
 */
function maiden(): Part[] {
  const out: Part[] = [
    ...body({ coat: 'wool', sleeve: 'wool', skirt: 0.78, pad: 0.02, hands: 'skin', feet: 'skin', legs: 'wool' }),
    // 敞開的長罩衫：背後一片垂到地面，前面兩側各一條長衣緣
    part(BONE.chest, [-0.15, TORSO * 0.55, 0], [0.03, TORSO * 0.9, B.chestWidth + 0.06], 'team'),
    part(BONE.pelvis, [-0.15, 0.1 - 0.42, 0], [0.04, 0.84, B.hipWidth + 0.12], 'team'),
    part(BONE.pelvis, [-0.135, 0.1 - 0.42, 0], [0.02, 0.8, B.hipWidth + 0.08], 'lake'),
    // 罩衫前面兩側的長衣緣（參考圖裡的青色前襟），用敵我顏色，正面也看得出是哪一方
    ...[-1, 1].flatMap((side) => [
      part(BONE.chest, [(B.chestDepth + 0.02) / 2 + 0.004, TORSO * 0.5, side * 0.12], [0.012, TORSO, 0.07], 'team'),
      part(BONE.pelvis, [0.15, 0.1 - 0.39, side * 0.13], [0.012, 0.78, 0.07], 'team'),
    ]),
    // 麻繩腰帶，前面垂一條流蘇
    part(BONE.pelvis, [0, 0.1, 0], [0.29, 0.04, B.hipWidth + 0.08], 'leather'),
    part(BONE.pelvis, [0.15, -0.08, 0.05], [0.025, 0.32, 0.025], 'leather'),
    part(BONE.pelvis, [0.15, -0.26, 0.05], [0.035, 0.07, 0.035], 'leather'),
    // 白色兜帽：包住頭頂和兩側，往後垂到肩上；臉露出來
    part(BONE.head, [-0.02, HEAD_TOP - 0.01, 0], [0.25, 0.07, 0.21], 'pad'),
    part(BONE.head, [-0.03, HEAD_MID - 0.02, 0.1], [0.22, 0.24, 0.025], 'pad'),
    part(BONE.head, [-0.03, HEAD_MID - 0.02, -0.1], [0.22, 0.24, 0.025], 'pad'),
    part(BONE.head, [-0.13, HEAD_MID - 0.04, 0], [0.04, 0.3, 0.22], 'pad'),
    part(BONE.chest, [-0.06, TORSO + 0.0, 0], [0.24, 0.05, 0.36], 'pad'),
    // 兜帽前緣一圈跳色
    part(BONE.head, [0.09, HEAD_TOP - 0.04, 0], [0.014, 0.035, 0.21], 'trim'),
    // 手上的湖水
    part(BONE.weapon, [0, 0.08, 0], [0.13, 0.13, 0.13], 'water'),
    part(BONE.weapon, [0, 0.08, 0], [0.11, 0.11, 0.11], 'water', [0.6, 0.6, 0]),
  ];
  // 寬袖：前臂外面一個往下張開的袖口，內裡是深青色
  for (const fore of [BONE.foreL, BONE.foreR]) {
    out.push(part(fore, [0, -B.forearm * 0.6, 0], [0.17, B.forearm * 0.7, 0.17], 'wool'));
    out.push(part(fore, [0, -B.forearm + 0.02, 0], [0.18, 0.04, 0.18], 'lake'));
  }
  return out;
}

function archer(): Part[] {
  const bow: Part[] = [];
  for (let i = 0; i < BOW_SEGMENTS; i++) {
    // 弓身中段（握把附近）比弓梢粗
    const mid = 1 - Math.abs(i + 0.5 - BOW_SEGMENTS / 2) / (BOW_SEGMENTS / 2);
    bow.push(part(BONE.bowSeg + i, [0, 0, 0], [0.025 + 0.015 * mid, 1.02, 0.025], 'wood'));
  }
  return [
    ...body({ coat: 'team', sleeve: 'pad', skirt: 0.26, pad: 0.06, hands: 'skin', trim: ['hem', 'sash'] }),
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

/** 小鐵帽（cervelliere）：只蓋住頭頂 */
export function skullcap(paint: Paint = 'steel'): Part[] {
  return [part(BONE.head, [0, HEAD_TOP - 0.035, 0], [0.215, 0.08, 0.175], paint)];
}

/** 輕裝手：短上衣、小鐵帽，右手彎刀、左手小圓盾（MET 的 falchion 和 buckler） */
function skirmisher(): Part[] {
  const F = GEAR.falchion;
  const grip = F.length - F.blade;
  // 小圓盾用兩個交疊的正方形組成八角形，寬度等於實物的直徑
  const d = GEAR.buckler.diameter;
  return [
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.2, pad: 0.02, hands: 'leather', trim: ['sash', 'cuffs'] }),
    ...skullcap(),
    part(BONE.weapon, [0, grip / 2, 0], [0.03, grip, 0.03], 'leather'),
    part(BONE.weapon, [0, grip + 0.01, 0], [0.02, 0.02, F.guard], 'steel'),
    // 彎刀的刀身往刀尖變寬
    part(BONE.weapon, [0, grip + F.blade * 0.35, 0], [0.012, F.blade * 0.7, 0.045], 'steel'),
    part(BONE.weapon, [0, grip + F.blade * 0.85, 0.008], [0.012, F.blade * 0.3, 0.065], 'steel'),
    part(BONE.shield, [0, 0, 0], [0.025, d, d], 'team'),
    part(BONE.shield, [0, 0, 0], [0.025, d, d], 'team', [Math.PI / 4, 0, 0]),
    // 小圓盾中間一圈跳色，上面是鐵的盾心
    part(BONE.shield, [0.015, 0, 0], [0.02, d * 0.55, d * 0.55], 'trim', [Math.PI / 4, 0, 0]),
    part(BONE.shield, [0.025, 0, 0], [0.04, 0.1, 0.1], 'steel'),
  ];
}

/** 爆破兵：短上衣、皮帽，背著兩包炸藥，手拿鎬（Museum Wales 的鎬） */
function sapper(): Part[] {
  const P = GEAR.pick;
  return [
    ...body({ coat: 'team', sleeve: 'pad', skirt: 0.26, pad: 0.05, hands: 'leather', trim: ['hem', 'armband'] }),
    ...skullcap('leather'),
    // 背上的炸藥：兩個木桶形的方塊，中間一條鐵箍
    part(BONE.chest, [-0.2, TORSO * 0.45, -0.09], [0.12, 0.3, 0.16], 'wood'),
    part(BONE.chest, [-0.2, TORSO * 0.45, 0.09], [0.12, 0.3, 0.16], 'wood'),
    part(BONE.chest, [-0.2, TORSO * 0.45, 0], [0.13, 0.04, 0.34], 'dark'),
    // 鎬：木柄，頂端一支橫的鐵鎬頭（一邊尖、一邊扁）
    part(BONE.weapon, [0, P.length / 2 - 0.08, 0], [0.035, P.length, 0.035], 'wood'),
    part(BONE.weapon, [0, P.length - 0.1, 0], [P.head, 0.045, 0.04], 'dark'),
  ];
}

/** 擲彈兵：襯墊衣、小鐵帽，腰側的袋子裡裝著陶罐榴彈（MET 的球錐形陶罐），右手拿一顆 */
function grenadier(): Part[] {
  const G = GEAR.grenade;
  return [
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.28, pad: 0.06, hands: 'skin', trim: ['collar', 'cuffs', 'hem'] }),
    ...skullcap(),
    // 手上的榴彈：球形的身體加上尖底
    part(BONE.weapon, [0, G.diameter / 2, 0], [G.diameter, G.diameter, G.diameter], 'clay'),
    part(BONE.weapon, [0, G.diameter + 0.01, 0], [0.04, G.height - G.diameter + 0.02, 0.04], 'clay'),
    // 左腰的袋子和露出的兩顆
    part(BONE.pelvis, [0.02, -0.05, -0.2], [0.2, 0.22, 0.1], 'leather'),
    part(BONE.pelvis, [0.06, 0.08, -0.2], [0.09, 0.09, 0.09], 'clay'),
    part(BONE.pelvis, [-0.04, 0.08, -0.2], [0.09, 0.09, 0.09], 'clay'),
  ];
}

/** 巨人：加粗的人形，粗布衣、皮護肩，拿一根大木棍（虛構，沒有實物） */
function giant(): Part[] {
  return [
    ...body({ coat: 'team', sleeve: 'skin', skirt: 0.3, pad: 0.04, hands: 'skin', bulk: 1.3, trim: ['hem', 'sash'] }),
    part(BONE.chest, [0, TORSO - 0.02, 0], [B.chestDepth * 1.3 + 0.08, 0.09, B.chestWidth * 1.3 + 0.12], 'leather'),
    // 木棍：手握的一端細、前端粗
    part(BONE.weapon, [0, 0.3, 0], [0.06, 0.7, 0.06], 'wood'),
    part(BONE.weapon, [0, 0.85, 0], [0.11, 0.45, 0.11], 'wood'),
  ];
}

// ───── 怪物：殭屍和食屍鬼（設計師在 2026-12-05 要求），加上骨刺、脊椎的稜角 ─────
const SIDES = [[BONE.armL, -1], [BONE.armR, 1]] as const;

/** 突出的眉骨和往前下垂、露出牙齒的下巴 */
function face(skin: Paint, jaw = 0.12): Part[] {
  const front = 0.01 + B.headLength / 2;
  return [
    part(BONE.head, [front - 0.01, HEAD_MID + 0.045, 0], [0.045, 0.03, B.headWidth + 0.01], skin, [0, 0, -0.35]),
    part(BONE.head, [front - 0.05 + jaw / 2, 0.05, 0], [jaw, 0.045, 0.12], skin, [0, 0, -0.3]),
    part(BONE.head, [front - 0.06 + jaw, 0.085, 0], [0.012, 0.025, 0.09], 'bone', [0, 0, -0.3]),
  ];
}

/** 肩上往外上方斜的骨刺 */
function spurs(length: number, count = 1): Part[] {
  const out: Part[] = [];
  for (const [arm, side] of SIDES) {
    for (let i = 0; i < count; i++) out.push(part(arm, [-0.02 - i * 0.05, 0.02 + length * 0.3, side * 0.05], [0.05, length * (1 - i * 0.3), 0.05], 'bone', [side * 0.55, 0, 0.3 + i * 0.2]));
  }
  return out;
}

/** 背上沿著脊椎往後上方斜的骨刺 */
function spine(bulk: number, count: number): Part[] {
  const back = -(B.chestDepth * bulk) / 2;
  return Array.from({ length: count }, (_, i) =>
    part(BONE.chest, [back - 0.01, TORSO * (0.3 + (0.55 * i) / Math.max(1, count - 1)), 0], [0.06, 0.14, 0.035], 'bone', [0, 0, 0.7]));
}

/** 上衣破掉的地方露出皮膚和肋骨 */
function ribs(bulk: number, skin: Paint): Part[] {
  const front = (B.chestDepth * bulk) / 2;
  const w = B.chestWidth * bulk;
  return [
    part(BONE.chest, [front + 0.003, TORSO * 0.55, w * 0.15], [0.01, TORSO * 0.45, w * 0.55], skin),
    ...[0, 1, 2].map((i) => part(BONE.chest, [front + 0.01, TORSO * (0.42 + i * 0.1), w * 0.15], [0.015, 0.022, w * 0.5], 'bone')),
  ];
}

/** 皮膚上的瘀青和乾掉的血 */
function blotches(bulk: number): Part[] {
  const t = 0.105 * bulk;
  return [
    part(BONE.armL, [0, -B.upperArm * 0.55, -t / 2], [t * 0.7, 0.08, 0.01], 'bruise'),
    part(BONE.foreR, [t / 2, -B.forearm * 0.4, 0], [0.01, 0.07, t * 0.7], 'gore'),
    part(BONE.head, [0.03, HEAD_MID + 0.02, B.headWidth / 2], [0.07, 0.05, 0.01], 'bruise'),
  ];
}

/** 下擺撕成不規則的布條 */
function rags(skirt: number, bulk: number): Part[] {
  const w = B.hipWidth * bulk;
  // 中間那條是跳色的布
  return [-0.4, -0.05, 0.3].map((z, i) =>
    part(BONE.pelvis, [0.08 * bulk, 0.1 - skirt - 0.04 - i * 0.02, z * w], [0.02, 0.1 + i * 0.03, 0.07], i === 1 ? 'trim' : 'team', [0.25 * (i - 1), 0, 0.15]));
}

/** 雜兵：殭屍，腐爛的灰綠皮膚、破布衣、下巴掛著，拿一根短棍 */
function grunt(): Part[] {
  return [
    ...body({ coat: 'team', sleeve: 'rot', skirt: 0.24, pad: 0, hands: 'rot', skin: 'rot', feet: 'rot', eyes: 'glow', trim: ['armband'] }),
    ...face('rot'),
    ...ribs(1, 'rot'),
    ...blotches(1),
    ...rags(0.24, 1),
    ...spurs(0.14),
    part(BONE.weapon, [0, 0.25, 0], [0.045, 0.55, 0.045], 'wood'),
  ];
}

/** 壯漢的手臂比身體再粗這麼多（設計師在 2026-12-05 要求加粗） */
const HULK_ARMS = 1.4;

/** 壯漢：腫脹的殭屍，很粗、大拳頭上有骨節，肩上和背上一排骨刺 */
function hulk(): Part[] {
  const knuckles: Part[] = [];
  for (const hand of [BONE.handL, BONE.handR]) for (const z of [-0.05, 0, 0.05]) knuckles.push(part(hand, [0.075, -0.14, z], [0.045, 0.055, 0.035], 'bone', [0, 0, 0.5]));
  return [
    ...body({ coat: 'team', sleeve: 'rot', skirt: 0.22, pad: 0, hands: 'rot', skin: 'rot', feet: 'rot', legs: 'bruise', bulk: 1.5, arms: HULK_ARMS, eyes: 'glow', trim: ['sash'] }),
    ...face('rot', 0.15),
    ...blotches(1.5 * HULK_ARMS),
    ...rags(0.22, 1.5),
    ...spurs(0.26, 2),
    ...spine(1.5, 3),
    part(BONE.handL, [0, -0.07, 0], [0.19, 0.16, 0.18], 'rot'),
    part(BONE.handR, [0, -0.07, 0], [0.19, 0.16, 0.18], 'rot'),
    ...knuckles,
  ];
}

/** 疾行者：瘦的食屍鬼，死白的皮膚、露出肋骨、頭上一根往後斜的尖角 */
function runner(): Part[] {
  return [
    ...body({ coat: 'team', sleeve: 'ashen', skirt: 0.16, pad: 0, hands: 'ashen', skin: 'ashen', feet: 'ashen', bulk: 0.85, eyes: 'glow', trim: ['collar'] }),
    ...face('ashen'),
    ...ribs(0.85, 'ashen'),
    ...rags(0.16, 0.85),
    ...spine(0.85, 3),
    part(BONE.head, [-0.03, HEAD_TOP + 0.08, 0], [0.05, 0.2, 0.05], 'bone', [0, 0, 0.5]),
  ];
}

/** 撲倒者：食屍鬼，死白的皮膚、長下巴，雙手各有三根往前伸的長爪，背上有骨刺 */
function pouncer(): Part[] {
  const claws: Part[] = [];
  for (const hand of [BONE.handL, BONE.handR]) for (const z of [-0.025, 0, 0.025]) claws.push(part(hand, [0.03, -0.15, z], [0.018, 0.16, 0.014], 'bone', [0, 0, 0.35]));
  return [
    ...body({ coat: 'team', sleeve: 'ashen', skirt: 0.18, pad: 0, hands: 'ashen', skin: 'ashen', feet: 'ashen', legs: 'bruise', eyes: 'glow', trim: ['armband'] }),
    ...face('ashen', 0.16),
    ...blotches(1),
    ...rags(0.18, 1),
    ...spurs(0.17),
    ...spine(1, 4),
    ...claws,
  ];
}

/**
 * 大劍士（只有模型）：胸甲、開衩的蓬袖和蓬褲（開衩露出跳色的內襯）、插羽毛的寬扁帽，
 * 雙手大劍的尺寸照大都會博物館的實物（14.25.951）；劍身靠近護手的一段是沒開刃的握位，上面有一對擋鉤
 */
function greatsword(): Part[] {
  const S = GEAR.greatsword;
  const hilt = S.length - S.blade;
  const ricasso = 0.22;
  const out: Part[] = [
    // 上衣很短，露出蓬褲
    ...body({ coat: 'team', sleeve: 'team', skirt: 0.1, pad: 0.05, hands: 'leather', trim: ['hem', 'cuffs'] }),
    // 胸甲
    part(BONE.chest, [0.01, TORSO / 2 - 0.02, 0], [B.chestDepth + 0.09, TORSO - 0.12, B.chestWidth + 0.09], 'steel'),
    // 寬扁帽：兩個錯開 45° 的薄方塊組成圓形帽簷，往一邊斜；上面兩根羽毛
    part(BONE.head, [0, HEAD_TOP - 0.01, 0], [0.3, 0.035, 0.3], 'team', [0.18, 0, 0.05]),
    part(BONE.head, [0, HEAD_TOP - 0.01, 0], [0.3, 0.035, 0.3], 'team', [0.18, Math.PI / 4, 0.05]),
    part(BONE.head, [-0.01, HEAD_TOP + 0.02, 0], [0.17, 0.05, 0.17], 'team'),
    part(BONE.head, [-0.05, HEAD_TOP + 0.1, 0.07], [0.03, 0.22, 0.06], 'string', [0.5, 0, 0.6]),
    part(BONE.head, [-0.08, HEAD_TOP + 0.08, 0.11], [0.03, 0.18, 0.05], 'trim', [0.8, 0, 0.7]),
  ];
  // 蓬袖和蓬褲：比手腳粗一圈的方塊，三道直的開衩露出跳色
  const puff = (bone: number, y: number, w: number, h: number): void => {
    out.push(part(bone, [0, y, 0], [w, h, w], 'team'));
    for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
      out.push(part(bone, [Math.cos(a) * (w / 2 + 0.002), y, Math.sin(a) * (w / 2 + 0.002)], [0.014, h * 0.85, 0.045], 'trim', [0, -a, 0]));
    }
  };
  for (const arm of [BONE.armL, BONE.armR]) puff(arm, -B.upperArm * 0.45, 0.2, B.upperArm * 0.75);
  for (const thigh of [BONE.thighL, BONE.thighR]) puff(thigh, -B.thigh * 0.35, 0.25, B.thigh * 0.6);
  // 大劍：柄頭、握柄、護手和兩側的小環、握位和擋鉤、劍身
  out.push(
    part(BONE.weapon, [0, 0.03, 0], [0.06, 0.06, 0.06], 'steel'),
    part(BONE.weapon, [0, hilt / 2, 0], [0.035, hilt - 0.06, 0.035], 'leather'),
    part(BONE.weapon, [0, hilt, 0], [0.03, 0.03, S.guard], 'steel'),
    part(BONE.weapon, [0, hilt + 0.01, 0.07], [0.07, 0.07, 0.012], 'steel'),
    part(BONE.weapon, [0, hilt + 0.01, -0.07], [0.07, 0.07, 0.012], 'steel'),
    part(BONE.weapon, [0, hilt + ricasso / 2, 0], [0.02, ricasso, 0.035], 'steel'),
    part(BONE.weapon, [0, hilt + ricasso, 0], [0.02, 0.025, 0.16], 'steel'),
    part(BONE.weapon, [0, hilt + ricasso + (S.blade - ricasso) / 2, 0], [0.012, S.blade - ricasso, 0.05], 'steel'),
  );
  return out;
}

export const KITS: Readonly<Record<FigureKind, readonly Part[]>> = {
  guard: guard(),
  polearm: polearm(),
  militia: militia(),
  // 草藥婦和湖的化身是英雄，用個人配色
  herbalist: personal(herbalist(), 'tan', 'russet'),
  maiden: personal(maiden(), 'white', 'navy'),
  archer: archer(),
  skirmisher: skirmisher(),
  sapper: sapper(),
  grenadier: grenadier(),
  giant: giant(),
  grunt: grunt(),
  hulk: hulk(),
  runner: runner(),
  pouncer: pouncer(),
  greatsword: greatsword(),
};
