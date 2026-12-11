import type { HeroLook } from './figures/heroKits';
import type { ModelId } from './figures/meshFigure';
import type { Object3D } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { UnitView } from '../sim/unit';
import type { SimEvent } from '../sim/events';
import { FigureLayer } from './figures/figureLayer';
import type { BloodSink } from './fx/gore';

/**
 * 所有單位都畫成方塊人（figures/）。隊長頭上原本的倒三角已拿掉（設計師在 2026-12-06 要求），
 * 改成腳下分組顏色的圈，由 SceneView 的地面標記畫。
 */
export class UnitsLayer {
  readonly objects: readonly Object3D[];
  /** 被建築擋住時的剪影；不投影子 */
  readonly silhouette: Object3D;
  private readonly figures: FigureLayer;

  /** everyone 要包含陣亡和還沒進場的人，順序不會改變；sink 接收斷口和殘肢噴出的血 */
  constructor(everyone: readonly UnitView[], sink: BloodSink | null = null, looks: ReadonlyMap<number, HeroLook> = new Map(), skins: ReadonlyMap<number, ModelId> = new Map()) {
    this.figures = new FigureLayer(everyone, everyone.map((_, i) => i), sink, looks, skins);
    this.objects = [this.figures.mesh, this.figures.models];
    this.silhouette = this.figures.silhouette;
  }

  /** 被打中、盾擋下的事件，給方塊人做反應動作 */
  onEvents(events: readonly SimEvent[]): void {
    this.figures.onEvents(events);
  }

  /**
   * visible 是 false 的人不畫（戰爭迷霧中的敵人）；陣亡的人照樣畫。
   * seconds 是這一幀經過的戰鬥秒數（暫停時是 0），用來播放方塊人的動作
   */
  update(everyone: readonly UnitView[], terrain: TerrainQuery, alpha: number, visible: (id: number) => boolean = () => true, seconds = 0): void {
    this.figures.update(everyone, terrain, alpha, visible, seconds);
  }
}
