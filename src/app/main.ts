import './style.css';
import { Controls } from '../input/controls';
import type { Battle } from '../sim/battle';
import { TICK_RATE } from '../sim/constants';
import type { TerrainHit } from '../sim/terrain/heightfield';
import { MapDataError } from '../sim/terrain/mapData';
import type { ButtonId } from '../ui/hud';
import { Hud, showFatal } from '../ui/hud';
import { TEXT } from '../ui/text';
import { CameraRig } from '../view/cameraRig';
import { SceneView } from '../view/sceneView';
import type { BenchmarkResult } from './benchmark';
import { BenchmarkRun } from './benchmark';
import { APP_CONFIG, BENCHMARK, BUILD_ID } from './config';
import { FrameClock } from './frameClock';
import { createP1Battle, P1_GROUP_SIZE, P1Patrol } from './p1Scenario';
import type { Summary } from './stats';
import { RollingSamples } from './stats';

/** 一幀超過這麼久（例如剛切回分頁），就不把整段時間補算回來（秒） */
const MAX_FRAME_SECONDS = 0.25;

function seedFromUrl(): number {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const seed = Number(raw);
  return raw && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? seed : APP_CONFIG.defaultSeed;
}

const line = (s: Summary): string => TEXT.report.summary(s.avg.toFixed(2), s.p95.toFixed(2), s.max.toFixed(2));

/** 把 sim、畫面、輸入和介面接起來 */
class App {
  private readonly seed = seedFromUrl();
  private battle: Battle = createP1Battle(this.seed);
  private patrol: P1Patrol | null = new P1Patrol();
  private readonly clock = new FrameClock(APP_CONFIG.maxStepsPerFrame);
  private readonly rig = new CameraRig(this.battle.terrain);
  private readonly scene: SceneView;
  private readonly controls: Controls;
  private readonly hud: Hud;
  private readonly frameStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private readonly cpuStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private readonly simStats = new RollingSamples(APP_CONFIG.rollingSamples);
  private benchmark: BenchmarkRun | null = null;
  private hover: TerrainHit | null = null;
  private lastFrame = 0;
  private lastHud = 0;

  constructor(canvas: HTMLCanvasElement, overlay: HTMLElement) {
    this.scene = new SceneView(canvas, this.battle, P1_GROUP_SIZE);
    this.hud = new Hud(overlay, (id) => this.onButton(id));
    this.controls = new Controls(canvas, {
      onGroundClick: (x, y) => this.orderTo(x, y),
      onZoom: (steps) => this.rig.zoom(steps),
      onPause: () => this.togglePause(),
      onSlow: () => this.toggleSlow(),
      onDebug: () => this.hud.toggleStats(),
    });
    window.addEventListener('resize', () => this.scene.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.benchmark) this.endBenchmark(TEXT.benchmark.hidden);
      // 分頁在背景時不計算；回來後從新的一幀開始，不把這段時間當成一幀
      this.lastFrame = 0;
    });
    this.refreshButtons();
  }

  start(): void {
    requestAnimationFrame((t) => this.frame(t));
  }

  // ───────────── 操作 ─────────────

  private onButton(id: ButtonId): void {
    if (id === 'benchmark') {
      if (this.benchmark) this.endBenchmark(TEXT.benchmark.cancelled);
      else this.startBenchmark();
      return;
    }
    if (id === 'pause') this.togglePause();
    else if (id === 'slow') this.toggleSlow();
    else if (id === 'patrol') this.patrol = this.patrol ? null : new P1Patrol();
    else if (id === 'restart') this.restart();
    else this.rig.reset();
    this.refreshButtons();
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

  private orderTo(ndcX: number, ndcY: number): void {
    this.scene.setCamera(this.rig.pose());
    const hit = this.scene.pickGround(ndcX, ndcY, this.battle.terrain);
    if (!hit) {
      this.hud.showToast(TEXT.offMap);
      return;
    }
    this.patrol = null;
    this.battle.enqueue({ type: 'move', unitIds: this.battle.units.map((u) => u.id), point: { x: hit.point.x, y: hit.point.y } });
    this.scene.showOrder(hit);
    this.refreshButtons();
  }

  private restart(): void {
    // 單位數量和地形都固定，所以可以沿用同一個場景
    this.battle = createP1Battle(this.seed);
    this.patrol = new P1Patrol();
    this.clock.reset();
    this.simStats.clear();
    this.scene.showOrder(null);
  }

  private refreshButtons(): void {
    const busy = this.benchmark !== null;
    const b = TEXT.buttons;
    this.hud.setButton('pause', this.clock.paused ? b.resume : b.pause, busy || !APP_CONFIG.allowPause);
    this.hud.setButton('slow', this.clock.speed === 1 ? b.slow : b.normal, busy);
    this.hud.setButton('patrol', this.patrol ? b.patrolOff : b.patrolOn, busy);
    this.hud.setButton('restart', b.restart, busy);
    this.hud.setButton('camera', b.camera, busy);
    this.hud.setButton('benchmark', busy ? b.cancel : b.benchmark);
    if (!busy) this.hud.setBanner(this.clock.paused ? TEXT.paused : null);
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
    const at = this.controls.hoverNdc;
    this.hover = at ? this.scene.pickGround(at.x, at.y, this.battle.terrain) : null;
    this.scene.showHover(this.hover);
    this.scene.render(this.battle, this.clock.alpha);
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
      for (const c of this.patrol?.commands(this.battle) ?? []) this.battle.enqueue(c);
      for (const e of this.battle.step()) if (e.type === 'commandRejected') this.hud.showToast(TEXT.rejected[e.reason]);
      const cost = performance.now() - t;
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
    this.hud.setRow('fps', TEXT.live.fps(fps.toFixed(1), frame.p95.toFixed(2)));
    this.hud.setRow('cpu', line(this.cpuStats.summary()));
    this.hud.setRow('sim', line(this.simStats.summary()));
    this.hud.setRow('time', TEXT.live.time((this.battle.tick / TICK_RATE).toFixed(1), this.battle.tick));
    this.hud.setRow('build', BUILD_ID);
    this.hud.setRow('seed', String(this.battle.seed));
    this.hud.setRow('hash', this.battle.hash());
    this.hud.setRow('hover', p ? TEXT.live.point(p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2)) : TEXT.none);
    this.hud.setRow('dropped', TEXT.live.seconds(this.clock.droppedSeconds.toFixed(2)));
  }

  // ───────────── 畫面效能測試（SPEC §14） ─────────────

  private startBenchmark(): void {
    this.clock.paused = false;
    this.clock.speed = 1;
    this.restart();
    this.rig.reset();
    this.controls.enabled = false;
    this.scene.setFixedSize({ width: BENCHMARK.width, height: BENCHMARK.height });
    this.hud.setReport(null);
    this.benchmark = new BenchmarkRun();
    this.refreshButtons();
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
    this.hud.setReport(report);
    this.refreshButtons();
  }

  /** 必須在恢復原本解析度之前呼叫，才會記錄測試時的大小 */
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
