import type { ChainId, WorldBattle, WorldNodeId } from '../roster/data/worldMap';
import { WORLD_NODES, WORLD_ROADS, WORLD_RULES } from '../roster/data/worldMap';
import type { BattleGains, Warband } from '../roster/warband';
import { everyone, newWarband, settleBattle } from '../roster/warband';
import type { Trip, WorldHappening, WorldState } from '../roster/worldMap';
import { arrive, blockedReason, ended, fogged, happeningAt, hashRandom, newWorld, planTrip, resolve, retreat, roadBetween, roadDays } from '../roster/worldMap';
import type { BattleView } from '../sim/battle';
import type { Dialog, DialogAction } from '../ui/dialog';
import { el } from '../ui/dom';
import type { TitleItem } from '../ui/titleScreen';
import { TEXT } from '../ui/text';
import type { MapNodeView, MapRoadView } from '../ui/worldMapView';
import { WorldMapView } from '../ui/worldMapView';
import { WORLD_TEXT } from '../ui/worldText';
import type { FlowHost, LevelRun } from './campaignFlow';
import { createSetupBattle } from './levelBattle';
import { objectiveText } from './objectiveText';
import { worldBattle } from './worldBattles';
import { battleGains, prepBody, setups, warResults } from './warbandFlow';

/** 這一場打完後要做什麼 */
type Pending =
  | { readonly kind: 'road'; readonly trip: Trip; readonly world: WorldState; readonly start: Warband }
  | { readonly kind: 'event'; readonly happening: WorldHappening; readonly world: WorldState; readonly start: Warband };

/** 開局的種子：網址可以指定 ?worldSeed=，否則每次不同（只在介面層用亂數） */
function worldSeed(): number {
  const raw = new URLSearchParams(window.location.search).get('worldSeed');
  const n = raw === null ? NaN : Number(raw);
  return Number.isSafeInteger(n) ? n : Math.floor(Math.random() * 1_000_000);
}

const W = WORLD_TEXT;
const placeName = (id: WorldNodeId): string => W.nodes[id];

/**
 * 世界地圖原型（SPEC §23）：在地圖上選路、推進天數、遇到事件和遭遇戰。
 * 只放在記憶體裡，不存檔；關掉頁面就重來。
 */
export class WorldFlow {
  private world: WorldState | null = null;
  private warband: Warband | null = null;
  private readonly view: WorldMapView;

  constructor(
    private readonly dialog: Dialog,
    private readonly host: FlowHost,
    private readonly showMenu: () => void,
    private readonly summary: (view: BattleView, run: LevelRun) => (string | Node)[],
  ) {
    this.view = new WorldMapView(host.overlay);
  }

  /** 入口選單「試玩」裡的項目 */
  menuItems(): TitleItem[] {
    const w = this.world;
    if (!w) return [{ id: 'world-start', text: W.title, note: W.menuNote, run: () => this.begin() }];
    return [
      { id: 'world-resume', text: W.menuContinue(Math.min(w.day, WORLD_RULES.lastDay)), note: W.menuNote, run: () => this.showMap() },
      { id: 'world-restart', text: W.menuRestart, run: () => this.confirmRestart() },
    ];
  }

  /** 回到選單時把地圖收起來 */
  hide(): void {
    this.view.hide();
  }

  private confirmRestart(): void {
    this.dialog.show(W.menuRestart, [W.restartConfirm], [
      { id: 'world-restart-no', text: TEXT.menu.back, primary: true, run: () => this.showMenu() },
      { id: 'world-restart-yes', text: W.restartYes, run: () => this.begin() },
    ]);
  }

  private begin(): void {
    this.world = newWorld(worldSeed());
    this.warband = newWarband();
    this.showMap();
    this.dialog.show(W.title, [...W.intro], [{ id: 'world-intro-ok', text: W.ok, primary: true, run: () => this.dialog.close() }]);
  }

  private get renown(): number {
    return this.warband?.purse.renown ?? 0;
  }

  private quit(): void {
    this.view.hide();
    this.showMenu();
  }

  // ───────────── 地圖 ─────────────

  private showMap(): void {
    const w = this.world;
    if (!w) return this.showMenu();
    this.host.showMenuScreen();
    this.dialog.close();
    if (ended(w)) return this.ending();
    const nodes: MapNodeView[] = WORLD_NODES.map((n) => ({
      id: n.id,
      name: placeName(n.id),
      at: n.at,
      here: n.id === w.at,
      blocked: n.blocked === true,
      rumor: this.rumorsAt(n.id).length > 0,
      lines: this.nodeLines(n.id),
      go: this.goText(n.id),
    }));
    const roads: MapRoadView[] = WORLD_ROADS.map((r) => {
      const a = WORLD_NODES.find((n) => n.id === r.a)!;
      const b = WORLD_NODES.find((n) => n.id === r.b)!;
      const why = blockedReason(w, r, this.renown);
      return { a: a.at, b: b.at, fog: fogged(w, r), locked: why === 'renown' || why === 'fogHeart', days: roadDays(w, r) };
    });
    const heart = WORLD_NODES.find((n) => n.blocked);
    this.view.show(
      {
        title: W.title,
        status: [W.day(w.day, WORLD_RULES.lastDay), W.renown(this.renown)],
        nodes,
        roads,
        fogHeart: heart?.at ?? null,
      },
      { onGo: (id) => this.travel(id as WorldNodeId), onPrep: () => this.prep(), onQuit: () => this.quit(), prepText: W.prep, quitText: W.quit },
    );
  }

  /** 傳到這個地點的消息（還沒結束的才畫記號） */
  private rumorsAt(node: WorldNodeId): ChainId[] {
    const w = this.world!;
    return (Object.keys(w.rumors) as ChainId[]).filter((c) => w.placed[c].node === node && w.rumors[c]!.news !== 'done');
  }

  private nodeLines(node: WorldNodeId): string[] {
    const w = this.world!;
    const def = WORLD_NODES.find((n) => n.id === node)!;
    if (def.blocked) return [W.fogHeart];
    const lines: string[] = [];
    if (node === w.at) lines.push(W.here);
    else {
      const road = roadBetween(w.at, node);
      if (!road) lines.push(W.notAdjacent);
      else {
        lines.push(fogged(w, road) ? W.fogRoad : W.clearRoad);
        if (blockedReason(w, road, this.renown) === 'renown') lines.push(W.needRenown(road.renown ?? 0));
      }
    }
    const news = (Object.keys(w.rumors) as ChainId[]).filter((c) => w.placed[c].node === node);
    if (news.length === 0) lines.push(W.noNews);
    for (const c of news) {
      const r = w.rumors[c]!;
      lines.push(`${W.heard(w.day - r.day)}${W.rumors[c][r.news](placeName(node))}`);
    }
    return lines;
  }

  private goText(node: WorldNodeId): string | null {
    const w = this.world!;
    const road = roadBetween(w.at, node);
    if (!road || blockedReason(w, road, this.renown) !== null) return null;
    return W.go(roadDays(w, road));
  }

  // ───────────── 移動 ─────────────

  private travel(to: WorldNodeId): void {
    const w = this.world;
    const band = this.warband;
    if (!w || !band) return;
    const trip = planTrip(w, to, this.renown);
    if (!trip) return;
    if (trip.encounterDay === null) {
      this.world = arrive(w, trip);
      return this.arrived();
    }
    // 路上遇到怪物：一定要打（隊伍沒有人可以上場時直接退回）
    const E = W.events.encounter;
    if (band.bands.length === 0) {
      this.world = retreat(w, trip);
      return this.notice(E.title, [W.defeatRoad(placeName(trip.from))]);
    }
    this.view.hide();
    this.fight('encounter', E.title, [...E.body], { kind: 'road', trip, world: w, start: band });
  }

  /** 走到地點：天數到了就結束，否則看看這裡發生什麼事 */
  private arrived(): void {
    const w = this.world!;
    if (ended(w)) return this.ending();
    // 先把地圖更新到抵達後的樣子，事件的視窗蓋在上面
    this.showMap();
    const h = happeningAt(w, w.at);
    if (!h) return;
    const band = this.warband!;
    if (!h.event.battle) {
      // 沒有戰鬥的事件（例如太晚到渡口）：看到就結束
      this.world = resolve(w, h.chain, h.late, false);
      const t = W.events.ferryLate;
      return this.notice(t.title, [...t.body]);
    }
    const kind = h.event.battle;
    const title = this.eventTitle(kind);
    const body = this.eventBody(kind, h);
    const actions: DialogAction[] = [];
    if (band.bands.length > 0) actions.push({ id: 'world-fight', text: W.fight, primary: true, run: () => this.fight(kind, title, body, { kind: 'event', happening: h, world: w, start: band }) });
    else body.push(el('p', 'warning', TEXT.warband.needBand));
    actions.push({ id: 'world-leave', text: W.leave, primary: actions.length === 0, run: () => this.showMap() });
    this.dialog.show(title, body, actions);
  }

  private eventTitle(kind: WorldBattle): string {
    return W.events[kind].title;
  }

  private eventBody(kind: WorldBattle, h: WorldHappening): (string | Node)[] {
    if (kind === 'butcher') return [...W.events.butcher.body[h.variant]];
    return [...W.events[kind].body];
  }

  private notice(title: string, body: (string | Node)[]): void {
    this.showMap();
    this.dialog.show(title, body, [{ id: 'world-ok', text: W.ok, primary: true, run: () => this.showMap() }]);
  }

  // ───────────── 戰鬥 ─────────────

  private fight(kind: WorldBattle, title: string, story: (string | Node)[], pending: Pending): void {
    const w = pending.start;
    const level = worldBattle(kind, hashRandom(pending.world.seed, pending.world.day, 11));
    const created = createSetupBattle(level, setups(w), this.host.seed);
    const deployed = [...created.soldiers.values()];
    const run: LevelRun = {
      ...created,
      index: 0,
      level,
      deployment: { levelIndex: 0, nextId: w.nextId, deployed },
      trial: true,
      bands: true,
      title,
      after: (r) => this.result(r, pending),
    };
    this.view.hide();
    this.host.loadLevel(run);
    const fielded = everyone(w).length - w.reserve.length;
    const body = [
      ...story,
      el('h2', '', TEXT.objective.title),
      el('ol', 'roster', ...level.objectives.map((o) => el('li', '', objectiveText(o)))),
      TEXT.bands.mine(`${fielded} 人，${w.bands.length} 組`),
      el('p', 'note', TEXT.briefing.paused),
    ];
    this.dialog.show(title, body, [
      {
        id: 'begin',
        text: TEXT.briefing.start,
        primary: true,
        run: () => {
          this.dialog.close();
          this.host.beginBattle();
        },
      },
    ]);
  }

  private result(run: LevelRun, pending: Pending): void {
    const view = run.battle;
    const outcome = view.outcome;
    if (!outcome) return;
    // 只處理目前這一輪的這一場（重新開始後舊的戰鬥結果不算）
    if (this.world !== pending.world || this.warband !== pending.start) return this.showMap();
    const body = this.summary(view, run);
    if (outcome === 'victory') {
      const results = warResults(view, run);
      const gained = battleGains(view, run);
      const joins = pending.kind === 'event' && !pending.happening.late ? (pending.happening.event.joins ?? []) : [];
      const gains: BattleGains = { gold: gained.gold, joined: [...gained.joined, ...joins] };
      // 傷勢完全回復、沒有糧餉（設計師在 2026-12-07 決定）：只結算傷亡、晉升和加入的人
      this.warband = settleBattle(pending.start, results, gains, { gold: 0, renown: WORLD_RULES.renownPerWin });
      body.push(el('p', 'highlight', W.renownGain(WORLD_RULES.renownPerWin)));
      if (pending.kind === 'road') {
        this.world = arrive(pending.world, pending.trip);
        body.push(el('p', '', W.events.encounter.won));
        return this.dialog.show(`${TEXT.result.outcome[outcome]}：${run.title ?? ''}`, body, [{ id: 'world-ok', text: W.ok, primary: true, run: () => this.arrivedAfterBattle() }]);
      }
      const h = pending.happening;
      this.world = resolve(pending.world, h.chain, h.late, true);
      body.push(el('p', 'highlight', this.wonText(h)));
    } else {
      // 輸了：隊伍不變（傷勢完全回復）；路上輸了退回出發的地方
      if (pending.kind === 'road') {
        this.world = retreat(pending.world, pending.trip);
        body.push(el('p', 'note', W.defeatRoad(placeName(pending.trip.from))));
      } else body.push(el('p', 'note', W.defeatEvent));
    }
    this.dialog.show(`${TEXT.result.outcome[outcome]}：${run.title ?? ''}`, body, [{ id: 'world-ok', text: W.ok, primary: true, run: () => this.showMap() }]);
  }

  /** 遭遇戰打贏後才走到目的地 */
  private arrivedAfterBattle(): void {
    this.host.showMenuScreen();
    this.dialog.close();
    this.arrived();
  }

  private wonText(h: WorldHappening): string {
    const kind = h.event.battle;
    if (kind === 'butcher') return W.events.butcher.won[h.variant];
    if (kind === 'manor' || kind === 'ruins' || kind === 'ferry') return W.events[kind].won;
    return W.events.encounter.won;
  }

  // ───────────── 整備和結束 ─────────────

  private prep(): void {
    const band = this.warband;
    if (!band) return;
    this.view.hide();
    const body = prepBody(band, (next) => {
      if (next) this.warband = next;
      this.prep();
    }, false);
    this.dialog.show(W.prep, body, [{ id: 'world-back', text: W.ok, primary: true, run: () => this.showMap() }], true);
  }

  private ending(): void {
    const w = this.world!;
    const E = W.ending;
    const line = (c: ChainId): string => E[c][w.outcomes[c] ?? 'none'];
    this.view.hide();
    this.dialog.show(E.title, [E.body(WORLD_RULES.lastDay), ...(['manor', 'ferry', 'butcher'] as const).map(line)], [
      { id: 'world-again', text: W.menuRestart, primary: true, run: () => this.begin() },
      { id: 'world-menu', text: W.quit, run: () => this.quit() },
    ]);
  }
}

