import { BODY, GEAR } from './figureSpec';
import type { Paint } from './figureSpec';
import type { Clothes, Part } from './kits';
import { body, HEAD_MID, HEAD_TOP, part, personal, skullcap, TORSO } from './kits';
import { BONE, BONE_ARROW, BONE_STRING_BOTTOM, BONE_STRING_TOP, BOW_SEGMENTS } from './pose';

/**
 * 英雄的造型（SPEC §19.7）。動作沿用基礎兵種，所以武器和盾掛在同一根骨頭上。
 * 騎士分兩個時代：十字軍時期（鎖子甲、罩袍、大頭盔、三角盾）和亞金科特（全身板甲、盆盔、短罩袍、長柄斧）。
 * 尺寸出處見 figureSpec.ts 開頭。
 */
export type HeroLook = 'champion' | 'witness' | 'pure' | 'sun' | 'hunter' | 'elder' | 'hothead' | 'steward' | 'youth' | 'sail';

const B = BODY;

/** 鎖子甲加罩袍：長袖鎖子甲、罩袍到膝上，腳上是鎖子護腿 */
const mailAndSurcoat = (trim: Clothes['trim'] = ['hem']): Clothes => ({
  coat: 'team', sleeve: 'mail', skirt: 0.5, pad: 0.06, hands: 'mail', legs: 'mail', trim,
});

/** 全身板甲加短罩袍（jupon）：手腳都是板甲，手套和鐵靴 */
const plateAndJupon = (trim: Clothes['trim'] = ['hem']): Clothes => ({
  coat: 'team', sleeve: 'steel', skirt: 0.2, pad: 0.07, hands: 'steel', legs: 'steel', feet: 'steel', trim,
});

/** 板甲的肩甲和護膝：比手腳粗一圈的方塊 */
function plateJoints(): Part[] {
  const out: Part[] = [];
  for (const arm of [BONE.armL, BONE.armR]) out.push(part(arm, [0, -0.04, 0], [0.16, 0.12, 0.17], 'steel'));
  for (const fore of [BONE.foreL, BONE.foreR]) out.push(part(fore, [0, -0.005, 0], [0.11, 0.07, 0.11], 'steel'));
  for (const shin of [BONE.shinL, BONE.shinR]) out.push(part(shin, [0.02, -0.01, 0], [0.15, 0.09, 0.14], 'steel'));
  return out;
}

/** 罩袍胸前的十字（跳色） */
function crossOnChest(): Part[] {
  const front = (B.chestDepth + 0.06) / 2 + 0.006;
  return [
    part(BONE.chest, [front, TORSO * 0.5, 0], [0.012, 0.3, 0.06], 'trim'),
    part(BONE.chest, [front, TORSO * 0.62, 0], [0.012, 0.06, 0.24], 'trim'),
  ];
}

/** 罩袍胸前的圓（日盛騎士） */
function sunOnChest(): Part[] {
  const front = (B.chestDepth + 0.07) / 2 + 0.006;
  return [
    part(BONE.chest, [front, TORSO * 0.58, 0], [0.012, 0.15, 0.15], 'trim'),
    part(BONE.chest, [front, TORSO * 0.58, 0], [0.012, 0.15, 0.15], 'trim', [Math.PI / 4, 0, 0]),
  ];
}

/** 筒形大頭盔：平頂、包住整個頭，前面一道眼縫和十字補強 */
function greatHelm(): Part[] {
  const H = GEAR.greatHelm;
  const top = HEAD_TOP + 0.04;
  const front = H.depth / 2;
  return [
    part(BONE.head, [0.01, top - H.height / 2, 0], [H.depth, H.height, H.width], 'steel'),
    part(BONE.head, [0.01, top + 0.01, 0], [H.depth - 0.04, 0.02, H.width - 0.04], 'steel'),
    // 眼縫在眼睛的高度
    part(BONE.head, [0.01 + front, HEAD_MID + 0.015, 0], [0.012, 0.02, H.width - 0.03], 'dark'),
    // 眼縫下方的直條補強和透氣孔
    part(BONE.head, [0.016 + front, HEAD_MID - 0.08, 0], [0.012, 0.14, 0.03], 'brass'),
    part(BONE.head, [0.012 + front, HEAD_MID - 0.08, 0.06], [0.01, 0.06, 0.03], 'dark'),
  ];
}

/** 鎖子護頸（aventail）：從盆盔垂到肩上 */
function aventail(): Part[] {
  return [part(BONE.head, [-0.01, 0.04, 0], [0.27, 0.14, 0.3], 'mail'), part(BONE.chest, [0, TORSO + 0.0, 0], [0.3, 0.06, 0.4], 'mail')];
}

/** 盆盔：尖頂；visor 有尖嘴的面甲（放下），沒有時露出臉 */
function bascinet(visor: boolean): Part[] {
  const H = GEAR.bascinet;
  const out: Part[] = [
    ...aventail(),
    part(BONE.head, [-0.02, HEAD_TOP - 0.06, 0], [0.24, 0.15, H.width], 'steel'),
    // 往後上方收的尖頂
    part(BONE.head, [-0.04, HEAD_TOP + 0.04, 0], [0.15, 0.08, 0.15], 'steel', [0, 0, 0.3]),
  ];
  if (visor) {
    // 尖嘴面甲：兩塊往前收的板，中間是眼縫
    const snout = H.depth - 0.24;
    out.push(
      part(BONE.head, [0.1 + snout / 2, HEAD_MID - 0.02, 0.05], [snout + 0.08, 0.17, 0.08], 'steel', [0, 0.45, 0]),
      part(BONE.head, [0.1 + snout / 2, HEAD_MID - 0.02, -0.05], [snout + 0.08, 0.17, 0.08], 'steel', [0, -0.45, 0]),
      part(BONE.head, [0.1 + snout * 0.3, HEAD_MID + 0.02, 0], [0.12, 0.016, 0.17], 'dark'),
    );
  }
  return out;
}

/** 鎖子頭巾（coif）：包住頭和脖子，露出臉 */
function coif(): Part[] {
  return [
    part(BONE.head, [-0.01, HEAD_TOP - 0.05, 0], [0.22, 0.11, 0.19], 'mail'),
    part(BONE.head, [-0.07, HEAD_MID - 0.02, 0], [0.1, 0.22, 0.2], 'mail'),
    part(BONE.head, [0, 0.03, 0], [0.18, 0.08, 0.19], 'mail'),
  ];
}

/** 長劍（雙手握也能單手）：柄頭、握柄、十字護手、劍身 */
function longsword(): Part[] {
  const S = GEAR.longsword;
  const hilt = S.length - S.blade;
  return [
    part(BONE.weapon, [0, 0.02, 0], [0.045, 0.045, 0.045], 'steel'),
    part(BONE.weapon, [0, hilt / 2, 0], [0.032, hilt - 0.04, 0.032], 'leather'),
    part(BONE.weapon, [0, hilt, 0], [0.025, 0.025, S.guard], 'steel'),
    part(BONE.weapon, [0, hilt + S.blade / 2, 0], [0.012, S.blade, 0.048], 'steel'),
  ];
}

/** 單手劍 */
function armingSword(): Part[] {
  const S = GEAR.sword;
  const grip = 0.12;
  return [
    part(BONE.weapon, [0, 0, 0], [0.04, 0.035, 0.04], 'steel'),
    part(BONE.weapon, [0, grip / 2, 0], [0.03, grip, 0.03], 'leather'),
    part(BONE.weapon, [0, grip + 0.012, 0], [0.025, 0.025, S.guard], 'steel'),
    part(BONE.weapon, [0, S.length - S.blade / 2, 0], [0.014, S.blade, 0.045], 'steel'),
  ];
}

/** 長柄斧：柄、鐵條、頂端的尖刺、一邊斧刃、一邊錘頭 */
function poleaxe(): Part[] {
  const P = GEAR.poleaxe;
  const top = P.length;
  return [
    part(BONE.weapon, [0, top / 2, 0], [0.035, top, 0.035], 'wood'),
    part(BONE.weapon, [0, top - P.head / 2 - 0.05, 0], [0.042, P.head, 0.042], 'steel'),
    part(BONE.weapon, [0, top + 0.08, 0], [0.025, 0.2, 0.025], 'steel'),
    part(BONE.weapon, [0.075, top - 0.1, 0], [0.12, 0.16, 0.012], 'steel'),
    part(BONE.weapon, [-0.05, top - 0.1, 0], [0.07, 0.05, 0.05], 'steel'),
    // 護手圓盤
    part(BONE.weapon, [0, top - P.head - 0.1, 0], [0.08, 0.012, 0.08], 'steel'),
  ];
}

/** 三角盾：上緣平、兩側往下收成尖；中間是跳色的紋章 */
function heater(): Part[] {
  const S = GEAR.heater;
  const upper = S.height * 0.55;
  const lower = S.height - upper;
  return [
    part(BONE.shield, [0, S.height / 2 - upper / 2, 0], [0.03, upper, S.width], 'team'),
    part(BONE.shield, [0, S.height / 2 - upper - lower / 2 + 0.02, S.width * 0.2], [0.03, lower + 0.04, S.width * 0.5], 'team', [0.42, 0, 0]),
    part(BONE.shield, [0, S.height / 2 - upper - lower / 2 + 0.02, -S.width * 0.2], [0.03, lower + 0.04, S.width * 0.5], 'team', [-0.42, 0, 0]),
    part(BONE.shield, [0.018, 0.05, 0], [0.012, S.height * 0.6, 0.07], 'trim'),
    part(BONE.shield, [0.018, 0.13, 0], [0.012, 0.07, S.width * 0.75], 'trim'),
  ];
}

/** 小圓盾（輕裝手的同一件） */
function buckler(paint: Paint = 'team'): Part[] {
  const d = GEAR.buckler.diameter;
  return [
    part(BONE.shield, [0, 0, 0], [0.025, d, d], paint),
    part(BONE.shield, [0, 0, 0], [0.025, d, d], paint, [Math.PI / 4, 0, 0]),
    part(BONE.shield, [0.025, 0, 0], [0.04, 0.1, 0.1], 'steel'),
  ];
}

/** 長弓、弦、箭和箭袋（和弓手相同） */
function longbow(): Part[] {
  const out: Part[] = [];
  for (let i = 0; i < BOW_SEGMENTS; i++) {
    const mid = 1 - Math.abs(i + 0.5 - BOW_SEGMENTS / 2) / (BOW_SEGMENTS / 2);
    out.push(part(BONE.bowSeg + i, [0, 0, 0], [0.025 + 0.015 * mid, 1.02, 0.025], 'wood'));
  }
  out.push(
    part(BONE_STRING_TOP, [0, 0, 0], [0.008, 1, 0.008], 'string'),
    part(BONE_STRING_BOTTOM, [0, 0, 0], [0.008, 1, 0.008], 'string'),
    part(BONE_ARROW, [0, 0, 0], [0.012, 1, 0.012], 'wood'),
    part(BONE.pelvis, [-0.12, -0.04, 0.2], [0.09, 0.32, 0.09], 'leather', [0, 0, 0.25]),
    part(BONE.pelvis, [-0.08, 0.14, 0.2], [0.07, 0.08, 0.07], 'pad', [0, 0, 0.25]),
  );
  return out;
}

/** 長矛（和民兵相同的尺寸）：柄和葉形的矛頭 */
function spear(): Part[] {
  const S = GEAR.spear;
  return [
    part(BONE.weapon, [0, S.length / 2, 0], [0.032, S.length, 0.032], 'wood'),
    part(BONE.weapon, [0, S.length - S.head / 2, 0], [0.012, S.head, 0.06], 'steel'),
    part(BONE.weapon, [0, S.length - S.head - 0.03, 0], [0.04, 0.06, 0.04], 'steel'),
  ];
}

/** 斷手騎士：左手只剩包著皮的斷腕 */
function stump(parts: Part[]): Part[] {
  return [
    ...parts.filter((p) => p.bone !== BONE.handL),
    part(BONE.handL, [0, -0.02, 0], [0.07, 0.05, 0.07], 'leather'),
  ];
}

/** 白鬍子（老騎士） */
function beard(): Part[] {
  return [part(BONE.head, [0.09, HEAD_MID - 0.08, 0], [0.04, 0.1, 0.12], 'bone')];
}

/** 每名英雄的個人配色（主色、跳色）【暫定】；避開敵方的紅和玉綠 */
export const HERO_COLORS: Readonly<Record<HeroLook, readonly [Paint, Paint]>> = {
  champion: ['white', 'black'],
  witness: ['black', 'white'],
  pure: ['white', 'violet'],
  sun: ['gold', 'white'],
  hunter: ['russet', 'tan'],
  elder: ['navy', 'white'],
  hothead: ['violet', 'gold'],
  steward: ['black', 'gold'],
  youth: ['tan', 'russet'],
  sail: ['white', 'navy'],
};

const KITS_IN_TEAM_COLORS: Readonly<Record<HeroLook, readonly Part[]>> = {
  // 首席騎士：輕裝的亞金科特騎士；鎖子甲外罩短罩袍、板甲護臂、不帶面甲的盆盔，單手劍和小圓盾
  champion: [
    ...body({ coat: 'team', sleeve: 'steel', skirt: 0.2, pad: 0.06, hands: 'steel', legs: 'mail', trim: ['hem', 'sash'] }),
    ...bascinet(false),
    ...armingSword(),
    ...buckler('trim'),
  ],
  // 斷手騎士：十字軍時期，鎖子甲、長罩袍、大頭盔，長劍
  witness: stump([...body(mailAndSurcoat(['hem', 'collar'])), ...greatHelm(), ...longsword()]),
  // 潔身騎士：十字軍時期，罩袍胸前有十字，大頭盔，單手劍和三角盾
  pure: [...body(mailAndSurcoat(['hem'])), ...crossOnChest(), ...greatHelm(), ...armingSword(), ...heater()],
  // 日盛騎士：亞金科特的全身板甲，放下面甲，罩袍胸前有太陽，長劍
  sun: [...body(plateAndJupon(['hem'])), ...plateJoints(), ...sunOnChest(), ...bascinet(true), ...longsword()],
  // 獵人騎士：十字軍時期的輕裝，鎖子頭巾和短鎖子甲，長弓
  hunter: [
    ...body({ coat: 'team', sleeve: 'mail', skirt: 0.32, pad: 0.05, hands: 'leather', trim: ['hem', 'sash'] }),
    ...coif(),
    ...longbow(),
  ],
  // 老騎士：亞金科特的老騎士，掀開面甲露出白鬍子，長柄斧
  elder: [...body(plateAndJupon(['hem', 'collar'])), ...plateJoints(), ...bascinet(false), ...beard(), ...poleaxe()],
  // 暴烈騎士：亞金科特的板甲，不戴面甲，長劍
  hothead: [...body(plateAndJupon(['hem', 'cuffs'])), ...plateJoints(), ...bascinet(false), ...longsword()],
  // 屠夫騎士：亞金科特的板甲，放下面甲，長柄斧
  steward: [...body(plateAndJupon(['collar', 'hem'])), ...plateJoints(), ...bascinet(true), ...poleaxe()],
  // 白帆之槍：十二世紀的鎖子甲長衫（hauberk）到膝上、沒有罩袍，外面一件及膝的斗篷；不戴頭盔，長髮綁成一條辮子；長矛
  sail: [
    ...body({ coat: 'mail', sleeve: 'mail', skirt: 0.45, pad: 0.05, hands: 'leather', legs: 'hose', trim: ['collar'] }),
    // 斗篷：背後一片垂到膝蓋，肩上一圈
    part(BONE.chest, [-0.15, TORSO * 0.55, 0], [0.03, TORSO * 0.95, B.chestWidth + 0.08], 'team'),
    part(BONE.pelvis, [-0.16, 0.1 - 0.3, 0], [0.035, 0.6, B.hipWidth + 0.14], 'team'),
    part(BONE.chest, [-0.03, TORSO + 0.01, 0], [0.26, 0.05, B.chestWidth + 0.1], 'team'),
    // 頭髮：蓋住頭頂和後腦，後面垂一條辮子到背上
    part(BONE.head, [-0.01, HEAD_TOP - 0.03, 0], [0.22, 0.07, 0.195], 'leather'),
    part(BONE.head, [-0.07, HEAD_MID, 0], [0.09, 0.2, 0.2], 'leather'),
    part(BONE.chest, [-0.15, TORSO * 0.75, 0], [0.05, 0.3, 0.05], 'leather'),
    // 臉兩側垂下的頭髮，從正面也看得出是長髮
    part(BONE.head, [-0.02, HEAD_MID - 0.06, 0.1], [0.16, 0.2, 0.03], 'leather'),
    part(BONE.head, [-0.02, HEAD_MID - 0.06, -0.1], [0.16, 0.2, 0.03], 'leather'),
    ...spear(),
  ],
  // 林中騎士：沒有盔甲，短上衣、小鐵帽，背著標槍，單手劍和小圓盾
  youth: [
    ...body({ coat: 'team', sleeve: 'pad', skirt: 0.22, pad: 0.02, hands: 'skin', trim: ['sash'] }),
    ...skullcap('leather'),
    ...armingSword(),
    ...buckler(),
    ...[-0.04, 0, 0.04].map((z) => part(BONE.chest, [-0.16, TORSO * 0.4, z], [0.025, GEAR.javelin.length, 0.025], 'wood', [0, 0, 0.35])),
  ],
};

export const HERO_KITS: Readonly<Record<HeroLook, readonly Part[]>> = Object.fromEntries(
  (Object.keys(KITS_IN_TEAM_COLORS) as HeroLook[]).map((h) => [h, personal(KITS_IN_TEAM_COLORS[h], ...HERO_COLORS[h])]),
) as unknown as Record<HeroLook, readonly Part[]>;

export const HERO_LOOKS = Object.keys(HERO_KITS) as HeroLook[];
export const isHeroLook = (s: string): s is HeroLook => s in HERO_KITS;
