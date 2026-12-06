/**
 * 隊長的主動技能（設計師在 2026-12-05 要求；SPEC §17.5）。每名隊長裝一招，按 F 使用。
 * 技能只是一筆資料：持續時間、冷卻時間和它帶來的數值變化。之後要加招式或換招式，改這裡和分組資料就好。
 */
export type SkillId = 'fury' | 'challenge' | 'bandage';

/**
 * 效果對數值的影響；沒寫的項目不變。
 * damage：造成的傷害乘上這個倍數；defense：近戰防禦加上這個值；attackSpeed：準備和恢復的時間除以這個倍數
 */
export interface StatMods {
  readonly damage?: number;
  readonly defense?: number;
  readonly attackSpeed?: number;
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
  readonly target: 'self' | 'enemy' | 'ally';
  readonly range?: number;
  /** enemy：效果只對那名敵人有效，而且他不能讓使用者失衡 */
  readonly mods: StatMods;
  /** ally：治療。每秒治療多少、每場一共能治療多少（用完就不能再治）、離目標多近才開始治療 */
  readonly heal?: { readonly perSecond: number; readonly pool: number; readonly reach: number };
}

export const SKILL_DEFS: Readonly<Record<SkillId, SkillDef>> = {
  /** 奮戰：一段時間內攻擊、防禦和攻擊速度都提高【暫定】 */
  fury: { id: 'fury', duration: 8, cooldown: 40, target: 'self', mods: { damage: 1.3, defense: 0.15, attackSpeed: 1.35 } },
  /** 挑戰（首席騎士，設計師在 2026-12-06 同意）：指定一名敵人，對他的傷害加倍，他也不能讓騎士失衡【暫定】 */
  challenge: { id: 'challenge', duration: 10, cooldown: 45, target: 'enemy', range: 10, mods: { damage: 2 } },
  /** 包紮（草藥婦）：走到受傷的我方身邊，停下來慢慢治療；被打斷或藥草用完就停【暫定】 */
  bandage: { id: 'bandage', duration: 0, cooldown: 0, target: 'ally', range: 40, mods: {}, heal: { perSecond: 4, pool: 200, reach: 1.2 } },
};
