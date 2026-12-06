import type { BattleView } from '../sim/battle';
import { SURFACE_RULES } from '../sim/data/surface';
import { VISION } from '../sim/data/vision';
import type { Vec2 } from '../sim/math';
import { TEXT } from './text';

/**
 * 游標地形說明的詳細程度（設計師在 2026-12-05 要求分階段，遊戲內可以切換）：
 * brief 只有視野和地形名稱，detail 加上文字描述的影響，full 再加上高度和數值。
 */
export type GroundLevel = 'off' | 'brief' | 'detail' | 'full';
export const GROUND_LEVELS: readonly GroundLevel[] = ['off', 'brief', 'detail', 'full'];

/** 數值換成百分比文字 */
const percent = (k: number): string => `${Math.round(k * 100)}%`;

/** 一項地形：名稱，以及用文字和用數值描述的影響 */
interface Feature {
  readonly name: string;
  readonly words: string;
  readonly numbers: string;
}

function features(view: BattleView, p: Vec2): Feature[] {
  const T = TEXT.ground;
  const out: Feature[] = [];
  const obstacle = view.obstacles.find((o) => p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h);
  if (obstacle) {
    const kind = obstacle.kind ?? 'rock';
    out.push({ name: T.obstacle[kind], words: T.obstacleEffect[kind], numbers: T.obstacleEffect[kind] });
  }
  const surface = view.surface.kindAt(p.x, p.y);
  if (surface === 'swamp' || surface === 'river') {
    const numbers = T.wet(percent(SURFACE_RULES.speed[surface]), String(Math.round(SURFACE_RULES.accuracyPenalty * 100)), String(SURFACE_RULES.spreadFactor));
    // 瓦礫的規則和沼澤一樣，只是名字不同
    const name = surface === 'swamp' && view.surface.lookAt(p.x, p.y)?.look === 'rubble' ? T.rubble : T.surface[surface];
    out.push({ name, words: T.wetWords, numbers });
  } else if (surface) {
    const name = surface === 'shallows' && view.surface.lookAt(p.x, p.y)?.look === 'swamp' ? T.swampShallows : T.surface[surface];
    const effect = surface === 'deep' ? T.deep : T.noEffect;
    out.push({ name, words: effect, numbers: effect });
  }
  // 同一點可能重疊好幾叢，取最濃密的一叢說明
  const plants = view.foliage.filter((f) => Math.hypot(f.x - p.x, f.y - p.y) <= f.r);
  if (plants.length > 0) {
    const thick = plants.reduce((a, b) => (b.density > a.density ? b : a));
    out.push({ name: T.foliage[thick.kind], words: T.foliageWords, numbers: T.foliageEffect((VISION.foliageCost * thick.density).toFixed(1)) });
  }
  return out;
}

/**
 * 游標所在地面的說明（SPEC §3.6～§3.8）：視野、地形和它對戰鬥的影響。
 * 數值都從資料檔讀取，所以調整資料後說明會跟著改變。level 是 off 時沒有內容。
 */
export function groundLines(view: BattleView, p: Vec2, level: GroundLevel = 'full'): string[] {
  if (level === 'off') return [];
  const T = TEXT.ground;
  const state = view.fog ? view.fog.stateAt(p.x, p.y) : null;
  const list = features(view, p);
  if (level === 'brief') {
    const names = list.length > 0 ? list.map((f) => f.name) : [T.openName];
    return [[state === null ? T.noFogShort : T.sightShort[state]!, ...names].join('・')];
  }
  const lines = [state === null ? T.noFog : T.sight[state]!];
  if (level === 'full') lines.push(T.height(view.terrain.heightAt(p.x, p.y).toFixed(1)));
  for (const f of list) lines.push(`${f.name}：${level === 'full' ? f.numbers : f.words}`);
  if (list.length === 0) lines.push(T.open);
  return lines;
}
