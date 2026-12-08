import type { TagId } from './tags';
import type { ZoneKind } from './zones';

/**
 * 隊長的主動技能（設計師在 2026-12-05 要求；SPEC §17.5）。每名隊長裝一招，按 F 使用。
 * 技能只是一筆資料：持續時間、冷卻時間和它帶來的數值變化。之後要加招式或換招式，改這裡和分組資料就好。
 */
export type SkillId = 'fury' | 'challenge' | 'bandage' | 'flood' | 'oath' | 'radiance' | 'cleave' | 'trueShot' | 'rally' | 'rage' | 'taunt' | 'volley' | 'sail';

/**
 * 效果對數值的影響；沒寫的項目不變。
 * damage：造成的傷害乘上這個倍數；defense：近戰防禦加上這個值；attackSpeed：準備和恢復的時間除以這個倍數
 */
export interface StatMods {
  readonly damage?: number;
  readonly defense?: number;
  readonly attackSpeed?: number;
  /** 失衡門檻加上這個值 */
  readonly poise?: number;
  /** 每次打中時，造成的失衡值加上這個值（設計師在 2026-12-09 要求：技能可以提高失衡值） */
  readonly stagger?: number;
  /** 受到的傷害乘上這個倍數 */
  readonly damageTaken?: number;
  /** 吸血：對敵人造成的傷害有這個比例變成治療 */
  readonly lifesteal?: number;
}

export interface SkillDef {
  readonly id: SkillId;
  /** 持續和冷卻的秒數；冷卻從使用時開始算 */
  readonly duration: number;
  readonly cooldown: number;
  /**
   * self：強化自己；enemy：指定一名敵人（SPEC §19.3）；ally：指定一名受傷的我方。
   * 指定目標的技能要在 range 公尺內才能用（ally 會自己走過去）
   */
  readonly target: 'self' | 'enemy' | 'ally' | 'ground';
  readonly range?: number;
  /** enemy：效果只對那名敵人有效，而且他不能讓使用者失衡 */
  readonly mods: StatMods;
  /** ally：治療。每秒治療多少、每場一共能治療多少（用完就不能再治）、離目標多近才開始治療 */
  readonly heal?: { readonly perSecond: number; readonly pool: number; readonly reach: number };
  /** ground：在指定的地面放出暫時的地面效果（SPEC §20） */
  readonly zone?: { readonly kind: ZoneKind; readonly radius: number };
  /**
   * self 的範圍技能：radius 公尺內的 ally（我方，含自己）或 enemy（敵人）都掛上這個效果。
   * only：只影響有這個標籤的人；impulse：立刻造成失衡和推開（經過傷害入口）；
   * rally：範圍內潰散的我方立刻加入使用者的組；taunt：敵人改打使用者
   */
  readonly area?: {
    readonly radius: number;
    readonly team: 'ally' | 'enemy';
    readonly only?: TagId;
    readonly impulse?: { readonly stagger: number; readonly shove: number };
    readonly rally?: boolean;
    readonly taunt?: boolean;
  };
  /** 效果帶來的標籤 */
  readonly grant?: readonly TagId[];
  /** 打中一次就結束（近戰） */
  readonly once?: boolean;
  /** 吸血分給另一個人：腳本名稱是 label 的我方（英雄的腳本名稱是英雄代號）在場時，分他 fraction */
  readonly share?: { readonly label: string; readonly fraction: number };
}

export const SKILL_DEFS: Readonly<Record<SkillId, SkillDef>> = {
  /** 奮戰：一段時間內攻擊、防禦和攻擊速度都提高【暫定】 */
  fury: { id: 'fury', duration: 8, cooldown: 40, target: 'self', mods: { damage: 1.3, defense: 0.15, attackSpeed: 1.35, stagger: 0.5 } },
  /** 挑戰（首席騎士，設計師在 2026-12-06 同意）：指定一名敵人，對他的傷害加倍，他也不能讓騎士失衡【暫定】 */
  challenge: { id: 'challenge', duration: 10, cooldown: 45, target: 'enemy', range: 10, mods: { damage: 2 } },
  /** 包紮（草藥婦）：走到受傷的我方身邊，停下來慢慢治療；被打斷或藥草用完就停【暫定】 */
  // ── 其他騎士（設計師在 2026-12-06 同意；SPEC §19.8）【暫定】──
  /** 守誓（斷手騎士）：10 m 內的我方 8 秒內失衡門檻 +2；這段時間隊長陣亡也不會潰散，改投靠最近的隊長 */
  oath: { id: 'oath', duration: 8, cooldown: 45, target: 'self', mods: { poise: 2 }, grant: ['sworn'], area: { radius: 10, team: 'ally' } },
  /** 聖光（潔身騎士）：6 m 內的怪物失衡並被推開 */
  radiance: { id: 'radiance', duration: 0, cooldown: 30, target: 'self', mods: {}, area: { radius: 6, team: 'enemy', only: 'monster', impulse: { stagger: 3, shove: 2 } } },
  /** 重斬（日盛騎士）：下一次近戰打中時傷害 ×1.5、失衡 +3（大多能擊倒），對大型目標再加上反大型；6 秒內沒打中就失效 */
  cleave: { id: 'cleave', duration: 6, cooldown: 20, target: 'self', mods: { damage: 1.5, stagger: 3 }, grant: ['antiLarge'], once: true },
  /** 必中（獵人騎士）：3.5 秒內射出的箭沒有散布，而且無視盾牌（大約一箭） */
  trueShot: { id: 'trueShot', duration: 3.5, cooldown: 30, target: 'self', mods: {} },
  /** 集結（老騎士）：12 m 內潰散的我方立刻加入他的組 */
  rally: { id: 'rally', duration: 0, cooldown: 40, target: 'self', mods: {}, area: { radius: 12, team: 'ally', rally: true } },
  /** 狂怒（暴烈騎士）：比奮戰更強，但受到的傷害也增加 */
  rage: { id: 'rage', duration: 8, cooldown: 40, target: 'self', mods: { damage: 1.5, attackSpeed: 1.5, damageTaken: 1.2, stagger: 1 } },
  /** 挑釁（屠夫騎士）：8 m 內的敵人 6 秒內只打他 */
  taunt: { id: 'taunt', duration: 6, cooldown: 35, target: 'self', mods: {}, area: { radius: 8, team: 'enemy', taunt: true } },
  /** 連投（林中騎士）：4 秒內投擲速度 ×3 */
  volley: { id: 'volley', duration: 4, cooldown: 30, target: 'self', mods: { attackSpeed: 3 } },
  /** 白帆（白帆之槍，設計師在 2026-12-07 提出）：比奮戰弱，但期間吸血，一半分給獵人騎士 */
  sail: { id: 'sail', duration: 8, cooldown: 40, target: 'self', mods: { damage: 1.15, defense: 0.1, attackSpeed: 1.2, lifesteal: 0.3 }, share: { label: 'hunter', fraction: 0.5 } },
  /** 漲潮（湖的化身）：指定一處地面變成積水，敵人在裡面就像陷在沼澤裡【暫定】 */
  flood: { id: 'flood', duration: 0, cooldown: 60, target: 'ground', range: 30, mods: {}, zone: { kind: 'flood', radius: 6 } },
  bandage: { id: 'bandage', duration: 0, cooldown: 0, target: 'ally', range: 40, mods: {}, heal: { perSecond: 4, pool: 200, reach: 1.2 } },
};
