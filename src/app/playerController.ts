import type { ScreenBox, ScreenPoint } from '../input/controls';
import type { KeyAction } from '../input/keys';
import { orderFromDrag } from '../input/orderDrag';
import type { ScreenUnit } from '../input/screenPick';
import { unitAt, unitsInBox } from '../input/screenPick';
import { Selection } from '../input/selection';
import type { BattleView, MovePreview } from '../sim/battle';
import type { Command, MoveCommand } from '../sim/commands';
import type { FormationId } from '../sim/data/formations';
import { RANK_ORDER } from '../sim/data/units';
import type { Vec2 } from '../sim/math';
import type { TerrainHit } from '../sim/terrain/heightfield';
import type { FireMode, UnitView } from '../sim/unit';
import type { FireState, Hud, OrderButton } from '../ui/hud';
import { TEXT } from '../ui/text';
import type { FrameMarks, SceneView, ShotMark } from '../view/sceneView';

/** 玩家控制器需要的戰鬥資料；只能透過 send 下令 */
export interface ControlledBattle {
  readonly view: BattleView;
  /** 自動進行的測試場景不能下令 */
  readonly locked: boolean;
  send(cmd: Command): void;
}

const FORMATION_KEYS: Partial<Record<KeyAction, FormationId>> = { line: 'line', loose: 'loose', column: 'column' };
const NEXT_MODE: Readonly<Record<FireMode, FireMode>> = { auto: 'direct', direct: 'lob', lob: 'auto' };
/** 最多替幾名弓手顯示彈道 */
const MAX_SHOT_PREVIEWS = 5;

/** 選取、編隊、下令和預覽。所有操作都轉成 Command，不直接改變戰鬥。 */
export class PlayerController {
  private readonly selection = new Selection();
  private formation: FormationId = 'line';
  private attackMoveArmed = false;
  /** 右鍵按下時的地面位置，以及拖曳時最後一次指到的地面 */
  private orderStart: Vec2 | null = null;
  private orderEnd: Vec2 | null = null;
  private hover: TerrainHit | null = null;
  private hoverEnemy: number | null = null;
  private alpha = 0;

  constructor(
    private readonly scene: SceneView,
    private readonly hud: Hud,
    private readonly battle: () => ControlledBattle,
  ) {}

  private get view(): BattleView {
    return this.battle().view;
  }

  /** 換場景時清除選取、編隊和還沒完成的操作 */
  reset(): void {
    this.selection.reset();
    this.clearOrder();
    this.disarm();
    this.hover = null;
    this.hoverEnemy = null;
    this.hud.setFormation(this.formation);
  }

  // ───────────── 滑鼠 ─────────────

  private onScreen(team: UnitView['team']): ScreenUnit[] {
    return this.scene.screenUnits(this.view, this.alpha).filter((s) => this.view.unit(s.id)?.team === team);
  }

  click(p: ScreenPoint, shift: boolean): void {
    if (this.attackMoveArmed) this.attackMoveTo(p);
    else this.selection.click(unitAt(this.onScreen('player'), p), shift);
  }

  boxSelect(box: ScreenBox, shift: boolean): void {
    // 等待攻擊移動的目的地時，不小心拖曳也不會改變選取
    if (this.attackMoveArmed) this.attackMoveTo({ x: box.x1, y: box.y1 });
    else this.selection.box(unitsInBox(this.onScreen('player'), box), shift);
  }

  startOrder(p: ScreenPoint): void {
    this.disarm();
    if (!this.canOrder()) return;
    const enemy = unitAt(this.onScreen('enemy'), p);
    if (enemy !== null) {
      this.attack(enemy);
      return;
    }
    const hit = this.groundAt(p);
    if (!hit) {
      this.hud.showToast(TEXT.offMap);
      return;
    }
    this.orderStart = { x: hit.point.x, y: hit.point.y };
    this.orderEnd = this.orderStart;
  }

  finishOrder(p: ScreenPoint): void {
    this.dragOrderTo(p);
    const cmd = this.orderCommand();
    this.clearOrder();
    if (cmd) this.battle().send(cmd);
  }

  clearOrder(): void {
    this.orderStart = null;
    this.orderEnd = null;
  }

  private groundAt(p: ScreenPoint | null): TerrainHit | null {
    return p ? this.scene.pickGround(p.x, p.y, this.view.terrain) : null;
  }

  /** 拖到地圖外時，保留最後一次指到的地面 */
  private dragOrderTo(p: ScreenPoint | null): void {
    const point = this.orderStart ? this.groundAt(p)?.point : null;
    if (point) this.orderEnd = { x: point.x, y: point.y };
  }

  private orderCommand(): MoveCommand | null {
    if (!this.orderStart || !this.orderEnd || this.selection.size === 0) return null;
    const unitIds = this.selection.ids;
    return {
      type: 'move',
      team: 'player',
      unitIds,
      formation: this.formation,
      ...orderFromDrag(this.orderStart, this.orderEnd, unitIds.length),
    };
  }

  // ───────────── 指令 ─────────────

  /** 不能下令時顯示原因 */
  private canOrder(): boolean {
    if (this.battle().locked) this.hud.showToast(TEXT.stressLocked);
    else if (this.selection.size === 0) this.hud.showToast(TEXT.rejected.noUnits);
    else return true;
    return false;
  }

  private attack(targetId: number): void {
    this.battle().send({ type: 'attack', team: 'player', unitIds: this.selection.ids, targetId });
  }

  private attackMoveTo(p: ScreenPoint): void {
    this.disarm();
    if (!this.canOrder()) return;
    const enemy = unitAt(this.onScreen('enemy'), p);
    if (enemy !== null) {
      this.attack(enemy);
      return;
    }
    const hit = this.groundAt(p);
    if (!hit) {
      this.hud.showToast(TEXT.offMap);
      return;
    }
    this.battle().send({
      type: 'attackMove',
      team: 'player',
      unitIds: this.selection.ids,
      point: { x: hit.point.x, y: hit.point.y },
      facing: null,
      formation: this.formation,
      width: null,
    });
  }

  private disarm(): void {
    this.attackMoveArmed = false;
    this.hud.setAttackMove(false);
  }

  get armed(): boolean {
    return this.attackMoveArmed;
  }

  onKey(action: KeyAction): void {
    const formation = FORMATION_KEYS[action];
    if (formation) this.setFormation(formation);
    else if (action === 'cancel') this.disarm();
    else if (action === 'attackMove' || action === 'stop' || action === 'hold' || action === 'firePolicy' || action === 'fireMode') {
      this.onOrder(action);
    }
  }

  onOrder(id: OrderButton): void {
    if (!this.canOrder()) return;
    const unitIds = this.selection.ids;
    const base = { team: 'player', unitIds } as const;
    if (id === 'attackMove') {
      this.attackMoveArmed = !this.attackMoveArmed;
      this.hud.setAttackMove(this.attackMoveArmed);
      return;
    }
    this.disarm();
    if (id === 'stop' || id === 'hold') {
      this.battle().send({ ...base, type: id });
      return;
    }
    const fire = this.fireState();
    if (!fire) this.hud.showToast(TEXT.rejected.noArchers);
    // 設定不一致時，先統一成停火或自動，避免意外射箭
    else if (id === 'firePolicy') this.battle().send({ ...base, type: 'setFirePolicy', policy: fire.policy === 'cease' ? 'free' : 'cease' });
    else this.battle().send({ ...base, type: 'setFireMode', mode: fire.mode === 'mixed' ? 'auto' : NEXT_MODE[fire.mode] });
  }

  /** 設定之後移動使用的陣型；選取多人時，也會立刻在原地變換 */
  setFormation(id: FormationId): void {
    this.formation = id;
    this.hud.setFormation(id);
    if (this.battle().locked || this.selection.size < 2) return;
    this.battle().send({ type: 'setFormation', team: 'player', unitIds: this.selection.ids, facing: null, formation: id, width: null });
  }

  onGroup(slot: number, save: boolean): void {
    if (save) {
      this.hud.showToast(this.selection.saveGroup(slot) ? TEXT.groupSaved(slot, this.selection.size) : TEXT.groupNeedsUnits);
      return;
    }
    const before = this.selection.ids;
    const found = this.selection.recallGroup(slot);
    this.dropFallen();
    if (found && this.selection.size > 0) return;
    // 編隊不存在或全部陣亡時，維持原本的選取
    this.selection.box(before, false);
    this.hud.showToast(TEXT.groupEmpty(slot));
  }

  // ───────────── 每一幀 ─────────────

  private dropFallen(): void {
    this.selection.retain((id) => this.view.unit(id) !== undefined);
  }

  private selected(): UnitView[] {
    return this.selection.ids.map((id) => this.view.unit(id)).filter((u): u is UnitView => u !== undefined);
  }

  /** 更新滑鼠指到的位置和預覽；pointer 是 null 代表不在畫面上 */
  frame(pointer: ScreenPoint | null, alpha: number): Omit<FrameMarks, 'seconds'> {
    this.alpha = alpha;
    this.dropFallen();
    this.hover = this.groundAt(pointer);
    this.dragOrderTo(pointer);
    this.hoverEnemy = pointer && !this.orderStart ? unitAt(this.onScreen('enemy'), pointer) : null;
    const cmd = this.orderCommand();
    const preview: MovePreview | null = cmd ? this.view.preview(cmd) : null;
    const rejected = cmd && preview && !preview.ok && this.view.terrain.contains(cmd.point.x, cmd.point.y);
    return {
      selected: this.selection.ids,
      hover: this.hover,
      hoverEnemy: this.hoverEnemy,
      preview,
      rejectedAt: rejected ? cmd.point : null,
      shots: this.shotPreviews(),
    };
  }

  /** 選取弓手並指向敵人時，顯示目前的彈道和誤傷風險 */
  private shotPreviews(): ShotMark[] {
    const targetId = this.hoverEnemy;
    if (targetId === null) return [];
    return this.selected()
      .filter((u) => u.def.ranged)
      .slice(0, MAX_SHOT_PREVIEWS)
      .flatMap((u) => {
        const plan = this.view.previewShot(u.id, targetId);
        return plan ? [{ targetId, plan }] : [];
      });
  }

  get hoverPoint(): TerrainHit['point'] | null {
    return this.hover?.point ?? null;
  }

  private fireState(): FireState | null {
    const archers = this.selected().filter((u) => u.def.ranged);
    const first = archers[0];
    if (!first) return null;
    return {
      policy: archers.every((u) => u.firePolicy === first.firePolicy) ? first.firePolicy : 'mixed',
      mode: archers.every((u) => u.fireMode === first.fireMode) ? first.fireMode : 'mixed',
    };
  }

  updateHud(): void {
    const units = this.selected();
    const T = TEXT.selection;
    this.hud.setFire(this.fireState());
    if (units.length === 0) {
      this.hud.setSelection([T.none]);
      return;
    }
    const count = (test: (u: UnitView) => boolean): number => units.filter(test).length;
    const parts = RANK_ORDER.map((k) => [k, count((u) => u.def.kind === k)] as const)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${TEXT.kinds[k]} ${n}`);
    const health = units.reduce((s, u) => s + u.hp / u.def.maxHp, 0) / units.length;
    this.hud.setSelection([
      T.count(units.length, parts.join('、')),
      T.state(
        count((u) => u.braced),
        count((u) => u.holding),
        count((u) => u.groupId !== null || u.target !== null),
        count((u) => u.foe !== null || u.action !== null),
      ),
      T.health(Math.round(health * 100)),
    ]);
  }
}
