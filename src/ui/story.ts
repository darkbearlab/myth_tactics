/**
 * 戰役骨架的世界地圖和過場旁白（SPEC §16 世界觀草案、§18）。全部是【暫定】。
 * 旁白的「我」是騎士身邊一名不知名的隨從。地名和人名正式命名前都用代稱。
 * 座標是地圖格子：x 往右 0～100，y 往下 0～70。
 */

export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/** 陸地輪廓（順時針） */
export const LAND: readonly MapPoint[] = [
  { x: 30, y: 4 }, { x: 46, y: 2 }, { x: 58, y: 7 }, { x: 66, y: 5 }, { x: 74, y: 11 }, { x: 72, y: 20 }, { x: 80, y: 27 },
  { x: 78, y: 37 }, { x: 86, y: 45 }, { x: 84, y: 56 }, { x: 72, y: 60 }, { x: 64, y: 66 }, { x: 50, y: 63 }, { x: 40, y: 67 },
  { x: 28, y: 62 }, { x: 22, y: 54 }, { x: 26, y: 46 }, { x: 18, y: 38 }, { x: 22, y: 28 }, { x: 16, y: 18 }, { x: 22, y: 9 },
];

/** 北方的湖 */
export const LAKE: readonly MapPoint[] = [
  { x: 36, y: 14 }, { x: 42, y: 11 }, { x: 48, y: 13 }, { x: 47, y: 19 }, { x: 40, y: 21 }, { x: 35, y: 18 },
];

/** 樹林（只畫成深色的斑塊） */
export const FORESTS: readonly { readonly at: MapPoint; readonly r: number }[] = [
  { at: { x: 56, y: 28 }, r: 7 },
  { at: { x: 50, y: 33 }, r: 5 },
  { at: { x: 30, y: 36 }, r: 6 },
];

export type PlaceId = 'landing' | 'capital' | 'village' | 'convent' | 'woods' | 'lake';

export const PLACES: Readonly<Record<PlaceId, { readonly at: MapPoint; readonly name: string }>> = {
  landing: { at: { x: 78, y: 55 }, name: '登陸的海灣' },
  capital: { at: { x: 56, y: 47 }, name: '王都' },
  village: { at: { x: 66, y: 46 }, name: '燒毀的村子' },
  convent: { at: { x: 72, y: 32 }, name: '修道院' },
  woods: { at: { x: 55, y: 30 }, name: '北方的林子' },
  lake: { at: { x: 41, y: 16 }, name: '湖' },
};

export interface InterludeDef {
  readonly title: string;
  /** 這次要走的路線（依序經過的地點） */
  readonly route: readonly PlaceId[];
  /** 第一人稱旁白，一行一行出現 */
  readonly lines: readonly string[];
}

/** 第 i 段在第 i 場之前播放；最後一段是尾聲。數量是場數加一。 */
export const INTERLUDES: readonly InterludeDef[] = [
  {
    title: '歸來',
    route: ['landing', 'capital'],
    lines: [
      '船在灰色的清晨靠岸。岸上沒有人來迎接，只有煙。',
      '主人站在船頭看了很久。他離開這片土地太久了，久到這裡已經不認得他。',
      '往內陸走了兩天，我們看見了王都的城牆。城堡那邊在冒煙。',
      '城門沒有關。',
    ],
  },
  {
    title: '道別',
    route: ['capital', 'convent'],
    lines: [
      '我們從北門出城時，主人沒有回頭。',
      '城裡沒有一個活人。王后也不在。有人說，她去了東邊的修道院。',
      '主人去修道院見她。我在牆外等了一整夜，沒有聽見任何聲音。',
      '他出來時，手裡多了一樣東西，用布包著。他說，這能證明我們仍是王的人。',
      '修道院南邊的村子派人來求救。他們說，夜裡那裡的死人會站起來。',
    ],
  },
  {
    title: '林子',
    route: ['convent', 'village', 'woods'],
    lines: [
      '村子守住了。活下來的村民不肯靠近我們，好像我們才是帶來災禍的人。',
      '往北的林子已經沒有人走了。我們今晚就要穿過去。',
    ],
  },
  {
    title: '湖的方向',
    route: ['woods', 'lake'],
    lines: [
      '林子裡的東西退了。不是被我們打退的，像是別的地方有什麼把它們叫走了。',
      '主人望著北方，那是湖的方向。',
      '路還很長。',
    ],
  },
];
