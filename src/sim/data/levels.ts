import type { LevelId, LevelLayout } from './levelLayouts';
import { BAND_TRIAL_LAYOUT, CAPITAL_LAYOUT, DARK_VIEW, LAYOUTS, OPEN_VIEW, SCRIPT_SAMPLE_LAYOUT, TOWN_SAMPLE_LAYOUT, WOOD_LAYOUT } from './levelLayouts';
import level1 from './maps/level-1.json';
import level2 from './maps/level-2.json';
import level3 from './maps/level-3.json';
import level4 from './maps/level-4.json';
import level5 from './maps/level-5.json';
import bandTrial from './maps/band-trial.json';
import townSample from './maps/town-sample.json';
import capital from './maps/capital.json';
import scriptSample from './maps/script-sample.json';
import wood from './maps/wood.json';

export type { LevelId } from './levelLayouts';

export interface LevelDef extends LevelLayout {
  /** 地圖資料，使用前要經過 parseMap 檢查；由 npm run map:levels 產生 */
  readonly map: unknown;
}

const MAPS: Readonly<Record<LevelId, unknown>> = {
  outposts: level1,
  valley: level2,
  heights: level3,
  broken: level4,
  longPass: level5,
};

/** 五個接續關卡；顯示名稱和說明放在 src/ui/text.ts */
export const LEVELS: readonly LevelDef[] = LAYOUTS.map((layout) => ({ ...layout, map: MAPS[layout.id] }));

/** 分組試驗（SPEC §17），不屬於戰役；地圖是第 1 關的地形加上村落和樹林（npm run map:trial） */
export const BAND_TRIAL: LevelDef = { ...BAND_TRIAL_LAYOUT, map: bandTrial };

/** 同一張地圖的全黑版本：沒去過的地方完全看不到，鏡頭也比較近（SPEC §3.6） */
export const BAND_TRIAL_DARK: LevelDef = { ...BAND_TRIAL, view: DARK_VIEW };

/** 城鎮建築的樣品（SPEC §3.9，npm run map:town） */
export const TOWN_SAMPLE: LevelDef = { ...TOWN_SAMPLE_LAYOUT, map: townSample };

/** 第一關：舊王都（SPEC §21，npm run map:capital） */
export const CAPITAL: LevelDef = { ...CAPITAL_LAYOUT, map: capital, view: OPEN_VIEW };

/** 腳本樣品（SPEC §22，npm run map:script） */
export const SCRIPT_SAMPLE: LevelDef = { ...SCRIPT_SAMPLE_LAYOUT, map: scriptSample, view: OPEN_VIEW };

/** 地城樣品「林中迷路」（SPEC §22.13，npm run map:wood）：沒去過的地方全黑 */
export const WOOD_SAMPLE: LevelDef = { ...WOOD_LAYOUT, map: wood, view: DARK_VIEW };
