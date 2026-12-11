import type { Campaign } from '../roster/roster';
import { PAINT_SCALE_IDS } from '../view/viewConfig';
import type { PaintChoice, PaintScaleId } from '../view/viewConfig';
import { isOutdated, newCampaign, parseCampaign } from '../roster/roster';
import type { Warband } from '../roster/warband';
import { parseWarband } from '../roster/warband';
import type { Quality } from '../view/viewConfig';
import { QUALITIES } from '../view/viewConfig';

const KEY = 'tactics-prototype.campaign';

/** ok：讀到存檔；new：還沒有存檔；outdated：舊版規則的存檔；broken：內容有問題；unavailable：瀏覽器不能存檔 */
export type SaveStatus = 'ok' | 'new' | 'outdated' | 'broken' | 'unavailable';

/** 可以換成測試用的儲存空間 */
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * 關卡之間的戰役存檔，只存在這個瀏覽器。
 * 內容有問題或來自舊版規則時不會讀取，也不會立刻覆寫；玩家下次更新進度時才會取代。
 */
export class CampaignSave {
  status: SaveStatus = 'new';
  campaign: Campaign;

  constructor(
    private readonly store: Store | null,
    levelCount: number,
  ) {
    this.campaign = this.load(levelCount) ?? newCampaign();
  }

  private load(levelCount: number): Campaign | null {
    if (!this.store) {
      this.status = 'unavailable';
      return null;
    }
    let raw: string | null;
    try {
      raw = this.store.getItem(KEY);
    } catch {
      this.status = 'unavailable';
      return null;
    }
    if (raw === null) return null;
    try {
      const json: unknown = JSON.parse(raw);
      const parsed = parseCampaign(json, levelCount);
      this.status = parsed ? 'ok' : isOutdated(json) ? 'outdated' : 'broken';
      return parsed;
    } catch {
      this.status = 'broken';
      return null;
    }
  }

  /** 更新進度；無法存檔時，這次遊玩仍會保留 */
  update(campaign: Campaign): void {
    this.campaign = campaign;
    if (!this.store) return;
    try {
      this.store.setItem(KEY, JSON.stringify(campaign));
      this.status = 'ok';
    } catch {
      this.status = 'unavailable';
    }
  }
}

/** 有些瀏覽器設定會在讀取 localStorage 時直接出錯 */
export function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const WARBAND_KEY = 'tactics-prototype.warband';
/** 測試陣容（SPEC §24.2）：和戰役同一種資料，存在另一個位置 */
export const LINEUP_KEY = 'tactics-prototype.lineup';

/** 戰役骨架的存檔（SPEC §18.5），和舊戰役分開。none：還沒開始；broken：內容有問題，不讀取 */
export type WarbandStatus = 'ok' | 'none' | 'broken' | 'unavailable';

export class WarbandSave {
  status: WarbandStatus = 'none';
  warband: Warband | null = null;

  constructor(
    private readonly store: Store | null,
    private readonly key = WARBAND_KEY,
  ) {
    if (!store) {
      this.status = 'unavailable';
      return;
    }
    try {
      const raw = store.getItem(key);
      if (raw === null) return;
      this.warband = parseWarband(JSON.parse(raw));
      this.status = this.warband ? 'ok' : 'broken';
    } catch {
      this.status = 'broken';
    }
  }

  update(warband: Warband): void {
    this.warband = warband;
    if (!this.store) return;
    try {
      this.store.setItem(this.key, JSON.stringify(warband));
      this.status = 'ok';
    } catch {
      this.status = 'unavailable';
    }
  }
}

const QUALITY_KEY = 'tactics-prototype.quality';
const SOLDIER_BARS_KEY = 'tactics-prototype.soldierBars';
const PAINT_KEY = 'tactics-prototype.paint';
const UNIT_BLOCKS_KEY = 'tactics-prototype.unitBlocks';
// 改成預設開啟時換了鍵（設計師在 2026-12-11 要求），以前存的「關閉」不沿用
const MESH_FIGURES_KEY = 'tactics-prototype.meshFigures.v2';

/** 模型人物（SPEC §10.4）；沒有存過是開啟 */
export function loadMeshFigures(store: Store | null): boolean {
  try {
    return store?.getItem(MESH_FIGURES_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveMeshFigures(store: Store | null, on: boolean): void {
  try {
    store?.setItem(MESH_FIGURES_KEY, on ? 'on' : 'off');
  } catch {
    // 無法寫入時只是不記住
  }
}

/** 人物色塊（樣品，SPEC §10.3）；沒有存過是關閉 */
export function loadUnitBlocks(store: Store | null): boolean {
  try {
    return store?.getItem(UNIT_BLOCKS_KEY) === 'on';
  } catch {
    return false;
  }
}

export function saveUnitBlocks(store: Store | null, on: boolean): void {
  try {
    store?.setItem(UNIT_BLOCKS_KEY, on ? 'on' : 'off');
  } catch {
    // 無法寫入時只是不記住
  }
}

/** 小兵也顯示動作條（SPEC §7.6）；沒有存過是關閉 */
export function loadSoldierBars(store: Store | null): boolean {
  try {
    return store?.getItem(SOLDIER_BARS_KEY) === 'on';
  } catch {
    return false;
  }
}

export function saveSoldierBars(store: Store | null, on: boolean): void {
  try {
    store?.setItem(SOLDIER_BARS_KEY, on ? 'on' : 'off');
  } catch {
    // 無法寫入時只是不記住
  }
}

/** 厚塗濾鏡（SPEC §10.2）：關閉或用哪一種解析度開啟；沒有存過是關閉，之前幾種試驗風格的舊設定也當成關閉 */
export function loadPaint(store: Store | null): PaintChoice {
  try {
    const value = store?.getItem(PAINT_KEY) ?? '';
    return (PAINT_SCALE_IDS as readonly string[]).includes(value) ? (value as PaintScaleId) : 'off';
  } catch {
    return 'off';
  }
}

export function savePaint(store: Store | null, choice: PaintChoice): void {
  try {
    store?.setItem(PAINT_KEY, choice);
  } catch {
    // 無法寫入時只是不記住
  }
}

/** 畫質設定；沒有存過或內容不對時是 null */
export function loadQuality(store: Store | null): Quality | null {
  try {
    const v = store?.getItem(QUALITY_KEY);
    return QUALITIES.find((q) => q === v) ?? null;
  } catch {
    return null;
  }
}

export function saveQuality(store: Store | null, quality: Quality): void {
  try {
    store?.setItem(QUALITY_KEY, quality);
  } catch {
    // 無法寫入時只是不記住，不影響遊戲
  }
}
