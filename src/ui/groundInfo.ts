import type { BattleView } from '../sim/battle';
import { SURFACE_RULES } from '../sim/data/surface';
import { VISION } from '../sim/data/vision';
import type { Vec2 } from '../sim/math';
import { TEXT } from './text';

/** 數值換成百分比文字 */
const percent = (k: number): string => `${Math.round(k * 100)}%`;

/**
 * 游標所在地面的說明（SPEC §3.6～§3.8）：視野、地形和它對戰鬥的影響。
 * 數值都從資料檔讀取，所以調整資料後說明會跟著改變。
 */
export function groundLines(view: BattleView, p: Vec2): string[] {
  const T = TEXT.ground;
  const lines: string[] = [];
  lines.push(view.fog ? T.sight[view.fog.stateAt(p.x, p.y)]! : T.noFog);
  lines.push(T.height(view.terrain.heightAt(p.x, p.y).toFixed(1)));

  const obstacle = view.obstacles.find((o) => p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h);
  if (obstacle) {
    const kind = obstacle.kind ?? 'rock';
    lines.push(`${T.obstacle[kind]}：${T.obstacleEffect[kind]}`);
  }

  const surface = view.surface.kindAt(p.x, p.y);
  const look = view.surface.lookAt(p.x, p.y)?.look;
  if (surface === 'swamp' || surface === 'river') {
    lines.push(
      `${T.surface[surface]}：${T.wet(
        percent(SURFACE_RULES.speed[surface]),
        String(Math.round(SURFACE_RULES.accuracyPenalty * 100)),
        String(SURFACE_RULES.spreadFactor),
      )}`,
    );
  } else if (surface === 'shallows') {
    lines.push(`${look === 'swamp' ? T.swampShallows : T.surface.shallows}：${T.noEffect}`);
  } else if (surface) {
    lines.push(`${T.surface[surface]}：${surface === 'deep' ? T.deep : T.noEffect}`);
  }

  // 同一點可能重疊好幾叢，取最濃密的一叢說明
  const plants = view.foliage.filter((f) => Math.hypot(f.x - p.x, f.y - p.y) <= f.r);
  if (plants.length > 0) {
    const thick = plants.reduce((a, b) => (b.density > a.density ? b : a));
    lines.push(`${T.foliage[thick.kind]}：${T.foliageEffect((VISION.foliageCost * thick.density).toFixed(1))}`);
  }
  if (!obstacle && !surface && plants.length === 0) lines.push(T.open);
  return lines;
}
