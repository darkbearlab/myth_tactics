/**
 * 地圖設計的通道寬度規定（SPEC §3.10，設計師在 2026-12-06 同意，同日放寬）。單位是公尺，數字【暫定】。
 * - road：主街、廣場出入口；橫隊展得開，兩組可以錯身。
 * - lane：小巷；縱隊走得過，兩個人可以並排打。
 * - gap：刻意設計的窄縫，要在 SPEC 標出來。
 * 任兩個障礙物之間（和障礙物到地圖邊緣）不是貼在一起，就是至少隔 gap，不留卡人的細縫。
 */
export const PASSAGE = { road: 8, lane: 5, gap: 3 } as const;
export type PassageKind = keyof typeof PASSAGE;
