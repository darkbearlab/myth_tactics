import type { Vec2 } from '../math';
import type { RoutTendency } from './bands';
import type { FormationId } from './formations';
import type { Zone } from './objectives';
import type { Mission } from './squads';
import type { TagId } from './tags';
import type { Team, UnitKind } from './units';

/**
 * 關卡腳本（設計師在 2026-12-07 要求，SPEC §22）：次要任務、可以互動的物件、門、
 * 腳本生成的單位，以及「發生什麼事 → 做什麼」的觸發器。全部是資料，由 sim 依固定順序執行。
 * 顯示文字（任務名稱、旁白）放在介面層，這裡只放代號。
 */
export interface LevelScript {
  readonly objects?: readonly ObjectDef[];
  readonly quests?: readonly QuestDef[];
  readonly spawns?: readonly SpawnDef[];
  readonly triggers?: readonly TriggerDef[];
  /** 對話（SPEC §22.10） */
  readonly talks?: readonly TalkDef[];
}

/** 篩選是誰：沒有填的條件不限制；隊伍沒有填時是我方 */
export interface Who {
  readonly team?: Team;
  readonly kinds?: readonly UnitKind[];
  /** 腳本名稱：英雄的代號，或生成時取的名字 */
  readonly labels?: readonly string[];
  /** true 只算隊長，false 只算非隊長 */
  readonly captain?: boolean;
}

/**
 * 可以互動的物件。門會擋路和視線；其他物件只是記號，不擋路。
 * stone 符石、spring 恢復泉（SPEC §22.11）；thicket 是障眼法的樹林：擋路和視線、不能互動，用腳本移除（SPEC §22.12）。
 */
export type ObjectKind = 'door' | 'lever' | 'chest' | 'hatch' | 'altar' | 'stone' | 'spring' | 'thicket';

export interface ObjectDef {
  readonly id: string;
  readonly kind: ObjectKind;
  /** 中心位置 */
  readonly pos: Vec2;
  /** 東西向和南北向的長度；門是門板的範圍 */
  readonly w: number;
  readonly h: number;
  /** 比地面高多少（公尺） */
  readonly height: number;
  /** 互動要花幾秒 */
  readonly seconds: number;
  /** 只能互動一次（拉桿、箱子）；門不看這一項 */
  readonly once?: boolean;
  /** 使用次數：用一次少一次，用完就不能互動；可以隨時間恢復（SPEC §22.11）。有填時不看 once */
  readonly charges?: ChargeSetup;
  /** 開場時能不能互動；之後可以用腳本開關 */
  readonly disabled?: boolean;
  /** 門的設定 */
  readonly door?: DoorSetup;
}

export interface ChargeSetup {
  /** 最多幾次 */
  readonly max: number;
  /** 開場時有幾次；沒有填時是最多 */
  readonly start?: number;
  /** 每過幾秒恢復一次；沒有填時不會恢復 */
  readonly regenSeconds?: number;
}

export interface DoorSetup {
  /** 開場時是開的 */
  readonly open?: boolean;
  /** 上鎖：玩家打不開，只能用腳本開；敵人一樣可以打破 */
  readonly locked?: boolean;
  /** 耐久；打到 0 就破掉，之後一直是開的 */
  readonly hp: number;
}

/** 次要任務：不影響勝負，完成時給獎勵，並可以觸發腳本 */
export interface QuestDef {
  readonly id: string;
  /** 開場時不顯示，要用腳本揭露 */
  readonly hidden?: boolean;
  /** 戰役結算時的獎勵（設計師在 2026-12-07 選了「完成給金錢」） */
  readonly gold: number;
  /** 條件成立時自動完成；沒有時只能用腳本完成 */
  readonly when?: Condition;
}

/** 分組的指定方式：隊長的腳本名稱，或組號 */
export type BandRef = { readonly captain: string } | { readonly band: number };

/**
 * 腳本生成的一群人。開戰時就建立好，但先不進場，等腳本叫出來。
 * 我方的人可以直接加入某一組；英雄自己帶一組（隊長）或自己一組（同行者），由介面層依英雄資料建立。
 */
export interface SpawnDef {
  readonly id: string;
  readonly team: Team;
  readonly kinds?: Readonly<Partial<Record<UnitKind, number>>>;
  /**
   * 英雄的代號；有填時這一群的第一個人是那名英雄。
   * 敵方也可以是英雄（騎士還沒恢復理智時，SPEC §25）：用英雄的數值和外觀，不帶分組。
   */
  readonly hero?: string;
  /** 只借英雄的外觀（例如日盛騎士前幾次輪迴的屍體，SPEC §25）；數值仍是 kinds 的兵種 */
  readonly look?: string;
  /** 畫面用的模型代號（劇情的敵人，例如馬克國王、日盛騎士的屍體，SPEC §10.4）；只給畫面用 */
  readonly skin?: string;
  /** 進場時的生命比例（0～1），例如重傷的騎士 */
  readonly hp?: number;
  /** 敵方：最大生命乘上幾倍（首領、巨獸）【暫定】 */
  readonly toughness?: number;
  /** 這群人的腳本名稱；英雄沒有填時用英雄代號 */
  readonly label?: string;
  readonly at: Vec2;
  readonly facing: number;
  /** 敵人的任務；沒有填時直接進攻 */
  readonly mission?: Mission;
  readonly formation?: FormationId;
  /** 我方：進場時就加入的分組 */
  readonly band?: BandRef;
  /** 我方：潰散傾向，沒有填時是投靠 */
  readonly rout?: RoutTendency;
  /** 額外加上的標籤（例如護送的平民，SPEC §24） */
  readonly tags?: readonly TagId[];
}

/** 觸發條件 */
export type Condition =
  /** 開場第一拍 */
  | { readonly on: 'start' }
  /** 開戰後經過幾秒 */
  | { readonly on: 'time'; readonly seconds: number }
  /** 符合 who 的人進入區域；count 是至少幾人（預設 1） */
  | { readonly on: 'enter'; readonly area: Zone; readonly who?: Who; readonly count?: number }
  /** 符合 who 的人完成和物件的互動 */
  | { readonly on: 'interact'; readonly object: string; readonly who?: Who }
  /** 門變成這個狀態 */
  | { readonly on: 'door'; readonly object: string; readonly state: DoorState }
  | { readonly on: 'quest'; readonly quest: string; readonly state: 'done' | 'failed' }
  /** 主要目標完成 */
  | { readonly on: 'objective'; readonly index: number }
  /** 這群人（腳本生成的或敵軍小隊）進場後全部倒下 */
  | { readonly on: 'defeated'; readonly group: string }
  /** 另一個觸發器已經觸發 */
  | { readonly on: 'fired'; readonly trigger: string }
  /** 這段對話已經結束 */
  | { readonly on: 'talked'; readonly talk: string }
  /** 符合 who 的人（在場的）有人生命低於最大生命的 below（0～1） */
  | { readonly on: 'hurt'; readonly who?: Who; readonly below: number }
  /** 開戰後每過幾秒成立一拍（第 0 秒不算）；配合 repeat 做定時的事 */
  | { readonly on: 'every'; readonly seconds: number }
  /** 其中一個成立、全部成立 */
  | { readonly on: 'any'; readonly of: readonly Condition[] }
  | { readonly on: 'all'; readonly of: readonly Condition[] };

export type DoorState = 'open' | 'closed' | 'broken';

/** 觸發後要做的事，依順序執行 */
export type Action =
  /** 叫出一群腳本生成的人 */
  | { readonly do: 'spawn'; readonly group: string }
  /** 把一群人（或有這個腳本名稱的人）加入某一組 */
  | { readonly do: 'joinBand'; readonly group: string; readonly band: BandRef }
  | { readonly do: 'door'; readonly object: string; readonly set: 'open' | 'close' | 'lock' | 'unlock' }
  /** 物件能不能互動 */
  | { readonly do: 'enable'; readonly object: string; readonly on: boolean }
  | { readonly do: 'quest'; readonly quest: string; readonly set: 'reveal' | 'done' | 'fail' }
  /** 顯示一句旁白或台詞；文字在介面層 */
  | { readonly do: 'say'; readonly line: string }
  /** 把物件從戰場上移除（障眼法的樹林消失）；擋住的路會打開 */
  | { readonly do: 'remove'; readonly object: string }
  /** 以物件為中心，範圍內符合 who 的人恢復生命（最大生命的比例） */
  | { readonly do: 'heal'; readonly object: string; readonly radius: number; readonly fraction: number; readonly who?: Who }
  /** 開始一段對話：世界暫停，只有演員會動（SPEC §22.10） */
  | { readonly do: 'talk'; readonly talk: string }
  /** 完成「腳本目標」（ObjectiveDef 的 script） */
  | { readonly do: 'objective'; readonly id: string };

/**
 * 一段對話（SPEC §22.10）。進行中世界暫停：時間不走、沒有戰鬥和 AI，玩家不能下令；
 * 只有台詞裡指定的演員可以走動。玩家按鍵換下一句，也可以整段跳過。
 */
export interface TalkDef {
  readonly id: string;
  readonly lines: readonly TalkLine[];
}

export interface TalkLine {
  /** 說話的人：腳本名稱（英雄代號或生成群的名稱），或我方的兵種（例如 archer）；沒有填時是旁白 */
  readonly speaker?: string;
  /** 台詞代碼；文字在介面層 */
  readonly line: string;
  /** 這句開始時，演員走到指定位置（直線走，被擋住就停下） */
  readonly moves?: readonly { readonly actor: string; readonly to: Vec2 }[];
}

export interface TriggerDef {
  readonly id: string;
  readonly when: Condition;
  readonly do: readonly Action[];
  /** 可以重複觸發；進入區域的條件是每有新的人進去就觸發一次 */
  readonly repeat?: boolean;
  /** 條件成立後過幾秒才執行動作；「已經觸發」的條件也從執行時算起 */
  readonly delay?: number;
}

/** 放進戰場的生成群：已經分配好單位編號 */
export interface SpawnSetup extends SpawnDef {
  readonly unitIds: readonly number[];
}

/** 放進戰場的腳本 */
export interface ScriptSetup {
  readonly objects?: readonly ObjectDef[];
  readonly quests?: readonly QuestDef[];
  readonly spawns?: readonly SpawnSetup[];
  readonly triggers?: readonly TriggerDef[];
  readonly talks?: readonly TalkDef[];
}

/** 互動和打門的規則（SPEC §22）。全部是【暫定】佔位值。 */
export const SCRIPT_RULES = {
  /** 身體邊緣離物件這麼近就能開始互動（公尺） */
  reach: 0.7,
  /** 走去互動時，站在離物件邊緣多遠的地方（公尺，從身體邊緣算） */
  standGap: 0.3,
  /** 找不到可以站的位置時，往外找多遠（公尺） */
  standSearch: 3,
  /** 敵人找擋路的門時，最遠看多遠（公尺） */
  doorSearch: 45,
  /** 對話中演員走路的速度是平常的幾倍 */
  talkWalk: 0.6,
} as const;
