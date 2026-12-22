import { tagChips, unitLines } from '../ui/unitInfo';
import { bandColor } from '../ui/unitTags';
import type { ScreenBox, ScreenPoint } from '../input/controls';
import { DoubleClick } from '../input/doubleClick';
import { BAND_SLOTS, CUSTOM_SLOTS, KIND_SLOTS, kindOfSlot, sameIds, slotKey } from '../input/groups';
import type { KeyAction } from '../input/keys';
import { DOUBLE_CLICK_MS, ORDER_DRAG_PIXELS } from '../input/keys';
import { orderFromDrag } from '../input/orderDrag';
import type { ScreenUnit } from '../input/screenPick';
import { unitAt, unitNear, unitsInBox } from '../input/screenPick';
import { Selection } from '../input/selection';
import type { BattleView, MovePreview } from '../sim/battle';
import type { Command, MoveCommand } from '../sim/commands';
import type { FormationId, RankOptions, ShooterPlace } from '../sim/data/formations';
import { SHOOTER_PLACES } from '../sim/data/formations';
import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER } from '../sim/data/units';
import type { Vec2 } from '../sim/math';
import type { TerrainHit } from '../sim/terrain/heightfield';
import type { FireMode, Stance, UnitView } from '../sim/unit';
import { usesFirePolicy } from '../sim/unit';
import type { BandView } from '../sim/bands';
import { SKILL_DEFS } from '../sim/data/skills';
import { moveBand } from '../ui/bandDrop';
import type { BandCard, BandPanelInfo } from '../ui/bandPanel';
import type { CardInfo, CardState, FireState, GroupInfo, OrderButton, PanelClick } from '../ui/commandDock';
import type { CardSkill } from '../ui/bandPanel';
import { TICK_RATE } from '../sim/constants';
import type { Hud } from '../ui/hud';
import type { UnitPanelInfo } from '../ui/unitPanel';
import { portraitUrl } from '../ui/portraits';
import { TEXT } from '../ui/text';
import { SCRIPT_TEXT } from '../ui/scriptText';
import type { ObjectView } from '../sim/objects';
import { boxDistance } from '../sim/objects';
import type { FrameMarks, SceneView, ShotMark } from '../view/sceneView';

/** 玩家控制器需要的戰鬥資料；只能透過 send 下令 */
export interface ControlledBattle {
  readonly view: BattleView;
  /** 自動進行的測試場景不能下令 */
  readonly locked: boolean;
  send(cmd: Command): void;
  /** 顯示用的名稱和老兵等級 */
  describe(id: number): { readonly name: string; readonly rank: number; readonly short?: string; readonly hero?: string; /** 不加「隊長」的名字 */ readonly plain?: string; /** 單位資料最上面的說明（戰歷、騎士失名的原因） */ readonly about?: readonly string[] };
  /** 把鏡頭移到指定位置 */
  look(p: Vec2): void;
}

const FORMATION_KEYS: Partial<Record<KeyAction, FormationId>> = { line: 'line', loose: 'loose', column: 'column' };
const NEXT_MODE: Readonly<Record<FireMode, FireMode>> = { auto: 'direct', direct: 'lob', lob: 'auto' };
/** 姿態按鈕每按一次換下一種；預設之後是堅守，和原本的堅守鍵相同 */
const NEXT_STANCE: Readonly<Record<Stance, Stance>> = { default: 'hold', hold: 'aggressive', aggressive: 'default' };
/** 最多替幾名弓手顯示彈道 */
const MAX_SHOT_PREVIEWS = 5;
/** 游標指到的地面離物件邊緣這麼近，就算指到物件（公尺，SPEC §22） */
const OBJECT_PICK = 0.8;

/** 右鍵點下去要不要下令互動；上鎖的門也會（由 sim 回覆打不開） */
const canUse = (o: ObjectView): boolean => {
  if (!o.enabled || o.removed || o.def.kind === 'thicket') return false;
  if (o.door) return o.door.state !== 'broken';
  if (o.charges) return o.charges.left > 0;
  return !(o.def.once && o.used);
};

function stateOf(u: UnitView): CardState {
  if (u.pinnedBy !== null) return 'pinned';
  if (u.foe !== null || u.action !== null) return 'fighting';
  if (u.groupId !== null || u.target !== null) return 'moving';
  if (u.stance === 'hold') return 'holding';
  return u.braced ? 'braced' : 'idle';
}

/** 選取、編隊、下令和預覽。所有操作都轉成 Command，不直接改變戰鬥。 */
export class PlayerController {
  private readonly selection = new Selection();
  private formation: FormationId = 'line';
  /** 混編時長武器排在其他近戰正後方；射手的位置（SPEC §6.1，設計師在 2026-12-22 同意） */
  private reachBehind = true;
  private shooterPlace: ShooterPlace = 'back';
  private attackMoveArmed = false;
  /** 按了要指定目標的技能，等玩家點目標（SPEC §19.3） */
  private skillArmed: 'enemy' | 'ally' | 'ground' | null = null;
  /** 等玩家點目標的技能是誰的 */
  private skillUser: number | null = null;
  /** 上一次左鍵點到的單位；order 代表那一下是攻擊移動 */
  private lastClick: number | 'order' | null = null;
  /** 上一次點到的卡片 */
  private lastCard: number | null = null;
  private readonly cardClicks = new DoubleClick();
  /** 上一次按的數字鍵和時間（毫秒）；短時間內連按就移動鏡頭 */
  private lastSlot: { readonly slot: number; readonly time: number } | null = null;
  /** 右鍵按下時的地面位置，以及拖曳時最後一次指到的地面 */
  private orderStart: Vec2 | null = null;
  /** 右鍵按下和目前的畫面位置；拖曳太短時視為一般點擊 */
  private orderFrom: ScreenPoint | null = null;
  private orderTo: ScreenPoint | null = null;
  private orderEnd: Vec2 | null = null;
  private hover: TerrainHit | null = null;
  private hoverScreen: ScreenPoint | null = null;
  private hoverEnemy: number | null = null;
  /** 游標停在哪個人身上（不分敵我，看得到的才算）；用來顯示他的數值和標籤 */
  private hoverUnit: number | null = null;
  private alpha = 0;
  /**
   * 點到的敵人，顯示在單位資料面板（設計師在 2026-12-07 要求）；點敵人不改變我方的選取。
   * since 是點的時候我方選取的樣子，選取一改變就換回顯示我方的人。
   */
  private inspected: { readonly id: number; readonly since: string } | null = null;
  /** 單位卡列上各組由左到右的順序（分組編號）；組號就是位置，玩家拖曳隊長可以改變 */
  private bandOrder: number[] = [];
  /** 每一組最後一次的組號；隊長陣亡後，戰鬥紀錄仍用這個號碼稱呼 */
  private readonly lastNumber = new Map<number, number>();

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
    this.bandOrder = [];
    this.lastNumber.clear();
    this.clearOrder();
    this.disarm();
    this.hover = null;
    this.hoverEnemy = null;
    this.inspected = null;
    this.lastClick = null;
    this.lastSlot = null;
    this.forgetCard();
    this.hud.dock.setFormation(this.formation);
    this.hud.dock.setRanks(this.ranks());
    this.updateHud();
  }

  // ───────────── 滑鼠 ─────────────

  /** 潰散的人不能選取，所以也點不到 */
  private onScreen(team: UnitView['team']): ScreenUnit[] {
    return this.scene.screenUnits(this.view, this.alpha).filter((s) => {
      const u = this.view.unit(s.id);
      return u?.team === team && !u.routed;
    });
  }

  click(p: ScreenPoint, shift: boolean, double: boolean, rush = false): void {
    if (this.skillArmed === 'ground') {
      const hit = this.groundAt(p);
      this.skillArmed = null;
      if (hit) {
        this.battle().send({ team: 'player', unitIds: this.skillUnits(), type: 'useSkill', point: { x: hit.point.x, y: hit.point.y } });
        this.lastClick = 'order';
        return;
      }
    }
    if (this.skillArmed) {
      const target = unitAt(this.onScreen(this.skillArmed === 'enemy' ? 'enemy' : 'player'), p);
      this.skillArmed = null;
      if (target !== null) {
        this.battle().send({ team: 'player', unitIds: this.skillUnits(), type: 'useSkill', targetId: target });
        this.lastClick = 'order';
        return;
      }
    }
    if (this.attackMoveArmed) {
      // 武裝攻擊移動時點到自己人，代表是要選人，不是下令
      if (unitAt(this.onScreen('player'), p) === null) {
        this.attackMoveTo(p, rush);
        this.lastClick = 'order';
        return;
      }
      this.disarm();
    }
    if (double) {
      // 下完攻擊移動後多點的一下，不改變選取
      if (this.lastClick === 'order') return;
      // 單位可能已經走開，所以以第一下點到的人為準
      if (this.lastClick !== null && this.selectSameKind(this.lastClick, shift)) return;
    }
    const id = unitAt(this.onScreen('player'), p);
    // 點到敵人：只在單位資料面板顯示他，不改變我方的選取
    const enemy = id === null ? unitAt(this.onScreen('enemy'), p) : null;
    if (enemy !== null) {
      this.inspected = { id: enemy, since: this.selection.ids.join(',') };
      this.lastClick = null;
      this.updateHud();
      return;
    }
    this.lastClick = id;
    this.selection.click(id, shift);
    this.updateHud();
  }

  boxSelect(box: ScreenBox, shift: boolean): void {
    // 拖曳框選代表要選人，所以取消攻擊移動，不會把放開的位置當成目的地
    this.lastClick = null;
    this.disarm();
    this.selection.box(unitsInBox(this.onScreen('player'), box), shift);
    this.updateHud();
  }

  // ───────────── 兵種、編隊和面板 ─────────────

  /** 地圖上所有還活著的同兵種，不限畫面內 */
  private ofKind(kind: UnitKind): number[] {
    return this.view.units.filter((u) => u.team === 'player' && !u.routed && u.def.kind === kind).map((u) => u.id);
  }

  // ───────────── 分組（SPEC §17.2） ─────────────

  private get bandMode(): boolean {
    return this.view.bands.length > 0;
  }

  /** 分組試驗中，數字鍵對應的分組；其他時候是 null */
  private bandOfSlot(slot: number): number | null {
    if (!this.bandMode) return null;
    return this.orderedBands()[BAND_SLOTS.indexOf(slot)]?.id ?? null;
  }

  /**
   * 隊長還活著的我方各組，依單位卡列由左到右排列（SPEC §17.2）。
   * 隊長陣亡的組不再占位置，右邊的組號往前補。
   */
  private orderedBands(): BandView[] {
    const mine = this.view.bands.filter((b) => b.team === 'player');
    for (const b of mine) if (!this.bandOrder.includes(b.id)) this.bandOrder.push(b.id);
    const list = this.bandOrder
      .map((id) => mine.find((b) => b.id === id))
      .filter((b): b is BandView => b !== undefined && this.view.unit(b.captainId) !== undefined);
    list.forEach((b, i) => this.lastNumber.set(b.id, i + 1));
    return list;
  }

  /** 畫面上的組號：由左到右 1、2、3…；隊長已陣亡時是陣亡前的號碼 */
  bandNumber(bandId: number): number | null {
    const live = this.orderedBands().findIndex((b) => b.id === bandId);
    return live >= 0 ? live + 1 : (this.lastNumber.get(bandId) ?? null);
  }

  /** 拖曳隊長：整組移到 before 前面，組號跟著位置改變 */
  reorderBand(bandId: number, before: number | null): void {
    this.orderedBands();
    this.bandOrder = moveBand(this.bandOrder, bandId, before);
    this.updateHud();
  }

  private bandIds(bandId: number): number[] {
    return this.view.units.filter((u) => u.band === bandId).map((u) => u.id);
  }

  /** 點分組標題：選取整組；按住 Shift 加選 */
  selectBand(bandId: number, shift: boolean): void {
    this.forgetCard();
    const ids = this.bandIds(bandId);
    if (ids.length > 0) this.selection.box(ids, shift);
    else this.hud.showToast(TEXT.bands.empty(this.bandNumber(bandId) ?? bandId));
    this.updateHud();
  }

  /** 點分組面板上的人 */
  clickMember(id: number, shift: boolean): void {
    this.forgetCard();
    this.selection.click(id, shift);
    this.updateHud();
  }

  /** 把人拖到另一組；拖的人在選取中時，整批選取的人一起換 */
  assignBand(id: number, bandId: number): void {
    if (this.battle().locked) return;
    // 隊長不能換組；拖的人在選取中時，選取中的隊員一起換
    const ids = (this.selection.has(id) ? this.selection.ids : [id]).filter((u) => this.view.unit(u)?.captain === false);
    if (ids.length === 0) return;
    this.battle().send({ type: 'assignBand', team: 'player', unitIds: ids, bandId });
  }

  private bandInfo(): BandPanelInfo | null {
    if (!this.bandMode) return null;
    const card = (u: UnitView): BandCard => ({
      id: u.id,
      kind: u.def.kind,
      name: this.battle().describe(u.id).name,
      ...(this.battle().describe(u.id).short ? { short: this.battle().describe(u.id).short! } : {}),
      portrait: portraitUrl(this.battle().describe(u.id).hero ?? u.def.kind),
      ...(this.battle().describe(u.id).hero ? { hero: this.battle().describe(u.id).hero! } : {}),
      hp: u.hp,
      maxHp: u.def.maxHp,
      captain: u.captain,
      selected: this.selection.has(u.id),
      fighting: u.pinnedBy !== null || u.foe !== null || u.action !== null,
      mired: u.mired,
      struck: u.record.damageTaken + u.record.blocks,
      tags: tagChips(u, this.view.tick),
      skill: this.cardSkill(u),
    });
    const rank = (u: UnitView): number => (u.captain ? -1 : RANK_ORDER.indexOf(u.def.kind));
    const sorted = (list: UnitView[]): UnitView[] => list.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    const selected = this.selection.ids;
    const bands = this.orderedBands().map((b, i) => {
      const members = sorted(this.view.units.filter((u) => u.band === b.id));
      const ids = members.map((u) => u.id);
      return {
        id: b.id,
        number: i + 1,
        cards: members.map(card),
        active: ids.length > 0 && sameIds(ids, selected),
        solo: b.solo,
      };
    });
    const routed = sorted(this.view.units.filter((u) => u.team === 'player' && u.routed)).map(card);
    return { bands, routed };
  }

  private selectSameKind(id: number, shift: boolean): boolean {
    const unit = this.view.unit(id);
    if (!unit || unit.team !== 'player') return false;
    this.selection.box(this.ofKind(unit.def.kind), shift);
    this.updateHud();
    return true;
  }

  private forgetCard(): void {
    this.lastCard = null;
    this.cardClicks.clear();
  }

  /** 點下方的士兵卡片：只選這個人、按 Shift 移除，或雙擊選取全部同兵種 */
  clickCard(id: number | null, click: PanelClick): void {
    const double = this.cardClicks.hit(click, click.time);
    // 第一下之後卡片會重新排列，所以雙擊以第一下點到的人為準
    if (double && this.lastCard !== null && this.selectSameKind(this.lastCard, click.shift)) return;
    this.lastCard = id;
    if (id === null) return;
    this.selection.click(id, click.shift);
    this.updateHud();
  }

  filterKind(kind: UnitKind, shift: boolean): void {
    this.forgetCard();
    this.selection.retain((id) => (this.view.unit(id)?.def.kind === kind) !== shift);
    this.updateHud();
  }

  /** 點部隊按鈕；空的自訂編隊可以直接點來儲存 */
  clickGroup(slot: number, shift: boolean): void {
    const empty = kindOfSlot(slot) === null && this.groupIds(slot).length === 0;
    this.onGroup(slot, shift || empty);
  }

  /** 這一組目前還活著的人 */
  private groupIds(slot: number): number[] {
    const band = this.bandOfSlot(slot);
    if (band !== null) return this.bandIds(band);
    const kind = kindOfSlot(slot);
    return kind ? this.ofKind(kind) : this.selection.group(slot).filter((id) => this.view.unit(id) !== undefined);
  }

  startOrder(p: ScreenPoint): void {
    this.disarm();
    if (!this.canOrder()) return;
    const enemy = unitAt(this.onScreen('enemy'), p);
    if (enemy !== null) {
      this.attack(enemy);
      return;
    }
    // 右鍵點物件：互動（SPEC §22）；用過或不能用的物件當成一般的移動
    const thing = this.objectAt(p);
    if (thing && canUse(thing)) {
      this.battle().send({ type: 'interact', team: 'player', unitIds: this.selection.ids, object: thing.def.id });
      this.scene.ping(thing.def.pos, 'move');
      return;
    }
    const hit = this.groundAt(p);
    if (!hit) {
      this.hud.showToast(TEXT.offMap);
      return;
    }
    this.orderStart = { x: hit.point.x, y: hit.point.y };
    this.orderEnd = this.orderStart;
    this.orderFrom = p;
    this.orderTo = p;
  }

  /** rush：按住 Alt 時全速，每個人用自己的速度前往；平常大家一起到達（SPEC §6.3） */
  finishOrder(p: ScreenPoint, rush = false): void {
    this.dragOrderTo(p);
    const order = this.orderCommand();
    const cmd = order && rush ? { ...order, rush: true } : order;
    this.clearOrder();
    if (!cmd) return;
    // 點在敵人腳邊的地面也算攻擊他；拖曳出正面或按住 Alt 時照樣移動
    const near = rush || cmd.facing !== null ? null : this.enemyNear(cmd.point);
    if (near !== null) {
      this.attack(near);
      return;
    }
    this.battle().send(cmd);
    this.scene.ping(cmd.point, 'move');
  }

  /** 看得到的敵人裡，離這個地面位置夠近、右鍵點下去會攻擊的那一個 */
  private enemyNear(p: Vec2): number | null {
    return unitNear(this.view.units.filter((u) => u.team === 'enemy' && !u.routed && this.view.visible(u.id)).map((u) => ({ id: u.id, pos: u.pos, radius: u.def.radius })), p);
  }

  clearOrder(): void {
    this.orderStart = null;
    this.orderEnd = null;
    this.orderFrom = null;
    this.orderTo = null;
  }

  /** 游標指到的物件；同時指到幾個時取最近的 */
  private objectAt(p: ScreenPoint | null): ObjectView | null {
    const hit = this.groundAt(p);
    if (!hit) return null;
    let best: ObjectView | null = null;
    let bestD = OBJECT_PICK;
    for (const o of this.view.objects) {
      // 移除的物件和障眼法的樹林不能點
      if (o.removed || o.def.kind === 'thicket') continue;
      const d = boxDistance(hit.point, o.box);
      if (d >= bestD) continue;
      best = o;
      bestD = d;
    }
    return best;
  }

  /** 游標停在物件上時的說明（SPEC §22）；沒有停在物件上是 null */
  get hoverObjectLines(): string[] | null {
    const o = this.hover ? this.objectAt(this.hoverScreen) : null;
    if (!o) return null;
    const S = TEXT.script;
    const lines = [SCRIPT_TEXT.objects[o.def.id] ?? S.kinds[o.def.kind]];
    const seconds = Math.round(o.def.seconds * 10) / 10;
    if (o.door) {
      lines.push(S.doorState[o.door.state] + (o.door.state === 'closed' ? `　${S.hp(Math.ceil(o.door.hp), o.door.maxHp)}` : ''));
      if (!o.enabled) lines.push(S.disabled);
      else if (o.door.locked) lines.push(S.locked);
      else if (o.door.state !== 'broken') lines.push(S.hint(S.act[o.door.state], seconds));
    } else if (o.charges) {
      // 有使用次數的物件：顯示剩幾次和多久恢復
      lines.push(o.charges.left > 0 ? S.charges(o.charges.left, o.charges.max) : S.empty);
      if (o.charges.nextIn !== null) lines.push(S.regen(Math.ceil(o.charges.nextIn / TICK_RATE)));
      if (!o.enabled) lines.push(S.disabled);
      else if (o.charges.left > 0) lines.push(S.hint(S.act[o.def.kind as Exclude<typeof o.def.kind, 'door'>], seconds));
    } else if (!o.enabled) lines.push(S.disabled);
    else if (o.def.once && o.used) lines.push(S.used);
    else lines.push(S.hint(S.act[o.def.kind as Exclude<typeof o.def.kind, 'door'>], seconds));
    return lines;
  }

  private groundAt(p: ScreenPoint | null): TerrainHit | null {
    return p ? this.scene.pickGround(p.x, p.y, this.view.terrain) : null;
  }

  /** 拖到地圖外時，保留最後一次指到的地面 */
  private dragOrderTo(p: ScreenPoint | null): void {
    const point = this.orderStart ? this.groundAt(p)?.point : null;
    if (!point || !p) return;
    this.orderEnd = { x: point.x, y: point.y };
    this.orderTo = p;
  }

  private orderCommand(): MoveCommand | null {
    if (!this.orderStart || !this.orderEnd || this.selection.size === 0) return null;
    const unitIds = this.selection.ids;
    const from = this.orderFrom;
    const to = this.orderTo;
    const dragged = from !== null && to !== null && Math.hypot(to.x - from.x, to.y - from.y) >= ORDER_DRAG_PIXELS;
    return {
      type: 'move',
      team: 'player',
      unitIds,
      formation: this.formation,
      ranks: this.ranks(),
      ...orderFromDrag(this.orderStart, dragged ? this.orderEnd : this.orderStart, unitIds.length),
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
    const target = this.view.unit(targetId);
    if (target) this.scene.ping(target.pos, 'attack');
  }

  private attackMoveTo(p: ScreenPoint, rush: boolean): void {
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
      ranks: this.ranks(),
      ...(rush ? { rush: true } : {}),
    });
    this.scene.ping(hit.point, 'attack');
  }

  private disarm(): void {
    this.attackMoveArmed = false;
    this.skillArmed = null;
    this.skillUser = null;
    this.hud.dock.setAttackMove(false);
  }

  get armed(): boolean {
    return this.attackMoveArmed;
  }

  onKey(action: KeyAction): void {
    const formation = FORMATION_KEYS[action];
    if (formation) this.setFormation(formation);
    else if (action === 'cancel') this.disarm();
    else if (action === 'attackMove' || action === 'stop' || action === 'stance' || action === 'firePolicy' || action === 'fireMode' || action === 'skirmish' || action === 'skill') {
      this.onOrder(action);
    }
  }

  onOrder(id: OrderButton): void {
    if (id === 'reachBehind' || id === 'shooterPlace') {
      this.setRanks(id);
      return;
    }
    if (!this.canOrder()) return;
    const unitIds = this.selection.ids;
    const base = { team: 'player', unitIds } as const;
    if (id === 'attackMove') {
      this.attackMoveArmed = !this.attackMoveArmed;
      this.hud.dock.setAttackMove(this.attackMoveArmed);
      return;
    }
    this.disarm();
    if (id === 'stop') {
      this.battle().send({ ...base, type: id });
      return;
    }
    if (id === 'stance') {
      const now = this.stanceState();
      this.battle().send({ ...base, type: 'setStance', stance: now === null || now === 'mixed' ? 'default' : NEXT_STANCE[now] });
      return;
    }
    if (id === 'skill') {
      // F 只用一位隊長的技能：選到的人裡，單位卡列上最左邊那一位（設計師在 2026-12-07 要求）
      const user = this.firstSkillUser();
      if (user === null) this.battle().send({ ...base, type: 'useSkill' });
      else this.useSkillOf(user);
      return;
    }
    const fire = this.fireState();
    if (id === 'skirmish') {
      if (fire.skirmish === null) this.hud.showToast(TEXT.rejected.noArchers);
      else this.battle().send({ ...base, type: 'setSkirmish', on: fire.skirmish !== true });
      return;
    }
    if ((id === 'firePolicy' ? fire.policy : fire.mode) === null) this.hud.showToast(TEXT.rejected.noArchers);
    // 設定不一致時，先統一成停火或自動，避免意外射箭
    else if (id === 'firePolicy') this.battle().send({ ...base, type: 'setFirePolicy', policy: fire.policy === 'cease' ? 'free' : 'cease' });
    else this.battle().send({ ...base, type: 'setFireMode', mode: fire.mode === null || fire.mode === 'mixed' ? 'auto' : NEXT_MODE[fire.mode] });
  }

  /** 設定之後移動使用的陣型；選取多人時，也會立刻在原地變換 */
  setFormation(id: FormationId): void {
    this.formation = id;
    this.hud.dock.setFormation(id);
    if (this.battle().locked || this.selection.size < 2) return;
    this.battle().send({ type: 'setFormation', team: 'player', unitIds: this.selection.ids, facing: null, formation: id, width: null, ranks: this.ranks() });
  }

  private ranks(): RankOptions {
    return { reachBehind: this.reachBehind, shooters: this.shooterPlace };
  }

  /** 切換排陣型的偏好；和陣型一樣，選取多人時立刻在原地重排，之後移動也照這個設定 */
  private setRanks(id: 'reachBehind' | 'shooterPlace'): void {
    if (id === 'reachBehind') this.reachBehind = !this.reachBehind;
    else this.shooterPlace = SHOOTER_PLACES[(SHOOTER_PLACES.indexOf(this.shooterPlace) + 1) % SHOOTER_PLACES.length]!;
    this.hud.dock.setRanks(this.ranks());
    this.setFormation(this.formation);
  }

  /** 按數字鍵；短時間內連按兩次，就把鏡頭移到那一組 */
  pressGroup(slot: number, shift: boolean, time: number): void {
    const again = !shift && this.lastSlot?.slot === slot && time - this.lastSlot.time <= DOUBLE_CLICK_MS;
    this.lastSlot = shift ? null : { slot, time };
    this.onGroup(slot, shift);
    const ids = this.groupIds(slot);
    if (again && ids.length > 0) this.battle().look(this.centerOf(ids));
  }

  private centerOf(ids: readonly number[]): Vec2 {
    const units = ids.flatMap((id) => this.view.unit(id) ?? []);
    const sum = units.reduce((s, u) => ({ x: s.x + u.pos.x, y: s.y + u.pos.y }), { x: 0, y: 0 });
    return { x: sum.x / units.length, y: sum.y / units.length };
  }

  /** 選取中的部隊位置；沒有選取時是全部我方。沒有人在場時是 null */
  get armyCenter(): Vec2 | null {
    this.dropFallen();
    const ids = this.selection.size > 0 ? this.selection.ids : this.view.units.filter((u) => u.team === 'player').map((u) => u.id);
    return ids.length > 0 ? this.centerOf(ids) : null;
  }

  get selectedIds(): readonly number[] {
    return this.selection.ids;
  }

  /** 數字鍵：兵種是選取（Shift 加選）；自訂編隊是選取（Shift 儲存） */
  onGroup(slot: number, shift: boolean): void {
    this.forgetCard();
    this.dropFallen();
    const band = this.bandOfSlot(slot);
    if (band !== null) {
      this.selectBand(band, shift);
      return;
    }
    // 分組試驗中，數字鍵只用來選取分組
    if (this.bandMode) {
      this.hud.showToast(TEXT.bands.noBand(slotKey(slot)));
      return;
    }
    // 0 只用來選取分組
    if (slot > CUSTOM_SLOTS[CUSTOM_SLOTS.length - 1]!) return;
    const kind = kindOfSlot(slot);
    if (!kind && shift) {
      this.hud.showToast(this.selection.saveGroup(slot) ? TEXT.groupSaved(slot, this.selection.size) : TEXT.groupNeedsUnits);
    } else {
      const ids = this.groupIds(slot);
      // 沒有人可以選時，維持原本的選取
      if (ids.length > 0) this.selection.box(ids, shift && kind !== null);
      else this.hud.showToast(kind ? TEXT.kindEmpty(TEXT.kinds[kind]) : TEXT.groupEmpty(slot));
    }
    this.updateHud();
  }

  // ───────────── 每一幀 ─────────────

  /** 陣亡和潰散的人從選取中移除 */
  private dropFallen(): void {
    this.selection.retain((id) => {
      const u = this.view.unit(id);
      return u !== undefined && !u.routed;
    });
  }

  private selected(): UnitView[] {
    return this.selection.ids.map((id) => this.view.unit(id)).filter((u): u is UnitView => u !== undefined);
  }

  /** 更新滑鼠指到的位置和預覽；pointer 是 null 代表不在畫面上 */
  frame(pointer: ScreenPoint | null, alpha: number): Omit<FrameMarks, 'seconds' | 'realSeconds'> {
    this.alpha = alpha;
    this.dropFallen();
    this.hover = this.groundAt(pointer);
    this.hoverScreen = pointer;
    this.dragOrderTo(pointer);
    this.hoverEnemy = pointer && !this.orderStart ? unitAt(this.onScreen('enemy'), pointer) : null;
    this.hoverUnit = pointer && !this.orderStart ? unitAt(this.scene.screenUnits(this.view, this.alpha), pointer) : null;
    // 右鍵的容錯：指到敵人腳邊的地面時先標出他，看得出這一下會攻擊
    if (this.hoverEnemy === null && this.hover && !this.orderStart && !this.attackMoveArmed && this.skillArmed === null && this.selection.size > 0) {
      const thing = this.objectAt(pointer);
      if (!thing || !canUse(thing)) this.hoverEnemy = this.enemyNear(this.hover.point);
    }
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
      bandRings: this.bandMode ? this.orderedBands().map((b, i) => ({ id: b.captainId, color: parseInt(bandColor(i + 1).slice(1), 16) })) : [],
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

  /** 游標停在某人身上時，他的數值和標籤（SPEC §7.8）；沒有停在人身上是 null */
  get hoverUnitLines(): string[] | null {
    const u = this.hoverUnit === null ? undefined : this.view.unit(this.hoverUnit);
    if (!u) return null;
    const who = this.battle().describe(u.id);
    return unitLines(u, who.name, this.view.tick, who.hero !== undefined);
  }

  get hoverPoint(): TerrainHit['point'] | null {
    return this.hover?.point ?? null;
  }

  /** 一個人的技能圖示要顯示的冷卻和效果剩下的秒數；沒有技能是 null */
  private cardSkill(u: UnitView): CardSkill | null {
    if (u.skill === null) return null;
    const tick = this.view.tick;
    const effect = u.effects.find((e) => e.source === u.skill);
    return {
      name: TEXT.skills[u.skill],
      cooldown: Math.max(0, (u.skillReady - tick) / TICK_RATE),
      total: SKILL_DEFS[u.skill].cooldown,
      active: effect ? Math.max(0, (effect.until - tick) / TICK_RATE) : 0,
    };
  }

  /** 選到的人裡有技能、在單位卡列上最左邊的那一位；沒有分組時是選取中第一位 */
  private firstSkillUser(): number | null {
    const skilled = this.selected().filter((u) => u.skill !== null);
    if (skilled.length === 0) return null;
    if (this.bandMode) {
      const strip = this.orderedBands().flatMap((b) => this.stripOrder(b.id));
      const first = strip.find((id) => skilled.some((u) => u.id === id));
      if (first !== undefined) return first;
    }
    return skilled[0]!.id;
  }

  /** 使用某一個人的技能；要指定目標的先等玩家點目標 */
  useSkillOf(id: number): void {
    if (!this.canOrder()) return;
    const u = this.view.unit(id);
    if (!u || u.skill === null || u.team !== 'player' || u.routed) return;
    this.disarm();
    const target = SKILL_DEFS[u.skill].target;
    if (target === 'self') {
      this.battle().send({ team: 'player', unitIds: [id], type: 'useSkill' });
      return;
    }
    this.skillArmed = target;
    this.skillUser = id;
    this.hud.showToast(TEXT.skillPick[target]);
  }

  /** 指定目標時，誰要用技能 */
  private skillUnits(): number[] {
    const id = this.skillUser;
    this.skillUser = null;
    return id === null ? [...this.selection.ids] : [id];
  }

  /** 選到的人的姿態；不一致是 mixed，沒有選人是 null */
  private stanceState(): Stance | 'mixed' | null {
    const units = this.selected();
    const first = units[0]?.stance;
    if (first === undefined) return null;
    return units.every((u) => u.stance === first) ? first : 'mixed';
  }

  private fireState(): FireState {
    const same = <T>(values: readonly T[]): T | 'mixed' | null => {
      const first = values[0];
      if (first === undefined) return null;
      return values.every((v) => v === first) ? first : 'mixed';
    };
    const units = this.selected();
    return {
      policy: same(units.filter(usesFirePolicy).map((u) => u.firePolicy)),
      mode: same(units.filter((u) => u.def.ranged?.switchMode === true).map((u) => u.fireMode)),
      skirmish: same(units.filter((u) => u.def.ranged !== undefined).map((u) => u.skirmish)),
    };
  }

  private groupInfos(): GroupInfo[] {
    const selected = this.selection.ids;
    return [...KIND_SLOTS, ...CUSTOM_SLOTS].map((slot) => {
      const ids = this.groupIds(slot);
      return { slot, kind: kindOfSlot(slot), count: ids.length, active: ids.length > 0 && sameIds(ids, selected) };
    });
  }

  private cardOf(u: UnitView): CardInfo {
    return { id: u.id, kind: u.def.kind, ...this.battle().describe(u.id), hp: u.hp, maxHp: u.def.maxHp, state: stateOf(u), ammo: u.ammo };
  }

  /** 定期更新；選取改變時會立刻更新 */
  updateHud(): void {
    this.dropFallen();
    const { dock } = this.hud;
    dock.setGroups(this.groupInfos());
    dock.setBands(this.bandInfo());
    dock.setFire(this.fireState());
    dock.setStance(this.stanceState());
    const rank = (u: UnitView): number => RANK_ORDER.indexOf(u.def.kind);
    const cards = this.selected()
      .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .map((u) => this.cardOf(u));
    const T = TEXT.selection;
    const kinds = RANK_ORDER.map((kind) => ({ kind, count: cards.filter((c) => c.kind === kind).length }));
    const only = cards.length === 1 ? cards[0] : undefined;
    let title = T.none;
    let detail = T.noneHint;
    if (only) {
      title = only.name;
      detail = T.one(Math.ceil(only.hp), only.maxHp, TEXT.rank[only.rank] ?? '', TEXT.cardState[only.state], only.ammo);
    } else if (cards.length > 0) {
      title = T.count(cards.length);
      detail = T.health(Math.round((cards.reduce((sum, c) => sum + c.hp / c.maxHp, 0) / cards.length) * 100));
    }
    dock.setSelection({ title, detail, kinds, cards });
    dock.setUnitPanel(this.unitPanelInfo(cards.map((c) => c.id)));
  }

  /**
   * 單位資料面板要顯示誰（設計師在 2026-12-07 要求）：剛點的敵人；否則是選取中排最前面的人，
   * 分組時是單位卡列上最左邊的人。
   */
  private unitPanelInfo(selectedInOrder: readonly number[]): UnitPanelInfo | null {
    const shown = this.inspected;
    if (shown) {
      const u = this.view.unit(shown.id);
      if (!u || u.hp <= 0 || !this.view.visible(u.id) || shown.since !== this.selection.ids.join(',')) this.inspected = null;
    }
    let id: number | undefined = this.inspected?.id;
    if (id === undefined && this.bandMode) {
      const strip = this.orderedBands().flatMap((b) => this.stripOrder(b.id));
      id = strip.find((x) => this.selection.has(x));
    }
    id ??= selectedInOrder[0];
    const u = id === undefined ? undefined : this.view.unit(id);
    if (!u) return null;
    const who = this.battle().describe(u.id);
    // 戰歷和騎士失名的原因不放在戰鬥介面，太占空間（設計師在 2026-12-07 要求）
    const lines = unitLines(u, who.name, this.view.tick, who.hero !== undefined).slice(1);
    return {
      id: u.id,
      team: u.team === 'player' ? 'player' : 'enemy',
      kind: u.def.kind,
      ...(who.hero ? { hero: who.hero } : {}),
      name: who.plain ?? who.name,
      captain: u.captain,
      portrait: portraitUrl(who.hero ?? u.def.kind),
      hp: u.hp,
      maxHp: u.def.maxHp,
      lines,
      ...(u.team === 'player' && u.skill !== null ? { skill: this.cardSkill(u)! } : {}),
    };
  }

  /** 一組在單位卡列上由左到右的順序：隊長在最前面，其他人依兵種排 */
  private stripOrder(bandId: number): number[] {
    const rank = (u: UnitView): number => (u.captain ? -1 : RANK_ORDER.indexOf(u.def.kind));
    return this.view.units
      .filter((u) => u.band === bandId)
      .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .map((u) => u.id);
  }
}
