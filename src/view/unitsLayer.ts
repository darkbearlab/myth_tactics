import type { HeroLook } from './figures/heroKits';
import { ConeGeometry, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from 'three';
import type { Object3D } from 'three';
import type { TerrainQuery } from '../sim/terrain/heightfield';
import type { UnitView } from '../sim/unit';
import type { SimEvent } from '../sim/events';
import { toThree } from './coords';
import { FigureLayer } from './figures/figureLayer';
import type { BloodSink } from './fx/gore';
import { CAPTAIN_FIGURE_SCALE } from './figures/figureSpec';
import { unitPose } from './unitPose';
import { COLORS } from './viewConfig';

const HIDDEN = new Matrix4().makeScale(0, 0, 0);

/** 隊長頭上的倒三角標記：大小和離頭頂的高度（公尺） */
const CREST = { radius: 0.42, height: 0.7, lift: 0.75 } as const;

/** 所有單位都畫成方塊人（figures/），另外畫隊長頭上的標記 */
export class UnitsLayer {
  readonly objects: readonly Object3D[];
  /** 隊長頭上的標記；captains 是 everyone 裡的位置 */
  private readonly crest: InstancedMesh;
  private readonly figures: FigureLayer;
  private readonly captains: readonly number[];
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();

  /** everyone 要包含陣亡和還沒進場的人，順序不會改變；sink 接收斷口和殘肢噴出的血 */
  constructor(everyone: readonly UnitView[], sink: BloodSink | null = null, looks: ReadonlyMap<number, HeroLook> = new Map()) {
    this.figures = new FigureLayer(everyone, everyone.map((_, i) => i), sink, looks);
    this.captains = everyone.flatMap((u, i) => (u.captain ? [i] : []));
    const cone = new ConeGeometry(CREST.radius, CREST.height, 4).rotateX(Math.PI);
    this.crest = new InstancedMesh(cone, new MeshLambertMaterial({ color: COLORS.captain }), Math.max(1, this.captains.length));
    // 單位分散在整張地圖上，不值得每幀重算整體範圍
    this.crest.frustumCulled = false;
    if (this.captains.length === 0) this.crest.setMatrixAt(0, HIDDEN);
    this.objects = [this.figures.mesh, this.crest];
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
    this.captains.forEach((i, k) => {
      const u = everyone[i]!;
      if (u.status !== 'active') {
        this.crest.setMatrixAt(k, HIDDEN);
        return;
      }
      const pose = unitPose(u, terrain, alpha);
      toThree(pose.foot, this.position);
      this.position.y += u.def.bodyHeight * CAPTAIN_FIGURE_SCALE + CREST.lift;
      this.crest.setMatrixAt(k, this.matrix.makeTranslation(this.position.x, this.position.y, this.position.z));
    });
    this.crest.instanceMatrix.needsUpdate = true;
  }
}
