/**
 * 隊長的主動技能（設計師在 2026-12-05 要求；SPEC §17.5）。每名隊長裝一招，按 F 使用。
 * 技能只是一筆資料：持續時間、冷卻時間和它帶來的數值變化。之後要加招式或換招式，改這裡和分組資料就好。
 */
export type SkillId = 'fury';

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
  /** 目前只有強化自己；之後的招式可以加上 band（整組）等範圍 */
  readonly target: 'self';
  readonly mods: StatMods;
}

export const SKILL_DEFS: Readonly<Record<SkillId, SkillDef>> = {
  /** 奮戰：一段時間內攻擊、防禦和攻擊速度都提高【暫定】 */
  fury: { id: 'fury', duration: 8, cooldown: 40, target: 'self', mods: { damage: 1.3, defense: 0.15, attackSpeed: 1.35 } },
};
