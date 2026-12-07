import type { Purse } from '../roster/data/campaign';
import { HEROES } from '../roster/data/heroes';
import type { ChainId, TownId, WorldBattle, WorldNodeId } from '../roster/data/worldMap';
import { TOWNS, WORLD_NODES, WORLD_REWARDS, WORLD_ROADS, WORLD_RULES } from '../roster/data/worldMap';
import type { WarResult, Warband } from '../roster/warband';
import { affordable, hire, newWarband, pay, settleBattle } from '../roster/warband';
import type { Encounter, Trip, WorldHappening, WorldState } from '../roster/worldMap';
import {
  arrive,
  baseDays,
  blockedReason,
  buyIntel,
  canImprove,
  companionsAt,
  ended,
  fogged,
  happeningAt,
  hasRecruited,
  helped,
  hireSpecial,
  improveRoad,
  isRetaken,
  newWorld,
  openRoad,
  otherEnd,
  planTrip,
  recruitCompanion,
  resolve,
  retake,
  retreat,
  roadBetween,
  roadDays,
  roadsAt,
  specialLeft,
  townDef,
} from '../roster/worldMap';
import type { Dialog, DialogAction } from '../ui/dialog';
import { button, el } from '../ui/dom';
import type { TitleItem } from '../ui/titleScreen';
import { TEXT } from '../ui/text';
import type { MapAction, MapNodeView, MapRoadView } from '../ui/worldMapView';
import { WorldMapView } from '../ui/worldMapView';
import { WORLD_TEXT } from '../ui/worldText';
import type { FlowHost } from './campaignFlow';
import { prepBody } from './warbandFlow';

/** 這一場打完後要做什麼 */
type Pending =
  | { readonly kind: 'road'; readonly trip: Trip; readonly world: WorldState; readonly start: Warband }
  | { readonly kind: 'event'; readonly happening: WorldHappening; readonly world: WorldState; readonly start: Warband }
  | { readonly kind: 'retake'; readonly town: TownId; readonly world: WorldState; readonly start: Warband };

/** 開局的種子：網址可以指定 ?worldSeed=，否則每次不同（只在介面層用亂數） */
function worldSeed(): number {
  const raw = new URLSearchParams(window.location.search).get('worldSeed');
  const n = raw === null ? NaN : Number(raw);
  return Number.isSafeInteger(n) ? n : Math.floor(Math.random() * 1_000_000);
}

const W = WORLD_TEXT;
const T = W.town;
const placeName = (id: WorldNodeId): string => W.nodes[id];
const isTown = (id: WorldNodeId): id is TownId => TOWNS.some((t) => t.id === id);

/**
 * 世界地圖原型（SPEC §23）：在地圖上選路、推進天數、遇到事件、平民的故事和遭遇戰，收復城鎮。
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

  private get purse(): Purse {
    return this.warband?.purse ?? { gold: 0, renown: 0 };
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
      town: isTown(n.id) ? (isRetaken(w, n.id) ? 'retaken' : 'fallen') : null,
      actions: this.nodeActions(n.id),
    }));
    const roads: MapRoadView[] = WORLD_ROADS.map((r) => {
      const a = WORLD_NODES.find((n) => n.id === r.a)!;
      const b = WORLD_NODES.find((n) => n.id === r.b)!;
      const why = blockedReason(w, r);
      return { a: a.at, b: b.at, fog: fogged(w, r), locked: why === 'renown' || why === 'fogHeart', days: roadDays(w, r) };
    });
    const heart = WORLD_NODES.find((n) => n.blocked);
    this.view.show(
      {
        title: W.title,
        status: [W.day(w.day, WORLD_RULES.lastDay), `${W.gold(this.purse.gold)}　${W.renown(this.purse.renown)}`],
        nodes,
        roads,
        fogHeart: heart?.at ?? null,
      },
      { onPrep: () => this.prep(), onQuit: () => this.quit(), prepText: W.prep, quitText: W.quit },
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
        if (blockedReason(w, road) === 'renown') lines.push(W.needRenown(road.renown ?? 0));
      }
    }
    if (isTown(node)) lines.push(isRetaken(w, node) ? T.retaken : T.fallen);
    const news = (Object.keys(w.rumors) as ChainId[]).filter((c) => w.placed[c].node === node);
    if (news.length === 0) lines.push(W.noNews);
    for (const c of news) {
      const r = w.rumors[c]!;
      lines.push(`${W.heard(w.day - r.day)}${W.rumors[c][r.news](placeName(node))}`);
    }
    return lines;
  }

  private nodeActions(node: WorldNodeId): MapAction[] {
    const w = this.world!;
    const acts: MapAction[] = [];
    if (node === w.at && isTown(node)) {
      if (isRetaken(w, node)) acts.push({ id: 'world-town', text: T.enter, primary: true, run: () => this.townMenu() });
      else acts.push({ id: 'world-retake', text: T.retake(W.difficulty[townDef(node)!.retake]), primary: true, disabled: this.warband!.bands.length === 0, run: () => this.retakeCamp(node) });
    }
    const road = roadBetween(w.at, node);
    if (!road) return acts;
    const why = blockedReason(w, road);
    if (why === null) acts.push({ id: 'world-go', text: W.go(roadDays(w, road)), primary: true, run: () => this.travel(node) });
    else if (why === 'renown') {
      const cost = { gold: 0, renown: road.renown ?? 0 };
      acts.push({
        id: 'world-open',
        text: W.openRoad(cost.renown),
        disabled: !affordable(this.purse, cost),
        run: () => this.spend(cost, (x) => openRoad(x, road)),
      });
    }
    return acts;
  }

  /** 付錢並改變世界；付不起就不做 */
  private spend(cost: Purse, change: (w: WorldState) => WorldState, then: () => void = () => this.showMap()): void {
    const paid = this.warband && pay(this.warband, cost);
    if (!paid || !this.world) return;
    this.warband = paid;
    this.world = change(this.world);
    then();
  }

  // ───────────── 移動 ─────────────

  private travel(to: WorldNodeId): void {
    const w = this.world;
    const band = this.warband;
    if (!w || !band) return;
    const trip = planTrip(w, to);
    if (!trip) return;
    const e = trip.encounter;
    if (!e) {
      this.world = arrive(w, trip);
      return this.arrived();
    }
    if (e.kind === 'story') return this.story(trip, e);
    // 路上遇到怪物：一定要打（隊伍沒有人可以上場時直接退回）
    const E = W.events.encounter;
    if (band.bands.length === 0) {
      this.world = retreat(w, trip);
      return this.notice(E.title, [W.defeatRoad(placeName(trip.from))]);
    }
    this.fight(E.title, [...E.body], { kind: 'road', trip, world: w, start: band }, WORLD_REWARDS.hostile, E.won);
  }

  /** 平民的故事：可以幫忙，也可以不管 */
  private story(trip: Trip, e: Extract<Encounter, { kind: 'story' }>): void {
    const w = this.world!;
    const band = this.warband!;
    const S = W.stories[e.story];
    const prize = WORLD_REWARDS.story[e.difficulty];
    const body: (string | Node)[] = [...S.body, el('p', 'note', W.storyNote(W.difficulty[e.difficulty])), el('p', 'note', W.reward(prize.gold, prize.renown))];
    const go = (): void => {
      this.world = arrive(w, trip);
      this.arrivedAfterBattle();
    };
    const helpRun = (): void => {
      if (e.battle) return this.fight(S.title, S.body, { kind: 'road', trip, world: w, start: band }, prize, S.won, true);
      // 沒有戰鬥的故事：直接給獎勵
      this.warband = { ...band, purse: { gold: band.purse.gold + prize.gold, renown: band.purse.renown + prize.renown } };
      this.world = helped(arrive(w, trip));
      this.dialog.show(S.title, [S.won, el('p', 'highlight', W.reward(prize.gold, prize.renown))], [{ id: 'world-ok', text: W.ok, primary: true, run: () => this.arrivedAfterBattle() }]);
    };
    const actions: DialogAction[] = [];
    if (!e.battle || band.bands.length > 0) actions.push({ id: 'world-help', text: W.help, primary: true, run: helpRun });
    actions.push({ id: 'world-ignore', text: W.ignore, primary: actions.length === 0, run: go });
    this.showMap();
    this.dialog.show(S.title, body, actions);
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
    if (band.bands.length > 0)
      actions.push({ id: 'world-fight', text: W.fight, primary: true, run: () => this.fight(title, body, { kind: 'event', happening: h, world: w, start: band }, WORLD_REWARDS.event, this.wonText(h)) });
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

  // ───────────── 城鎮（SPEC §23.7） ─────────────

  private retakeCamp(town: TownId): void {
    const w = this.world!;
    const band = this.warband!;
    const d = townDef(town)!.retake;
    const prize = WORLD_REWARDS.retake[d];
    const body: (string | Node)[] = [...T.campBody, el('p', 'note', W.storyNote(W.difficulty[d])), el('p', 'note', W.reward(prize.gold, prize.renown))];
    this.dialog.show(T.campTitle(placeName(town)), body, [
      { id: 'world-fight', text: W.fight, primary: true, run: () => this.fight(T.campTitle(placeName(town)), T.campBody, { kind: 'retake', town, world: w, start: band }, prize, T.retakeWon(placeName(town))) },
      { id: 'world-leave', text: W.leave, run: () => this.showMap() },
    ]);
  }

  /** 收復的城鎮：酒館（特殊兵種用金幣、隨行人員用聲望）、情報、整修道路 */
  private townMenu(): void {
    const w = this.world!;
    const band = this.warband!;
    const town = w.at;
    const def = townDef(town);
    if (!def || !isRetaken(w, def.id)) return this.showMap();
    const row = (text: string, label: string, enabled: boolean, run: () => void): HTMLElement => {
      const b = button(`town-${text}`, label, run);
      b.disabled = !enabled;
      return el('li', '', el('span', '', text), b);
    };
    const specials = def.tavern.map((o) => {
      const left = specialLeft(w, o.kind);
      const cost = { gold: o.gold, renown: 0 };
      return row(T.special(TEXT.kinds[o.kind], o.gold, left), T.hire, left > 0 && affordable(band.purse, cost), () => {
        const next = hire(band, { kind: o.kind }, cost);
        if (!next) return;
        this.warband = next;
        this.world = hireSpecial(w, o.kind);
        this.townMenu();
      });
    });
    const companions = companionsAt(w, def.id).map((c) => {
      const cost = { gold: 0, renown: c.renown };
      const done = hasRecruited(w, c.hero);
      return row(T.companion(TEXT.heroes[c.hero], c.renown), done ? T.joined : T.invite, !done && affordable(band.purse, cost), () => {
        const next = hire(band, { kind: HEROES[c.hero].kind, hero: c.hero }, cost);
        if (!next) return;
        this.warband = next;
        this.world = recruitCompanion(w, c.hero);
        this.townMenu();
      });
    });
    const intelCost = { gold: WORLD_RULES.intel.gold, renown: 0 };
    const roads = roadsAt(town)
      .filter((r) => blockedReason(w, r) === null)
      .map((r) => {
        const cost = { gold: 0, renown: WORLD_RULES.roadWork.renown };
        const can = canImprove(w, r);
        return row(T.roadLine(placeName(otherEnd(r, town)), baseDays(w, r)), can ? T.improve(cost.renown, WORLD_RULES.roadWork.days) : T.roadDone, can && affordable(band.purse, cost), () =>
          this.spend(cost, (x) => improveRoad(x, r), () => this.townMenu()),
        );
      });
    const body: (string | Node)[] = [
      el('p', 'highlight', `${W.gold(band.purse.gold)}　${W.renown(band.purse.renown)}`),
      el('h2', '', T.tavernTitle),
      specials.length > 0 ? el('ul', 'prep-list', ...specials) : el('p', 'note', T.noSpecial),
      el('p', 'note', T.capNote),
      el('h2', '', T.companionsTitle),
      companions.length > 0 ? el('ul', 'prep-list', ...companions) : el('p', 'note', T.noCompanion),
      el('h2', '', T.intelTitle),
      el('ul', 'prep-list', row(T.intelBody(intelCost.gold), T.buyIntel, affordable(band.purse, intelCost), () => this.spend(intelCost, buyIntel, () => this.intelReport()))),
      el('h2', '', T.roadTitle),
      el('ul', 'prep-list', ...roads),
    ];
    this.view.hide();
    this.dialog.show(placeName(town), body, [{ id: 'world-back', text: W.ok, primary: true, run: () => this.showMap() }], true);
  }

  /** 打聽到的消息：今天聽到的傳聞全部列出來 */
  private intelReport(): void {
    const w = this.world!;
    const today = (Object.keys(w.rumors) as ChainId[]).filter((c) => w.rumors[c]!.day === w.day);
    const lines = today.map((c) => W.rumors[c][w.rumors[c]!.news](placeName(w.placed[c].node)));
    this.notice(T.intelTitle, lines.length > 0 ? lines : [T.noIntel]);
  }

  // ───────────── 戰鬥 ─────────────

  /**
   * 原型先不接實際戰鬥（設計師在 2026-12-07 決定）：直接結算成勝利，出場的人都活著，
   * 參戰次數照算，沒有人立功。正式版再換成真的戰鬥。
   */
  private fight(title: string, story: readonly (string | Node)[], pending: Pending, prize: Purse, wonText: string, help = false): void {
    if (this.world !== pending.world || this.warband !== pending.start) return this.showMap();
    const w = pending.start;
    const results: WarResult[] = [
      ...w.bands.flatMap((b, i) => [b.captain, ...b.members].map((s) => ({ id: s.id, survived: true, merit: false, missing: false, band: i }))),
      ...w.companions.map((s) => ({ id: s.id, survived: true, merit: false, missing: false, band: null })),
    ];
    const joins = pending.kind === 'event' && !pending.happening.late ? (pending.happening.event.joins ?? []) : [];
    // 傷勢完全回復、沒有糧餉（設計師在 2026-12-07 決定）：結算參戰次數、獎勵和加入的人
    this.warband = settleBattle(w, results, { gold: 0, joined: joins }, prize);
    const body: (string | Node)[] = [...story, el('p', 'note', W.autoResolved), el('p', 'highlight', W.reward(prize.gold, prize.renown)), el('p', 'highlight', wonText)];
    const head = `${TEXT.result.outcome.victory}：${title}`;
    if (pending.kind === 'road') {
      this.world = arrive(help ? helped(pending.world) : pending.world, pending.trip);
      return this.dialog.show(head, body, [{ id: 'world-ok', text: W.ok, primary: true, run: () => this.arrivedAfterBattle() }]);
    }
    if (pending.kind === 'retake') this.world = retake(pending.world, pending.town);
    else this.world = resolve(pending.world, pending.happening.chain, pending.happening.late, true);
    this.dialog.show(head, body, [{ id: 'world-ok', text: W.ok, primary: true, run: () => this.showMap() }]);
  }

  /** 路上的事結束後才走到目的地 */
  private arrivedAfterBattle(): void {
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
    const towns = TOWNS.filter((t) => isRetaken(w, t.id)).length;
    this.view.hide();
    this.dialog.show(E.title, [E.body(WORLD_RULES.lastDay), ...(['manor', 'ferry', 'butcher'] as const).map(line), E.tally(towns, TOWNS.length, w.helped)], [
      { id: 'world-again', text: W.menuRestart, primary: true, run: () => this.begin() },
      { id: 'world-menu', text: W.quit, run: () => this.quit() },
    ]);
  }
}
