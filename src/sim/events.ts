import type { Team } from './data/units';
import type { Vec3 } from './math';
import type { SkillId } from './data/skills';
import type { OnHitId } from './data/tags';
import type { DoorState } from './data/script';

/** 指令無法執行的原因 */
export type RejectReason =
  | 'noUnits'
  | 'invalid'
  | 'outOfBounds'
  | 'tooSteep'
  | 'blockedGround'
  | 'unreachable'
  | 'badTarget'
  | 'ceaseFire'
  | 'noArchers'
  /** 分組不存在、隊長已經陣亡，或選到的人不能換組 */
  | 'badBand'
  /** 選到的人都沒有技能，或技能還在冷卻 */
  | 'noSkill'
  | 'skillCooling'
  /** 指定目標的技能：沒有指定、目標不對或太遠 */
  | 'skillTarget'
  /** 物件不存在、不能互動或已經用過；門上鎖；門口有人所以關不上（SPEC §22） */
  | 'badObject'
  | 'locked'
  | 'doorBlocked';

/** 單位停下來的原因：沒有空的站位、走不到、被擋住 */
export type HaltReason = 'noSlot' | 'unreachable' | 'blocked';

/** 弓手不能射擊的原因：太近、太遠、沒有視線、彈道被擋住、可能誤傷 */
export type NoShotReason = 'tooClose' | 'outOfRange' | 'noSight' | 'blocked' | 'unsafe';

export type Outcome = 'victory' | 'defeat';

/** sim 回報的事。只帶代碼和數值，文字由介面決定。 */
export type SimEvent =
  | { readonly type: 'moveStarted'; readonly unitIds: readonly number[] }
  | { readonly type: 'moveFinished'; readonly unitIds: readonly number[] }
  | { readonly type: 'unitHalted'; readonly unitId: number; readonly reason: HaltReason }
  | { readonly type: 'commandRejected'; readonly team: Team; readonly reason: RejectReason }
  | { readonly type: 'noShot'; readonly unitId: number; readonly reason: NoShotReason }
  | { readonly type: 'shot'; readonly unitId: number; readonly projectileId: number }
  | { readonly type: 'outOfAmmo'; readonly unitId: number }
  | { readonly type: 'chargePlaced'; readonly unitId: number; readonly chargeId: number; readonly point: Vec3 }
  | { readonly type: 'explosion'; readonly sourceId: number; readonly point: Vec3; readonly radius: number }
  | { readonly type: 'miss'; readonly sourceId: number; readonly targetId: number }
  | { readonly type: 'blocked'; readonly sourceId: number; readonly targetId: number; readonly by: 'melee' | 'projectile'; readonly point: Vec3 }
  | {
      readonly type: 'damage';
      readonly sourceId: number;
      readonly targetId: number;
      readonly amount: number;
      readonly by: 'melee' | 'projectile' | 'blast' | 'burn';
      readonly friendly: boolean;
      readonly point: Vec3;
      /** 箭的發射位置；用來標示誤傷的彈道 */
      readonly origin?: Vec3;
      /** 近戰爆擊；之後的額外效果從這裡接 */
      readonly crit?: true;
    }
  | { readonly type: 'arrowLanded'; readonly projectileId: number; readonly point: Vec3; readonly velocity: Vec3 }
  | { readonly type: 'death'; readonly unitId: number }
  | { readonly type: 'reinforced'; readonly team: Team; readonly unitIds: readonly number[] }
  /** 駐軍或巡邏隊從平常狀態進入警戒；called 是 true 代表收到其他隊伍的通知 */
  | { readonly type: 'alerted'; readonly team: Team; readonly squadId: string; readonly called: boolean }
  | { readonly type: 'objectiveDone'; readonly index: number }
  | { readonly type: 'zoneTaken'; readonly index: number; readonly zone: number }
  /** 隊長陣亡，同組的人潰散（SPEC §17.4） */
  | { readonly type: 'routed'; readonly bandId: number; readonly captainId: number; readonly unitIds: readonly number[] }
  /** 潰散的人投靠其他分組，恢復可以下令 */
  | { readonly type: 'joinedBand'; readonly unitId: number; readonly bandId: number }
  /** 撲倒者開始蓄力、撲倒目標、放開目標（SPEC §4.4） */
  | { readonly type: 'pounceStarted'; readonly unitId: number; readonly targetId: number }
  | { readonly type: 'pinned'; readonly unitId: number; readonly targetId: number }
  | { readonly type: 'released'; readonly unitId: number; readonly targetId: number }
  /** 失衡（SPEC §7.6）：累積到門檻而踉蹌；單次失衡很大而倒地，facing 是倒下前面向的方向（往後倒） */
  | { readonly type: 'staggered'; readonly unitId: number; readonly sourceId: number }
  | { readonly type: 'knockedDown'; readonly unitId: number; readonly sourceId: number; readonly facing: number }
  /** 隊長使用主動技能、技能效果結束（SPEC §17.5） */
  | { readonly type: 'skillUsed'; readonly unitId: number; readonly skill: SkillId }
  | { readonly type: 'skillEnded'; readonly unitId: number; readonly skill: SkillId }
  /** 閃過一支箭（SPEC §7.8）；箭繼續飛 */
  | { readonly type: 'dodged'; readonly sourceId: number; readonly targetId: number; readonly point: Vec3 }
  /** 打中時掛上的效果（SPEC §7.8）：掛上和到期 */
  | { readonly type: 'effectApplied'; readonly unitId: number; readonly sourceId: number; readonly source: OnHitId }
  | { readonly type: 'effectEnded'; readonly unitId: number; readonly source: OnHitId }
  // ───── 關卡腳本（SPEC §22） ─────
  /** 開始互動（走到了，開始計時）、完成、被打斷 */
  | { readonly type: 'interactStarted'; readonly unitId: number; readonly object: string; readonly ticks: number }
  | { readonly type: 'interacted'; readonly unitId: number; readonly object: string }
  | { readonly type: 'interactStopped'; readonly unitId: number; readonly object: string }
  /** 門打開、關上、破掉，或上鎖、解鎖；byId 是動手的人，腳本改的是 null */
  | { readonly type: 'doorChanged'; readonly object: string; readonly change: DoorChange; readonly state: DoorState; readonly locked: boolean; readonly byId: number | null }
  /** 敵人打門 */
  | { readonly type: 'doorHit'; readonly object: string; readonly sourceId: number; readonly amount: number; readonly point: Vec3 }
  /** 次要任務揭露、完成、失敗 */
  | { readonly type: 'questChanged'; readonly quest: string; readonly state: QuestState }
  /** 腳本叫出一群人 */
  | { readonly type: 'spawned'; readonly group: string; readonly team: Team; readonly unitIds: readonly number[] }
  /** 腳本的旁白或台詞；文字由介面決定 */
  | { readonly type: 'scriptSay'; readonly line: string }
  | { readonly type: 'triggerFired'; readonly trigger: string }
  /** 腳本移除物件（障眼法的樹林消失） */
  | { readonly type: 'objectRemoved'; readonly object: string }
  /** 恢復泉之類的範圍恢復：中心是物件，unitIds 是有恢復到的人 */
  /** 有人回血（吸血、包紮、恢復泉）：amount 是實際補到的生命，補滿後多的不算 */
  | { readonly type: 'healed'; readonly unitId: number; readonly amount: number; readonly by: 'lifesteal' | 'bandage' | 'spring' }
  | { readonly type: 'areaHealed'; readonly object: string; readonly radius: number; readonly unitIds: readonly number[] }
  /** 對話開始、換到第幾句、結束；speakerId 是說話的人，旁白是 null */
  | { readonly type: 'talkStarted'; readonly talk: string }
  | { readonly type: 'talkLine'; readonly talk: string; readonly index: number; readonly line: string; readonly speakerId: number | null }
  | { readonly type: 'talkEnded'; readonly talk: string; readonly skipped: boolean }
  | { readonly type: 'battleEnded'; readonly outcome: Outcome };

/** 門的變化 */
export type DoorChange = 'opened' | 'closed' | 'broken' | 'locked' | 'unlocked';

/** 次要任務的狀態：還沒揭露、進行中、完成、失敗 */
export type QuestState = 'hidden' | 'active' | 'done' | 'failed';
