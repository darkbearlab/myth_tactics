import type { Vec2 } from '../math';
import type { RoutTendency } from './bands';
import type { FormationId } from './formations';
import type { Zone } from './objectives';
import type { Mission } from './squads';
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

/** 可以互動的物件。門會擋路和視線；其他物件只是記號，不擋路 */
export type ObjectKind = 'door' | 'lever' | 'chest' | 'hatch' | 'altar';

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
  /** 開場時能不能互動；之後可以用腳本開關 */
  readonly disabled?: boolean;
  /** 門的設定 */
  readonly door?: DoorSetup;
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
  /** 英雄的代號；有填時這一群的第一個人是那名英雄 */
  readonly hero?: string;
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
  | { readonly do: 'say'; readonly line: string };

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
} as const;
