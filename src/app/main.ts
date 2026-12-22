import { preloadSceneModels } from '../view/sceneModels';
import type { BattleView } from '../sim/battle';
import './style.css';
import { Controls } from '../input/controls';
import { CUSTOM_SLOTS, KIND_SLOTS } from '../input/groups';
import type { KeyAction } from '../input/keys';
import { keyLabel } from '../input/keys';
import type { Battle } from '../sim/battle';
import { TICK_RATE } from '../sim/constants';
import { LEVELS } from '../sim/data/levels';
import type { HaltReason, SimEvent } from '../sim/events';
import type { Vec2 } from '../sim/math';
import type { UnitView } from '../sim/unit';
import { enemyHero } from './levelBattle';
import { MapDataError } from '../sim/terrain/mapData';
import { CommandDock } from '../ui/commandDock';
import { Dialog } from '../ui/dialog';
import type { TimeButton } from '../ui/hud';
import { Hud, showFatal } from '../ui/hud';
import { Minimap } from '../ui/minimap';
import { groundLines } from '../ui/groundInfo';
import { UnitTags } from '../ui/unitTags';
import type { TestScenarioName } from '../ui/text';
import { TEXT } from '../ui/text';
import type { CameraTuning } from '../view/cameraRig';
import { CameraRig } from '../view/cameraRig';
import type { HeroLook } from '../view/figures/heroKits';
import { isHeroLook } from '../view/figures/heroKits';
import { isModelId } from '../view/figures/meshFigure';
import type { ModelId } from '../view/figures/meshFigure';
import type { PaintChoice, Quality } from '../view/viewConfig';
import { CAMERA } from '../view/viewConfig';
import { OPEN_VIEW } from '../sim/data/levelLayouts';
import type { FogView } from '../sim/vision';
import { SceneView } from '../view/sceneView';
import { fitStage } from './stage';
import type { BenchmarkResult } from './benchmark';
import { BenchmarkRun } from './benchmark';
import type { LevelRun } from './campaignFlow';
import type { Soldier } from '../roster/roster';
import { bandTitle, CampaignFlow, soldierName } from './campaignFlow';
import { personalName } from '../ui/names';
import { APP_CONFIG, BENCHMARK, BUILD_ID } from './config';
import { objectiveProgress, questProgress } from './objectiveText';
import { SCRIPT_TEXT } from '../ui/scriptText';
import { TalkBox } from '../ui/talkBox';
import { portraitUrl } from '../ui/portraits';
import { FrameClock } from './frameClock';
import type { Driver } from './p2Scenarios';
import { createScenario } from './p2Scenarios';
import { PlayerController } from './playerController';
import { browserStore, CampaignSave, LINEUP_KEY, loadPaint, loadQuality, loadSoldierBars, loadMeshFigures, loadUnitBlocks, savePaint, saveMeshFigures, saveQuality, saveSoldierBars, saveUnitBlocks, WarbandSave } from './save';
import type { Summary } from './stats';
import { RollingSamples } from './stats';

/** 一幀超過這麼久（例如剛切回分頁），就不把整段時間補算回來（秒） */
const MAX_FRAME_SECONDS = 0.25;
/** 對話中鏡頭追上說話的人的速度（每秒拉近的比例）；只是手感【暫定】 */
const TALK_CAMERA_FOLLOW = 2.5;
/** 分出勝負後，過多久顯示結算（秒） */
const RESULT_DELAY = 1.5;

/** 目前載入的戰鬥；run 是 null 代表技術測試 */
interface Session {
  readonly battle: Battle;
  readonly driver: Driver | null;
  readonly locked: boolean;
  readonly run: LevelRun | null;
  /** 測試場開場時鏡頭對準的位置 */
  readonly focus?: Vec2 | undefined;
}

/** 全黑地圖中，鏡頭中心只能在去過的地方附近（公尺）【暫定】 */
const DARK_CAMERA_REACH = 12;

/** 這一點附近有去過的地方嗎：檢查中心和周圍八個方向 */
function nearExplored(fog: FogView, p: Vec2): boolean {
  if (fog.stateAt(p.x, p.y) !== 0) return true;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    for (const d of [DARK_CAMERA_REACH / 2, DARK_CAMERA_REACH]) {
      if (fog.stateAt(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d) !== 0) return true;
    }
  }
  return false;
}

function seedFromUrl(): number {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const seed = Number(raw);
  return raw && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? seed : APP_CONFIG.defaultSeed;
}

const line = (s: Summary): string => TEXT.report.summary(s.avg.toFixed(2), s.p95.toFixed(2), s.max.toFixed(2));

/** 主迴圈：把 sim、畫面、輸入和介面接起來。操作和關卡流程在各自的模組。 */
class App {
  private readonly seed = seedFromUrl();
  private session: Session = this.testSession('practice');
  private readonly clock = new FrameClock(APP_CONFIG.maxStepsPerFrame);
  private rig = new CameraRig(this.session.battle.terrain);
  private readonly scene: SceneView;
  private readonly controls: Controls;
  private readonly hud: Hud;
  private readonly minimap: Minimap;
  private readonly tags = new UnitTags();
  private readonly dialog: Dialog;
  private readonly player: PlayerController;
  private readonly flow: CampaignFlow;
  private readonly frameStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private readonly cpuStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private readonly simStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private benchmark: BenchmarkRun | null = null;
  /** 離結算還有幾秒；null 代表還沒分出勝負，或已經顯示過 */
  private resultIn: number | null = null;
  private lastFrame = 0;
  private lastHud = 0;
  private readonly talkBox: TalkBox;
  /** 對話開始前能不能操作；對話結束後還原 */
  private talking: { controls: boolean } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    overlay: HTMLElement,
  ) {
    this.scene = new SceneView(canvas);
    const savedQuality = loadQuality(browserStore());
    if (savedQuality) this.scene.setQuality(savedQuality);
    const keys = {
      attackMove: keyLabel('attackMove'), stop: keyLabel('stop'), stance: keyLabel('stance'), skirmish: keyLabel('skirmish'),
      line: keyLabel('line'), loose: keyLabel('loose'), column: keyLabel('column'),
      firePolicy: keyLabel('firePolicy'), fireMode: keyLabel('fireMode'), skill: keyLabel('skill'),
      reachBehind: keyLabel('reachBehind'), shooterPlace: keyLabel('shooterPlace'),
    };
    const dock = new CommandDock([...KIND_SLOTS, ...CUSTOM_SLOTS], keys, {
      onOrder: (id) => this.player.onOrder(id),
      onFormation: (id) => this.player.setFormation(id),
      onGroupButton: (slot, shift) => this.player.clickGroup(slot, shift),
      onCard: (id, click) => this.player.clickCard(id, click),
      onKindFilter: (kind, shift) => this.player.filterKind(kind, shift),
      onBand: (id, shift) => this.player.selectBand(id, shift),
      onMember: (id, shift) => this.player.clickMember(id, shift),
      onAssign: (id, band) => this.player.assignBand(id, band),
      onReorder: (band, before) => this.player.reorderBand(band, before),
      onSkill: (id) => this.player.useSkillOf(id),
    });
    this.minimap = new Minimap((p) => {
      if (!this.dialog.isOpen && !this.benchmark) this.rig.moveTo(p);
    });
    this.hud = new Hud(
      overlay,
      dock,
      this.minimap,
      {
        onTime: (id) => this.onTime(id),
        onOverlay: (id, on) => this.scene.setOverlay(id, on),
        onCamera: (values) => this.tuneCamera(values),
        onQuality: (q) => this.setQuality(q),
        onSoldierBars: (on) => this.setSoldierBars(on),
        onUnitBlocks: (on) => this.setUnitBlocks(on),
        onMeshFigures: (on) => this.setMeshFigures(on),
        onPaint: (choice) => this.setPaint(choice),
      },
      (id) => this.scene.isOverlayOn(id),
      this.scene.getQuality(),
    );
    this.setSoldierBars(loadSoldierBars(browserStore()), false);
    this.setUnitBlocks(loadUnitBlocks(browserStore()), false);
    this.setMeshFigures(loadMeshFigures(browserStore()), false);
    this.setPaint(loadPaint(browserStore()), false);
    this.dialog = new Dialog(overlay);
    this.talkBox = new TalkBox(overlay, (skip) => this.session.battle.enqueue({ type: 'talk', team: 'player', unitIds: [], skip }));
    // 頭頂標記放在最底層，不會蓋住面板和視窗
    overlay.prepend(this.tags.root);
    this.player = new PlayerController(this.scene, this.hud, () => ({
      view: this.session.battle,
      locked: this.session.locked,
      send: (cmd) => this.session.battle.enqueue(cmd),
      look: (p) => this.rig.moveTo(p),
      describe: (id) => {
        const s = this.soldierOf(id);
        const unit = this.session.battle.everyone.find((e) => e.id === id);
        const plain = s ? soldierName(s) : unit ? this.plainName(unit) : TEXT.none;
        const lore = s?.hero ? (TEXT.nameless as Partial<Record<string, string>>)[s.hero] : undefined;
        const about = s ? [s.hero ? lore : TEXT.record(s.battles, s.merits)].filter((x): x is string => x !== undefined) : [];
        const hero = s?.hero ?? (unit ? enemyHero(unit) : undefined);
        // 騎士和英雄沒有等級（§19.9）：-1 代表不顯示
        return { name: this.nameOf(id), plain, about, rank: hero ? -1 : (s?.level ?? 0), ...(hero ? { short: TEXT.heroShort[hero], hero } : {}) };
      },
    }));
    this.controls = new Controls(canvas, {
      onClick: (p, shift, double, rush) => this.player.click(p, shift, double, rush),
      onBox: (box, shift) => this.player.boxSelect(box, shift),
      onOrderStart: (p) => this.player.startOrder(p),
      onOrderEnd: (p, rush) => this.player.finishOrder(p, rush),
      onOrderCancel: () => this.player.clearOrder(),
      onZoom: (steps) => this.rig.zoom(steps),
      onAction: (action) => this.onAction(action),
      onGroup: (slot, shift) => this.player.pressGroup(slot, shift, performance.now()),
    });
    this.flow = new CampaignFlow(this.dialog, new CampaignSave(browserStore(), LEVELS.length), {
      seed: this.seed,
      overlay,
      loadLevel: (run) => this.open({ battle: run.battle, driver: null, locked: false, run }),
      loadTest: (id) => this.open(this.testSession(id)),
      beginBattle: () => this.beginBattle(),
      showMenuScreen: () => this.showMenuScreen(),
      openFigures: () => {
        window.location.search = '?figures';
      },
      quality: { get: () => this.scene.getQuality(), set: (q) => this.setQuality(q) },
      soldierBars: { get: () => this.scene.soldierBars, set: (on) => this.setSoldierBars(on) },
      unitBlocks: { get: () => this.scene.unitBlocks, set: (on) => this.setUnitBlocks(on) },
      meshFigures: { get: () => this.scene.meshFigures, set: (on) => this.setMeshFigures(on) },
      paint: { get: () => this.scene.paint, set: (choice) => this.setPaint(choice) },
      buildId: BUILD_ID,
    }, new WarbandSave(browserStore()), new WarbandSave(browserStore(), LINEUP_KEY));
    // 視窗大小改變時，由 stage.ts 重新縮放舞台，再呼叫 setStageScale
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.benchmark) this.endBenchmark(TEXT.benchmark.hidden);
      // 分頁在背景時不計算；回來後從新的一幀開始，不把這段時間當成一幀
      this.lastFrame = 0;
    });
    this.open(this.session);
    this.flow.showMenu();
  }

  /** 舞台縮放倍率改變時（SPEC §10）：畫面解析度跟著實際顯示的大小 */
  setStageScale(scale: number): void {
    this.scene.setDisplayScale(scale);
  }

  start(): void {
    requestAnimationFrame((t) => this.frame(t));
  }

  // ───────────── 場景 ─────────────

  private testSession(id: TestScenarioName): Session {
    const s = createScenario(id, this.seed);
    return { battle: s.battle, driver: s.driver, locked: s.locked, run: null, focus: s.focus };
  }

  /** 載入戰鬥；先暫停，等玩家準備好 */
  private open(session: Session): void {
    this.session = session;
    // 關卡戰鬥限制鏡頭距離；全黑地圖只能看已經去過的地方附近（SPEC §3.6）
    const view = session.run ? (session.run.level.view ?? OPEN_VIEW) : null;
    const fog = session.battle.fog;
    const allowed = view?.fog === 'black' && fog ? (p: Vec2) => nearExplored(fog, p) : undefined;
    this.rig = new CameraRig(session.battle.terrain, { maxDistance: view?.cameraMax ?? CAMERA.maxDistance, ...(allowed ? { allowed } : {}) });
    this.cameraDefault = this.rig.tuning;
    if (this.cameraOverride) this.rig.setTuning(this.cameraOverride);
    this.hud.setCamera(this.rig.tuning);
    const start = session.run?.level.start.center ?? session.focus;
    if (start) this.rig.focus(start);
    this.clock.reset();
    this.clock.speed = 1;
    this.clock.paused = true;
    this.resultIn = null;
    this.simStats.clear();
    // 英雄有自己的造型（SPEC §19.7）
    const looks = new Map<number, HeroLook>();
    for (const [id, s] of [...(session.run?.soldiers ?? []), ...(session.run?.recruits ?? [])]) if (s.hero && isHeroLook(s.hero)) looks.set(id, s.hero);
    // 借英雄外觀的敵人（SPEC §25）
    for (const [id, hero] of session.run?.looks ?? []) if (isHeroLook(hero)) looks.set(id, hero);
    // 劇情指定的模型（SPEC §10.4）
    const skins = new Map<number, ModelId>();
    for (const [id, skin] of session.run?.skins ?? []) if (isModelId(skin)) skins.set(id, skin);
    this.scene.load(session.battle, view?.fog ?? 'dim', looks, skins);
    this.tags.clear();
    this.minimap.load(session.battle, view?.fog ?? 'dim');
    this.player.reset();
    this.hud.clearLog();
    this.controls.enabled = false;
    this.refreshButtons();
  }

  /** 鏡頭調整滑桿（測試用）：調整後換關卡也沿用；null 代表回到地圖的預設值 */
  private cameraOverride: CameraTuning | null = null;
  private cameraDefault: CameraTuning | null = null;

  private tuneCamera(values: CameraTuning | null): void {
    this.cameraOverride = values;
    const t = values ?? this.cameraDefault;
    if (t) this.rig.setTuning(t);
    this.hud.setCamera(this.rig.tuning);
  }

  private beginBattle(): void {
    this.hud.setVisible(true);
    this.tags.root.hidden = false;
    this.controls.enabled = true;
    this.clock.paused = APP_CONFIG.allowPause && this.session.run !== null;
    this.refreshButtons();
  }

  /** 小兵也顯示動作條（SPEC §7.6）：套用到頭頂標記和 3D 血條、同步面板，並記在這台電腦上 */
  /** 人物色塊（樣品，SPEC §10.3）：套用到畫面、同步面板，並記在這台電腦上 */
  private setUnitBlocks(on: boolean, save = true): void {
    this.scene.unitBlocks = on;
    this.hud.syncUnitBlocks(on);
    if (save) saveUnitBlocks(browserStore(), on);
  }

  /** 模型人物（樣品，SPEC §10.4） */
  private setMeshFigures(on: boolean, save = true): void {
    this.scene.meshFigures = on;
    this.hud.syncMeshFigures(on);
    if (save) saveMeshFigures(browserStore(), on);
  }

  private setSoldierBars(on: boolean, save = true): void {
    this.scene.soldierBars = on;
    this.tags.soldierBars = on;
    this.hud.syncSoldierBars(on);
    if (save) saveSoldierBars(browserStore(), on);
  }

  /** 厚塗濾鏡（SPEC §10）：套用到畫面、同步面板，並記在這台電腦上 */
  private setPaint(choice: PaintChoice, save = true): void {
    this.scene.paint = choice;
    this.hud.syncPaint(choice);
    if (save) savePaint(browserStore(), choice);
  }

  /** 畫質：套用到畫面、同步面板，並記在這台電腦上 */
  private setQuality(q: Quality): void {
    this.scene.setQuality(q);
    this.hud.syncQuality(q);
    saveQuality(browserStore(), q);
  }

  private showMenuScreen(): void {
    this.hud.setVisible(false);
    this.tags.root.hidden = true;
    this.hud.setReport(null);
    this.controls.enabled = false;
    this.clock.paused = true;
    this.resultIn = null;
    this.player.reset();
    this.refreshButtons();
  }

  private leave(): void {
    this.controls.enabled = false;
    const wasPaused = this.clock.paused;
    this.clock.paused = true;
    if (!this.session.run) {
      this.flow.showMenu();
      return;
    }
    this.flow.confirmLeave(() => {
      this.controls.enabled = true;
      this.clock.paused = wasPaused;
      this.refreshButtons();
    });
  }

  // ───────────── 時間和按鈕 ─────────────

  private onTime(id: TimeButton): void {
    if (id === 'benchmark') {
      if (this.benchmark) this.endBenchmark(TEXT.benchmark.cancelled);
      else this.startBenchmark();
    } else if (this.benchmark) return;
    else if (id === 'pause') this.togglePause();
    else if (id === 'slow') this.toggleSlow();
    else if (id === 'leave') this.leave();
    else this.lookAtArmy();
  }

  /** 回到選取的部隊；沒有選取時回到全部我方。角度和縮放也會重設。 */
  private lookAtArmy(): void {
    const p = this.player.armyCenter;
    this.rig.reset();
    if (p) this.rig.moveTo(p);
  }

  private onAction(action: KeyAction): void {
    if (this.dialog.isOpen) return;
    if (action === 'pause') this.togglePause();
    else if (action === 'slow') this.toggleSlow();
    else if (action === 'debug') this.hud.toggleDev();
    else this.player.onKey(action);
  }

  private togglePause(): void {
    if (!APP_CONFIG.allowPause) {
      this.hud.showToast(TEXT.pauseDisabled);
      return;
    }
    this.clock.paused = !this.clock.paused;
    this.refreshButtons();
  }

  private toggleSlow(): void {
    this.clock.speed = this.clock.speed === 1 ? APP_CONFIG.slowSpeed : 1;
    this.refreshButtons();
  }

  private refreshButtons(): void {
    const busy = this.benchmark !== null;
    const b = TEXT.buttons;
    this.hud.setTimeButton('pause', this.clock.paused ? b.resume : b.pause, busy || !APP_CONFIG.allowPause);
    this.hud.setTimeButton('slow', this.clock.speed === 1 ? b.slow : b.normal, busy);
    this.hud.setTimeButton('camera', b.camera, busy);
    this.hud.setTimeButton('leave', b.leave, busy);
    // 關卡進行中不測量，以免中斷戰鬥
    this.hud.setTimeButton('benchmark', busy ? b.cancel : b.benchmark, this.session.run !== null);
  }

  private updateBanner(): void {
    // 等待攻擊移動的目的地時，游標變成準星
    this.canvas.style.cursor = this.player.armed && !this.dialog.isOpen ? 'crosshair' : '';
    if (this.benchmark) return;
    if (this.dialog.isOpen) this.hud.setBanner(null);
    else if (this.player.armed) this.hud.setBanner(TEXT.attackMoveArmed);
    else this.hud.setBanner(this.clock.paused ? TEXT.paused : null);
  }

  // ───────────── 戰鬥訊息 ─────────────

  /** 名冊上的士兵，或腳本生成的我方（SPEC §22） */
  private soldierOf(id: number): Soldier | undefined {
    const run = this.session.run;
    return run?.soldiers.get(id) ?? run?.recruits.get(id);
  }

  private nameOf(id: number): string {
    const soldier = this.soldierOf(id);
    const unit = this.session.battle.everyone.find((e) => e.id === id);
    // 同行者自己一組，但不是隊長
    const captain = unit?.captain === true && !unit.solo;
    if (soldier) return captain ? TEXT.bands.captain(soldierName(soldier)) : soldierName(soldier);
    return unit ? this.plainName(unit) : TEXT.none;
  }

  /** 沒有名冊的人：我方小兵用單位編號取名字，敵人和怪物只寫兵種 */
  private plainName(u: UnitView): string {
    const hero = enemyHero(u);
    if (hero) return TEXT.heroes[hero];
    return u.team === 'player' ? TEXT.named(TEXT.kinds[u.def.kind], personalName(u.id)) : TEXT.kinds[u.def.kind];
  }

  private isMine(id: number): boolean {
    return this.session.battle.everyone.find((e) => e.id === id)?.team === 'player';
  }

  private showEvents(events: readonly SimEvent[]): void {
    const halted = new Map<HaltReason, number>();
    for (const e of events) {
      if (e.type === 'commandRejected' && e.team === 'player') this.hud.showToast(TEXT.rejected[e.reason]);
      else if (e.type === 'unitHalted' && this.isMine(e.unitId)) halted.set(e.reason, (halted.get(e.reason) ?? 0) + 1);
      else if (e.type === 'damage' && e.friendly && this.isMine(e.targetId)) {
        const text = e.by === 'blast' ? TEXT.log.blast : e.by === 'burn' ? TEXT.log.burn : TEXT.log.friendly;
        this.hud.addLog(text(this.nameOf(e.sourceId), this.nameOf(e.targetId), e.amount), true);
      } else if (e.type === 'death' && this.isMine(e.unitId)) this.hud.addLog(TEXT.log.death(this.nameOf(e.unitId)));
      else if (e.type === 'reinforced' && e.team === 'enemy') this.hud.addLog(TEXT.log.reinforced(e.unitIds.length), true);
      else if (e.type === 'noShot' && this.isMine(e.unitId)) {
        this.hud.addLog(TEXT.log.noShot(this.nameOf(e.unitId), TEXT.noShot[e.reason]));
      } else if (e.type === 'chargePlaced') {
        const mine = this.isMine(e.unitId);
        this.hud.addLog(mine ? TEXT.log.charge(this.nameOf(e.unitId)) : TEXT.log.enemyCharge, !mine);
      } else if (e.type === 'outOfAmmo' && this.isMine(e.unitId)) {
        this.hud.addLog(TEXT.log.outOfAmmo(this.nameOf(e.unitId)));
      } else if (e.type === 'alerted' && e.team === 'enemy') {
        this.hud.addLog(e.called ? TEXT.log.called : TEXT.log.alerted, !e.called);
      } else if (e.type === 'zoneTaken') this.hud.addLog(TEXT.log.zoneTaken, true);
      else if (e.type === 'objectiveDone') this.hud.addLog(TEXT.log.objectiveDone, true);
      else if (e.type === 'routed') this.hud.addLog(TEXT.log.routed(this.player.bandNumber(e.bandId) ?? e.bandId, this.nameOf(e.captainId), e.unitIds.length), true);
      else if (e.type === 'joinedBand') this.hud.addLog(TEXT.log.joined(this.nameOf(e.unitId), this.player.bandNumber(e.bandId) ?? e.bandId));
      else if (e.type === 'pinned' && this.isMine(e.targetId)) this.hud.addLog(TEXT.log.pinned(this.nameOf(e.targetId)), true);
      else if (e.type === 'released' && this.isMine(e.targetId)) this.hud.addLog(TEXT.log.freed(this.nameOf(e.targetId)));
      else if (e.type === 'battleEnded' && this.session.run) this.resultIn = RESULT_DELAY;
      else this.showScriptEvent(e);
    }
    if (halted.size > 0) this.hud.showToast([...halted].map(([reason, n]) => TEXT.halted[reason](n)).join('；'));
  }

  /** 關卡腳本的事件（SPEC §22） */
  private showScriptEvent(e: SimEvent): void {
    const L = TEXT.log;
    const battle = this.session.battle;
    const thing = (id: string): string => {
      const o = battle.objects.find((x) => x.def.id === id);
      return SCRIPT_TEXT.objects[id] ?? (o ? TEXT.script.kinds[o.def.kind] : id);
    };
    const act = (id: string, before: 'open' | 'closed' | null): string => {
      const o = battle.objects.find((x) => x.def.id === id);
      if (!o) return '';
      return o.door ? TEXT.script.act[before ?? (o.door.state === 'open' ? 'open' : 'closed')] : TEXT.script.act[o.def.kind as Exclude<typeof o.def.kind, 'door'>];
    };
    if (e.type === 'interactStarted' && this.isMine(e.unitId)) this.hud.addLog(L.interactStarted(this.nameOf(e.unitId), act(e.object, null), thing(e.object)));
    else if (e.type === 'interactStopped' && this.isMine(e.unitId)) this.hud.addLog(L.interactStopped(this.nameOf(e.unitId)), true);
    else if (e.type === 'interacted' && this.isMine(e.unitId)) {
      // 門已經換了狀態，所以動作要反過來
      const o = battle.objects.find((x) => x.def.id === e.object);
      const before = o?.door ? (o.door.state === 'open' ? 'closed' : 'open') : null;
      this.hud.addLog(L.interacted(this.nameOf(e.unitId), act(e.object, before), thing(e.object)));
    } else if (e.type === 'doorChanged') {
      this.hud.addLog(L.door(thing(e.object), e.change), e.change === 'broken');
    } else if (e.type === 'questChanged') {
      const q = battle.quests.find((x) => x.def.id === e.quest);
      const name = SCRIPT_TEXT.quests[e.quest] ?? e.quest;
      if (e.state === 'active') this.hud.addLog(L.questNew(name), true);
      else if (e.state === 'done') this.hud.addLog(L.questDone(name, q?.def.gold ?? 0), true);
      else if (e.state === 'failed') this.hud.addLog(L.questFailed(name), true);
    } else if (e.type === 'spawned') {
      if (e.team === 'enemy') this.hud.addLog(L.enemies(e.unitIds.length), true);
      else {
        const hero = e.unitIds.map((id) => battle.everyone.find((u) => u.id === id)).find((u) => u?.captain);
        this.hud.addLog(hero ? (hero.solo ? L.companionJoined(this.nameOf(hero.id)) : L.heroJoined(this.nameOf(hero.id))) : L.allies(e.unitIds.length), true);
      }
    } else if (e.type === 'scriptSay') {
      const line = SCRIPT_TEXT.lines[e.line] ?? e.line;
      this.hud.addLog(line, true);
      this.hud.showToast(line);
    } else if (e.type === 'areaHealed') {
      this.hud.addLog(L.healed(thing(e.object), e.unitIds.length));
    } else if (e.type === 'objectRemoved') {
      this.hud.addLog(L.removed(thing(e.object)), true);
    } else if (e.type === 'talkLine') {
      // 對話也記在戰鬥紀錄裡，之後可以再看
      const speaker = e.speakerId === null ? null : battle.everyone.find((u) => u.id === e.speakerId);
      const name = speaker ? this.speakerName(speaker) : null;
      this.hud.addLog(L.talk(name, SCRIPT_TEXT.lines[e.line] ?? e.line));
    }
  }

  // ───────────── 每一幀 ─────────────

  private frame(now: number): void {
    const started = performance.now();
    const frameMs = this.lastFrame > 0 ? now - this.lastFrame : 0;
    this.lastFrame = now;
    const seconds = Math.min(frameMs / 1000, MAX_FRAME_SECONDS);

    const input = this.controls.cameraInput();
    if (this.session.battle.talk) this.followTalk(seconds);
    else {
      this.rig.pan(input.right, input.forward, seconds);
      this.rig.rotate(input.rotate, seconds);
    }
    const simMs = this.advance(seconds);
    this.updateTalk();

    this.scene.setCamera(this.rig.pose());
    const idle = this.benchmark !== null || this.dialog.isOpen;
    const marks = this.player.frame(idle ? null : this.controls.pointer, this.clock.alpha);
    this.hud.setBox(this.controls.selectionBox);
    const fxSeconds = this.clock.paused ? 0 : seconds * this.clock.speed;
    this.scene.render(this.session.battle, this.clock.alpha, { ...marks, seconds: fxSeconds, realSeconds: seconds });
    this.updateCursorInfo(idle);
    this.tags.update(this.session.battle, this.scene.screenUnits(this.session.battle, this.clock.alpha), (band) => this.player.bandNumber(band));
    this.updateBanner();
    this.updateHud(now);
    this.updateResult(seconds);

    const cpuMs = performance.now() - started;
    if (frameMs > 0) {
      this.frameStats.push(frameMs);
      this.cpuStats.push(cpuMs);
      if (this.benchmark) this.trackBenchmark(this.benchmark, frameMs, cpuMs, simMs);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * 對話（SPEC §22.10）：開始時鎖住操作，結束後還原；對話中鏡頭跟著說話的人，
   * 暫停中也要繼續推進，玩家才能換句。
   */
  private updateTalk(): void {
    const battle = this.session.battle;
    const talk = battle.talk;
    if (talk && !this.talking) {
      this.talking = { controls: this.controls.enabled };
      this.controls.enabled = false;
      this.player.clearOrder();
      // 對話時收起戰鬥介面，只留黑邊和台詞框
      this.hud.setVisible(false);
    } else if (!talk && this.talking) {
      this.controls.enabled = this.talking.controls && !this.dialog.isOpen && this.benchmark === null;
      this.talking = null;
      if (!this.dialog.isOpen) this.hud.setVisible(true);
    }
    if (talk && this.clock.paused && !this.dialog.isOpen) {
      this.clock.paused = false;
      this.refreshButtons();
    }
    if (!talk) {
      this.talkBox.show(null);
      return;
    }
    const speaker = talk.speakerId === null ? null : battle.everyone.find((u) => u.id === talk.speakerId);
    const soldier = talk.speakerId === null ? undefined : this.soldierOf(talk.speakerId);
    this.talkBox.show({
      name: speaker ? this.speakerName(speaker) : null,
      portrait: speaker ? portraitUrl(soldier?.hero ?? speaker.def.kind) : null,
      text: SCRIPT_TEXT.lines[talk.line.line] ?? talk.line.line,
    });
  }

  /** 對話裡說話的人的名稱：腳本另外取的名字，或英雄、兵種的名稱（不加「隊長」） */
  private speakerName(u: UnitView): string {
    const soldier = this.soldierOf(u.id);
    return SCRIPT_TEXT.speakers[u.label ?? ''] ?? (soldier ? soldierName(soldier) : this.plainName(u));
  }

  /** 對話中鏡頭慢慢移到說話的人；旁白時看所有演員的中間 */
  private followTalk(seconds: number): void {
    const battle = this.session.battle;
    const talk = battle.talk!;
    const ids = talk.speakerId !== null ? [talk.speakerId] : talk.actorIds;
    const units = ids.flatMap((id) => battle.units.find((u) => u.id === id) ?? []);
    if (units.length === 0) return;
    const target = { x: units.reduce((s, u) => s + u.pos.x, 0) / units.length, y: units.reduce((s, u) => s + u.pos.y, 0) / units.length };
    const c = this.rig.center;
    const k = Math.min(1, seconds * TALK_CAMERA_FOLLOW);
    this.rig.moveTo({ x: c.x + (target.x - c.x) * k, y: c.y + (target.y - c.y) * k });
  }

  /** 推進需要的拍數，回傳每一拍的耗時 */
  private advance(seconds: number): number[] {
    const out: number[] = [];
    const { battle, driver } = this.session;
    for (let i = this.clock.advance(seconds); i > 0; i--) {
      const t = performance.now();
      for (const c of driver?.commands(battle) ?? []) battle.enqueue(c);
      const events = battle.step();
      const cost = performance.now() - t;
      this.scene.onEvents(events);
      this.showEvents(events);
      out.push(cost);
      this.simStats.push(cost);
    }
    return out;
  }

  private updateResult(seconds: number): void {
    const { run } = this.session;
    if (this.resultIn === null || !run) return;
    this.resultIn -= seconds;
    if (this.resultIn > 0 || this.dialog.isOpen) return;
    this.resultIn = null;
    this.controls.enabled = false;
    this.player.reset();
    this.flow.showResult(run);
  }

  private statusLines(): string[] {
    const { battle, run } = this.session;
    const alive = (team: 'player' | 'enemy'): number => battle.units.filter((u) => u.team === team).length;
    // 腳本生成的人（有腳本名稱）還沒出現前不顯示，免得提前知道劇情（SPEC §22）
    const reserves = battle.everyone.filter((u) => u.status === 'pending' && u.label === null).length;
    const forces = TEXT.status.forces(alive('player'), alive('enemy')) + (reserves > 0 ? TEXT.status.reserves(reserves) : '');
    if (!run) return [forces];
    const title = run.title ?? (run.bands ? bandTitle(run.level) : TEXT.menu.levelTitle(run.index, TEXT.levels[run.level.id].name));
    return [title, forces, ...objectiveProgress(battle), ...questProgress(battle)];
  }

  /** 游標所在地面的視野、地形和影響；游標不在地面上、開著對話框或拖曳中時隱藏 */
  private updateCursorInfo(idle: boolean): void {
    const p = this.player.hoverPoint;
    const at = this.controls.pointer;
    const level = this.hud.groundLevel;
    const free = !idle && at !== null && this.controls.selectionBox === null;
    // 游標停在人身上時，不分敵我顯示他的數值和標籤（SPEC §7.8），不受地形說明的開關影響
    const unit = free ? (this.player.hoverUnitLines ?? this.player.hoverObjectLines) : null;
    if (unit) {
      this.hud.setCursorInfo(unit, at);
      return;
    }
    const show = free && p !== null && level !== 'off';
    this.hud.setCursorInfo(show ? groundLines(this.session.battle, p, level) : null, show ? at : null);
  }

  /** 畫面中心的座標、高度、迷霧、地表和植被，方便設計師回報畫面上的位置 */
  private centerText(battle: BattleView): string {
    const c = this.rig.center;
    const T = TEXT.center;
    const parts: string[] = [battle.fog ? T.fog[battle.fog.stateAt(c.x, c.y)]! : T.noFog];
    const surface = battle.surface.kindAt(c.x, c.y);
    if (surface) parts.push(T.surface[surface] ?? surface);
    const foliage = battle.foliage.filter((f) => Math.hypot(f.x - c.x, f.y - c.y) <= f.r).length;
    if (foliage > 0) parts.push(T.foliage(foliage));
    return T.line(c.x.toFixed(1), c.y.toFixed(1), battle.terrain.heightAt(c.x, c.y).toFixed(1), parts.join('　'));
  }

  private updateHud(now: number): void {
    if (now - this.lastHud < APP_CONFIG.hudIntervalMs) return;
    this.lastHud = now;
    const { battle } = this.session;
    const frame = this.frameStats.summary();
    const fps = frame.avg > 0 ? 1000 / frame.avg : 0;
    const p = this.player.hoverPoint;
    const s = battle.pathStats;
    const L = TEXT.live;
    this.hud.setStatus(this.statusLines());
    this.player.updateHud();
    this.minimap.draw(battle, this.rig.center, this.player.selectedIds);
    this.hud.setCenter(this.scene.isOverlayOn('center') ? this.centerText(battle) : null);
    this.hud.setRow('fps', L.fps(fps.toFixed(1), frame.p95.toFixed(2)));
    this.hud.setRow('cpu', line(this.cpuStats.summary()));
    this.hud.setRow('sim', line(this.simStats.summary()));
    this.hud.setRow('time', L.time((battle.tick / TICK_RATE).toFixed(1), battle.tick));
    this.hud.setRow('build', BUILD_ID);
    this.hud.setRow('seed', String(battle.seed));
    this.hud.setRow('hash', battle.hash());
    this.hud.setRow('hover', p ? L.point(p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2)) : TEXT.none);
    this.hud.setRow('dropped', L.seconds(this.clock.droppedSeconds.toFixed(2)));
    this.hud.setRow('paths', L.paths(battle.pathsPending, s.completed, s.failed, s.nodesMaxTick));
    this.hud.setRow('reasons', L.reasons(s.reasons.order, s.reasons.detour, s.reasons.stuck));
  }

  // ───────────── 畫面效能測試（SPEC §14） ─────────────

  private startBenchmark(): void {
    if (this.session.run) return;
    this.open(this.testSession('battle'));
    this.benchmark = new BenchmarkRun();
    this.clock.paused = false;
    // 拉遠鏡頭，讓 100 個單位盡量都在畫面內
    this.rig.zoom(100);
    this.controls.enabled = false;
    this.scene.setFixedSize({ width: BENCHMARK.width, height: BENCHMARK.height });
    this.hud.setReport(null);
    this.refreshButtons();
  }

  private trackBenchmark(run: BenchmarkRun, frameMs: number, cpuMs: number, simMs: readonly number[]): void {
    run.add(frameMs, cpuMs, simMs);
    if (run.phase === 'done') this.endBenchmark(this.report(run.result()));
    else this.hud.setBanner(TEXT.benchmark[run.phase](run.secondsLeft));
  }

  private endBenchmark(report: string): void {
    this.benchmark = null;
    this.scene.setFixedSize(null);
    this.open(this.testSession('practice'));
    this.beginBattle();
    this.hud.setReport(report);
  }

  /** 必須在恢復原本解析度和場景之前呼叫，才會記錄測試時的資料 */
  private report(r: BenchmarkResult): string {
    const T = TEXT.report;
    const { battle } = this.session;
    const info = this.scene.info();
    const verdict = (ok: boolean): string => (ok ? T.pass : T.fail);
    const out: string[] = [
      T.title,
      T.fps(r.averageFps.toFixed(3), BENCHMARK.minAverageFps, verdict(r.fpsPass)),
      T.p95(r.frame.p95.toFixed(3), BENCHMARK.maxP95FrameMs, verdict(r.p95Pass)),
      T.slowest(r.frame.max.toFixed(3), r.frame.count),
      T.cpu(line(r.cpu)),
      T.sim(line(r.sim), r.sim.count),
      T.dropped(this.clock.droppedSeconds.toFixed(3)),
      T.build(BUILD_ID),
      T.scene(battle.units.length, battle.seed),
      T.screen(info.width, info.height, info.drawCalls, info.triangles),
      T.gpu(info.gpu),
      T.browser(navigator.userAgent),
      T.machine(navigator.hardwareConcurrency, window.devicePixelRatio),
      T.quality(TEXT.quality.levels[this.scene.getQuality()]),
    ];
    if (!import.meta.env.PROD) out.push(T.devBuild);
    return out.join('\n');
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const overlay = document.querySelector<HTMLElement>('#overlay')!;
try {
  // ?figures：單位外觀檢視，不載入戰鬥
  if (new URLSearchParams(window.location.search).has('figures')) void import('./figureViewer').then((m) => new m.FigureViewer(canvas, overlay));
  else {
    const frame = document.querySelector<HTMLElement>('#frame')!;
    const stage = document.querySelector<HTMLElement>('#stage')!;
    const scale = fitStage(frame, stage);
    // 場景物件的模型先開始載入；選單操作的這段時間通常就載好了（SPEC §10.5）
    void preloadSceneModels();
    const app = new App(canvas, overlay);
    app.setStageScale(scale);
    window.addEventListener('resize', () => app.setStageScale(fitStage(frame, stage)));
    app.start();
  }
} catch (e) {
  console.error(e);
  showFatal(overlay, e instanceof MapDataError ? `${TEXT.mapErrorTitle}：${TEXT.mapErrors[e.code]} ${JSON.stringify(e.detail)}` : TEXT.startError);
}
