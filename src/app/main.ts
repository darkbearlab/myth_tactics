import './style.css';
import type { ScreenPoint } from '../input/controls';
import { Controls } from '../input/controls';
import type { KeyAction } from '../input/keys';
import { orderFromDrag } from '../input/orderDrag';
import { unitAt, unitsInBox } from '../input/screenPick';
import { Selection } from '../input/selection';
import type { MovePreview } from '../sim/battle';
import type { MoveCommand } from '../sim/commands';
import { TICK_RATE } from '../sim/constants';
import type { FormationId } from '../sim/data/formations';
import { RANK_ORDER } from '../sim/data/units';
import type { HaltReason, SimEvent } from '../sim/events';
import type { Vec2 } from '../sim/math';
import type { TerrainHit } from '../sim/terrain/heightfield';
import { MapDataError } from '../sim/terrain/mapData';
import type { UnitView } from '../sim/unit';
import type { ButtonId } from '../ui/hud';
import { Hud, showFatal } from '../ui/hud';
import { TEXT } from '../ui/text';
import { CameraRig } from '../view/cameraRig';
import { SceneView } from '../view/sceneView';
import type { BenchmarkResult } from './benchmark';
import { BenchmarkRun } from './benchmark';
import { APP_CONFIG, BENCHMARK, BUILD_ID } from './config';
import { FrameClock } from './frameClock';
import type { Scenario, ScenarioId } from './p2Scenarios';
import { createScenario } from './p2Scenarios';
import type { Summary } from './stats';
import { RollingSamples } from './stats';

/** 一幀超過這麼久（例如剛切回分頁），就不把整段時間補算回來（秒） */
const MAX_FRAME_SECONDS = 0.25;

const FORMATION_KEYS: Partial<Record<KeyAction, FormationId>> = { line: 'line', loose: 'loose', column: 'column' };

function seedFromUrl(): number {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const seed = Number(raw);
  return raw && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? seed : APP_CONFIG.defaultSeed;
}

const line = (s: Summary): string => TEXT.report.summary(s.avg.toFixed(2), s.p95.toFixed(2), s.max.toFixed(2));

/** 把 sim、畫面、輸入和介面接起來 */
class App {
  private readonly seed = seedFromUrl();
  private scenario: Scenario = createScenario('practice', this.seed);
  private readonly clock = new FrameClock(APP_CONFIG.maxStepsPerFrame);
  private readonly rig = new CameraRig(this.scenario.battle.terrain);
  private readonly selection = new Selection();
  private readonly scene: SceneView;
  private readonly controls: Controls;
  private readonly hud: Hud;
  private readonly frameStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private readonly cpuStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private readonly simStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private formation: FormationId = 'line';
  /** 右鍵按下時的地面位置，以及拖曳時最後一次指到的地面；鏡頭移動也不會改變起點 */
  private orderStart: Vec2 | null = null;
  private orderEnd: Vec2 | null = null;
  private benchmark: BenchmarkRun | null = null;
  /** 效能測試結束後要回到哪個場景 */
  private scenarioBeforeBenchmark: ScenarioId = 'practice';
  private hover: TerrainHit | null = null;
  private lastFrame = 0;
  private lastHud = 0;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLElement) {
    this.scene = new SceneView(canvas, this.battle);
    this.hud = new Hud(
      overlay,
      {
        onButton: (id) => this.onButton(id),
        onScenario: (id) => this.load(id),
        onFormation: (id) => this.setFormation(id),
        onOverlay: (id, on) => this.scene.setOverlay(id, on),
      },
      (id) => this.scene.isOverlayOn(id),
    );
    this.controls = new Controls(canvas, {
      onClick: (p, shift) => this.selection.click(unitAt(this.ownOnScreen(), p), shift),
      onBox: (box, shift) => this.selection.box(unitsInBox(this.ownOnScreen(), box), shift),
      onOrderStart: (p) => this.startOrder(p),
      onOrderEnd: (p) => this.finishOrder(p),
      onOrderCancel: () => this.clearOrder(),
      onZoom: (steps) => this.rig.zoom(steps),
      onAction: (action) => this.onAction(action),
      onGroup: (slot, save) => this.onGroup(slot, save),
    });
    window.addEventListener('resize', () => this.scene.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.benchmark) this.endBenchmark(TEXT.benchmark.hidden);
      // 分頁在背景時不計算；回來後從新的一幀開始，不把這段時間當成一幀
      this.lastFrame = 0;
    });
    this.refreshButtons();
  }

  private get battle(): Scenario['battle'] {
    return this.scenario.battle;
  }

  start(): void {
    requestAnimationFrame((t) => this.frame(t));
  }

  // ───────────── 場景與按鈕 ─────────────

  private load(id: ScenarioId): void {
    this.scenario = createScenario(id, this.seed);
    this.selection.reset();
    this.clearOrder();
    this.clock.reset();
    this.simStats.clear();
    this.scene.setUnits(this.battle);
    this.refreshButtons();
  }

  private onButton(id: ButtonId): void {
    if (id === 'benchmark') {
      if (this.benchmark) this.endBenchmark(TEXT.benchmark.cancelled);
      else this.startBenchmark();
    } else if (id === 'pause') this.togglePause();
    else if (id === 'slow') this.toggleSlow();
    else if (id === 'restart') this.load(this.scenario.id);
    else this.rig.reset();
  }

  private onAction(action: KeyAction): void {
    const formation = FORMATION_KEYS[action];
    if (formation) this.setFormation(formation);
    else if (action === 'pause') this.togglePause();
    else if (action === 'slow') this.toggleSlow();
    else if (action === 'debug') this.hud.toggleStats();
    else if ((action === 'stop' || action === 'hold') && this.canOrder()) {
      this.battle.enqueue({ type: action, team: 'player', unitIds: this.selection.ids });
    }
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
    this.hud.setScenario(this.scenario.id, busy);
    this.hud.setFormation(this.formation, busy);
    this.hud.setButton('pause', this.clock.paused ? b.resume : b.pause, busy || !APP_CONFIG.allowPause);
    this.hud.setButton('slow', this.clock.speed === 1 ? b.slow : b.normal, busy);
    this.hud.setButton('restart', b.restart, busy);
    this.hud.setButton('camera', b.camera, busy);
    this.hud.setButton('benchmark', busy ? b.cancel : b.benchmark);
    if (!busy) this.hud.setBanner(this.clock.paused ? TEXT.paused : null);
  }

  // ───────────── 選取與下令 ─────────────

  private ownOnScreen(): ReturnType<SceneView['screenUnits']> {
    return this.scene.screenUnits(this.battle, this.clock.alpha).filter((s) => this.battle.unit(s.id)?.team === 'player');
  }

  private onGroup(slot: number, save: boolean): void {
    if (save) this.hud.showToast(this.selection.saveGroup(slot) ? TEXT.groupSaved(slot, this.selection.size) : TEXT.groupNeedsUnits);
    else if (!this.selection.recallGroup(slot)) this.hud.showToast(TEXT.groupEmpty(slot));
  }

  /** 不能下令時顯示原因 */
  private canOrder(): boolean {
    if (this.scenario.driver) this.hud.showToast(TEXT.stressLocked);
    else if (this.selection.size === 0) this.hud.showToast(TEXT.rejected.noUnits);
    else return true;
    return false;
  }

  /** 設定之後移動使用的陣型；選取多人時，也會立刻在原地變換 */
  private setFormation(id: FormationId): void {
    this.formation = id;
    this.refreshButtons();
    if (this.scenario.driver || this.selection.size < 2) return;
    this.battle.enqueue({ type: 'setFormation', team: 'player', unitIds: this.selection.ids, facing: null, formation: id, width: null });
  }

  private groundAt(p: ScreenPoint | null): TerrainHit | null {
    return p ? this.scene.pickGround(p.x, p.y, this.battle.terrain) : null;
  }

  private clearOrder(): void {
    this.orderStart = null;
    this.orderEnd = null;
  }

  private startOrder(p: ScreenPoint): void {
    if (!this.canOrder()) return;
    const hit = this.groundAt(p);
    if (!hit) {
      this.hud.showToast(TEXT.offMap);
      return;
    }
    this.orderStart = { x: hit.point.x, y: hit.point.y };
    this.orderEnd = this.orderStart;
  }

  /** 更新拖曳終點；拖到地圖外時，保留最後一次指到的地面 */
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

  private finishOrder(p: ScreenPoint): void {
    this.dragOrderTo(p);
    const cmd = this.orderCommand();
    this.clearOrder();
    if (cmd) this.battle.enqueue(cmd);
  }

  /** 拖曳中的站位預覽；只查詢，不會改變戰鬥 */
  private preview(): { preview: MovePreview | null; rejectedAt: Vec2 | null } {
    const cmd = this.orderCommand();
    if (!cmd) return { preview: null, rejectedAt: null };
    const preview = this.battle.preview(cmd);
    const onMap = this.battle.terrain.contains(cmd.point.x, cmd.point.y);
    return { preview, rejectedAt: preview.ok || !onMap ? null : cmd.point };
  }

  private showEvents(events: readonly SimEvent[]): void {
    const halted = new Map<HaltReason, number>();
    for (const e of events) {
      if (e.type === 'commandRejected') this.hud.showToast(TEXT.rejected[e.reason]);
      else if (e.type === 'unitHalted' && this.battle.unit(e.unitId)?.team === 'player') {
        halted.set(e.reason, (halted.get(e.reason) ?? 0) + 1);
      }
    }
    if (halted.size > 0) this.hud.showToast([...halted].map(([reason, n]) => TEXT.halted[reason](n)).join('；'));
  }

  // ───────────── 每一幀 ─────────────

  private frame(now: number): void {
    const started = performance.now();
    const frameMs = this.lastFrame > 0 ? now - this.lastFrame : 0;
    this.lastFrame = now;
    const seconds = Math.min(frameMs / 1000, MAX_FRAME_SECONDS);

    const input = this.controls.cameraInput();
    this.rig.pan(input.right, input.forward, seconds);
    this.rig.rotate(input.rotate, seconds);
    const simMs = this.advance(seconds);

    this.scene.setCamera(this.rig.pose());
    this.hover = this.benchmark ? null : this.groundAt(this.controls.pointer);
    this.dragOrderTo(this.controls.pointer);
    this.hud.setBox(this.controls.selectionBox);
    this.scene.render(this.battle, this.clock.alpha, { selected: this.selection.ids, hover: this.hover, ...this.preview() });
    this.updateHud(now);

    const cpuMs = performance.now() - started;
    if (frameMs > 0) {
      this.frameStats.push(frameMs);
      this.cpuStats.push(cpuMs);
      if (this.benchmark) this.trackBenchmark(this.benchmark, frameMs, cpuMs, simMs);
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  /** 推進需要的拍數，回傳每一拍的耗時 */
  private advance(seconds: number): number[] {
    const out: number[] = [];
    for (let i = this.clock.advance(seconds); i > 0; i--) {
      const t = performance.now();
      for (const c of this.scenario.driver?.commands(this.battle) ?? []) this.battle.enqueue(c);
      const events = this.battle.step();
      const cost = performance.now() - t;
      this.showEvents(events);
      out.push(cost);
      this.simStats.push(cost);
    }
    return out;
  }

  private updateHud(now: number): void {
    if (now - this.lastHud < APP_CONFIG.hudIntervalMs) return;
    this.lastHud = now;
    const frame = this.frameStats.summary();
    const fps = frame.avg > 0 ? 1000 / frame.avg : 0;
    const p = this.hover?.point;
    const s = this.battle.pathStats;
    const L = TEXT.live;
    this.hud.setRow('fps', L.fps(fps.toFixed(1), frame.p95.toFixed(2)));
    this.hud.setRow('cpu', line(this.cpuStats.summary()));
    this.hud.setRow('sim', line(this.simStats.summary()));
    this.hud.setRow('time', L.time((this.battle.tick / TICK_RATE).toFixed(1), this.battle.tick));
    this.hud.setRow('build', BUILD_ID);
    this.hud.setRow('seed', String(this.battle.seed));
    this.hud.setRow('hash', this.battle.hash());
    this.hud.setRow('hover', p ? L.point(p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2)) : TEXT.none);
    this.hud.setRow('dropped', L.seconds(this.clock.droppedSeconds.toFixed(2)));
    this.hud.setRow('paths', L.paths(this.battle.pathsPending, s.completed, s.failed, s.nodesMaxTick));
    this.hud.setRow('reasons', L.reasons(s.reasons.order, s.reasons.detour, s.reasons.stuck));
    this.hud.setSelection(this.selectionLines());
  }

  private selectionLines(): string[] {
    const units = this.selection.ids.map((id) => this.battle.unit(id)).filter((u): u is UnitView => u !== undefined);
    const T = TEXT.selection;
    if (units.length === 0) return [T.none];
    const count = (test: (u: UnitView) => boolean): number => units.filter(test).length;
    const parts = RANK_ORDER.map((k) => [k, count((u) => u.def.kind === k)] as const)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${TEXT.kinds[k]} ${n}`);
    return [
      T.count(units.length, parts.join('、')),
      T.state(count((u) => u.braced), count((u) => u.holding), count((u) => u.groupId !== null || u.target !== null)),
    ];
  }

  // ───────────── 畫面效能測試（SPEC §14） ─────────────

  private startBenchmark(): void {
    this.scenarioBeforeBenchmark = this.scenario.id;
    this.clock.paused = false;
    this.clock.speed = 1;
    this.benchmark = new BenchmarkRun();
    this.load('stress');
    this.rig.reset();
    // 拉遠鏡頭，讓 100 個單位盡量都在畫面內
    this.rig.zoom(100);
    this.controls.enabled = false;
    this.scene.setFixedSize({ width: BENCHMARK.width, height: BENCHMARK.height });
    this.hud.setReport(null);
  }

  private trackBenchmark(run: BenchmarkRun, frameMs: number, cpuMs: number, simMs: readonly number[]): void {
    run.add(frameMs, cpuMs, simMs);
    if (run.phase === 'done') this.endBenchmark(this.report(run.result()));
    else this.hud.setBanner(TEXT.benchmark[run.phase](run.secondsLeft));
  }

  private endBenchmark(report: string): void {
    this.benchmark = null;
    this.controls.enabled = true;
    this.scene.setFixedSize(null);
    this.rig.reset();
    this.hud.setReport(report);
    this.load(this.scenarioBeforeBenchmark);
  }

  /** 必須在恢復原本解析度和場景之前呼叫，才會記錄測試時的資料 */
  private report(r: BenchmarkResult): string {
    const T = TEXT.report;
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
      T.scene(this.battle.units.length, this.battle.seed),
      T.screen(info.width, info.height, info.drawCalls, info.triangles),
      T.gpu(info.gpu),
      T.browser(navigator.userAgent),
      T.machine(navigator.hardwareConcurrency, window.devicePixelRatio),
    ];
    if (!import.meta.env.PROD) out.push(T.devBuild);
    return out.join('\n');
  }
}

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const overlay = document.querySelector<HTMLElement>('#overlay')!;
try {
  new App(canvas, overlay).start();
} catch (e) {
  console.error(e);
  showFatal(overlay, e instanceof MapDataError ? `${TEXT.mapErrorTitle}：${TEXT.mapErrors[e.code]} ${JSON.stringify(e.detail)}` : TEXT.startError);
}
