import type { Campaign, Deployment, Soldier, SoldierResult } from '../roster/roster';
import { TOWN_SAMPLE_BANDS, TRIAL_BANDS } from '../roster/data/bands';
import { RECRUITS } from '../roster/data/force';
import { acceptVictory, deploy, newCampaign, promote, standardCampaign } from '../roster/roster';
import type { BattleView } from '../sim/battle';
import type { LevelDef } from '../sim/data/levels';
import { BAND_TRIAL, BAND_TRIAL_DARK, LEVELS, SCRIPT_SAMPLE, TOWN_SAMPLE, WOOD_SAMPLE } from '../sim/data/levels';
import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER } from '../sim/data/units';
import type { Dialog, DialogAction } from '../ui/dialog';
import { button, definitions, el } from '../ui/dom';
import type { TitleGroup } from '../ui/titleScreen';
import { TitleScreen } from '../ui/titleScreen';
import type { PaintChoice, Quality } from '../view/viewConfig';
import { QUALITIES } from '../view/viewConfig';
import type { TestScenarioName } from '../ui/text';
import { personalName } from '../ui/names';
import { HEROES } from '../roster/data/heroes';
import { TEXT } from '../ui/text';
import type { LevelBattle } from './levelBattle';
import { createBandBattle, createLevelBattle, recruitResults, soldierResults } from './levelBattle';
import { DEV_MODE } from './devMode';
import { objectiveText } from './objectiveText';
import type { CampaignSave, WarbandSave } from './save';
import type { WarbandRun } from './warbandFlow';
import { WarbandFlow } from './warbandFlow';
import { WorldFlow } from './worldFlow';
import { EncounterFlow } from './encounterFlow';
import { KnightFlow } from './knightFlow';
import type { EncounterId } from '../sim/data/encounters';

/** 目前進行的關卡；trial 代表單獨試玩，不影響戰役 */
export interface LevelRun extends LevelBattle {
  readonly index: number;
  readonly level: LevelDef;
  readonly deployment: Deployment;
  readonly trial: boolean;
  /** 分組制（SPEC §17）；分組試驗和戰役骨架都是 */
  readonly bands: boolean;
  /** 戰鬥中顯示的名稱；沒有時用關卡名稱 */
  readonly title?: string;
  /** 戰役骨架的一場（SPEC §18） */
  readonly warband?: WarbandRun;
  /** 遭遇戰（SPEC §24） */
  readonly encounter?: EncounterId;
  /** 結算畫面「再打一次」要做的事（騎士的系列關卡，SPEC §25）；沒有時依關卡種類決定 */
  readonly again?: () => void;
}

export interface FlowHost {
  /** 載入戰鬥並顯示在背景；要等玩家關閉說明後才開始 */
  loadLevel(run: LevelRun): void;
  loadTest(id: TestScenarioName): void;
  /** 關閉視窗後開始操作；戰鬥會先暫停 */
  beginBattle(): void;
  /** 回到選單前，清除目前的戰鬥介面 */
  showMenuScreen(): void;
  /** 開啟單位外觀檢視 */
  openFigures(): void;
  /** 畫質；設定會記在這台電腦上 */
  readonly quality: { get(): Quality; set(q: Quality): void };
  /** 小兵也顯示動作條（SPEC §7.6） */
  readonly soldierBars: { get(): boolean; set(on: boolean): void };
  readonly unitBlocks: { get(): boolean; set(on: boolean): void };
  readonly meshFigures: { get(): boolean; set(on: boolean): void };
  /** 厚塗濾鏡（SPEC §10） */
  readonly paint: { get(): PaintChoice; set(choice: PaintChoice): void };
  /** 畫面上的版本編號 */
  readonly buildId: string;
  readonly seed: number;
  /** 放過場畫面的地方 */
  readonly overlay: HTMLElement;
}

type KindCounts = Readonly<Partial<Record<UnitKind, number>>>;

const total = (kinds: KindCounts): number => RANK_ORDER.reduce((n, k) => n + (kinds[k] ?? 0), 0);

function describe(kinds: KindCounts): string {
  return RANK_ORDER.filter((k) => (kinds[k] ?? 0) > 0)
    .map((k) => `${TEXT.kinds[k]} ${kinds[k]}`)
    .join('、');
}

const enemyCount = (level: LevelDef): number => level.enemies.reduce((n, e) => n + total(e.kinds), 0);

function countSoldiers(soldiers: readonly Soldier[]): KindCounts {
  const out: Partial<Record<UnitKind, number>> = {};
  for (const s of soldiers) if (!s.hero) out[s.kind] = (out[s.kind] ?? 0) + 1;
  return out;
}

/** 我方兵力：騎士和英雄寫稱號，小兵依兵種計數（騎士不算進兵種，設計師在 2026-12-09 要求） */
function describeForces(soldiers: readonly Soldier[]): string {
  const heroes = soldiers.flatMap((s) => (s.hero ? [TEXT.heroes[s.hero]] : []));
  return [...heroes, describe(countSoldiers(soldiers))].filter(Boolean).join('、');
}

/** 英雄顯示名稱，一般士兵顯示兵種和編號 */
/** 小兵只寫兵種，不加編號（設計師在 2026-12-07 要求）；英雄寫名字 */
/** 小兵寫「兵種 名字」；騎士和其他英雄只有稱號（SPEC §19.9） */
export const soldierName = (s: Soldier): string => {
  // 騎士和關鍵人物只寫稱號；有名字的隨行人員和小兵一樣寫「稱號 名字」（設計師在 2026-12-07 決定）
  if (s.hero && !HEROES[s.hero].named) return TEXT.heroes[s.hero];
  return TEXT.named(s.hero ? TEXT.heroes[s.hero] : TEXT.kinds[s.kind], personalName(s.id));
};

/** 分組試驗的名稱；全黑版本另外標示 */
export const bandTitle = (level: LevelDef): string => (level.view?.fog === 'black' ? TEXT.bands.titleDark : TEXT.bands.title);

/** 選單 → 關卡說明 → 戰鬥 → 結算 → 下一關（SPEC §9） */
export class CampaignFlow {
  private readonly warband: WarbandFlow;
  private readonly world: WorldFlow;
  private readonly encounters: EncounterFlow;
  private readonly knights: KnightFlow;
  private readonly title: TitleScreen;

  constructor(
    private readonly dialog: Dialog,
    private readonly save: CampaignSave,
    private readonly host: FlowHost,
    warbandSave: WarbandSave,
    lineupSave: WarbandSave,
  ) {
    this.title = new TitleScreen(host.overlay);
    this.warband = new WarbandFlow(dialog, warbandSave, host, () => this.showMenu(), (view, run) =>
      this.summary(view, run, soldierResults(view, run.soldiers)),
    );
    this.world = new WorldFlow(dialog, host, () => this.showMenu());
    this.encounters = new EncounterFlow(dialog, lineupSave, host, () => this.showMenu());
    this.knights = new KnightFlow(dialog, lineupSave, host, () => this.showMenu());
  }

  private get campaign(): Campaign {
    return this.save.campaign;
  }

  // ───────────── 選單 ─────────────

  showMenu(): void {
    this.host.showMenuScreen();
    this.dialog.close();
    this.world.hide();
    const T = TEXT.titleMenu;
    const B = TEXT.bands;
    // 之後的關卡都以分組制為主；舊的五關戰役封存，收在「其他」（設計師在 2026-12-04 決定）
    const groups: TitleGroup[] = [
      this.warband.titleGroup(),
      {
        title: T.trial,
        items: [
          ...this.world.menuItems(),
          { id: 'band-trial', text: B.menuTitle, note: T.bandTrialNote, run: () => this.openBandTrial(false) },
          { id: 'band-trial-dark', text: T.bandDark, note: T.bandDarkNote, run: () => this.openBandTrial(true) },
          { id: 'town-sample', text: T.townSample, note: T.townSampleNote, run: () => this.openTownSample() },
          { id: 'script-sample', text: T.scriptSample, note: T.scriptSampleNote, run: () => this.openScriptSample() },
          { id: 'wood-sample', text: T.woodSample, note: T.woodSampleNote, run: () => this.openWoodSample() },
        ],
      },
      this.encounters.titleGroup(),
      this.knights.titleGroup(),
      {
        title: T.more,
        items: [
          { id: 'figures', text: T.figures, note: T.figuresNote, run: () => this.host.openFigures() },
          { id: 'settings', text: T.settings, run: () => this.showSettings() },
          { id: 'help', text: T.help, run: () => this.showHelp() },
          // 封存的五關和技術測試只在開發模式出現（2026-12-07 去除開發中的味道）
          ...(DEV_MODE
            ? [
                { id: 'archived', text: TEXT.menu.archivedTitle, run: () => this.showArchived() },
                { id: 'tests', text: TEXT.menu.testsTitle, run: () => this.showTests() },
              ]
            : []),
        ],
      },
    ];
    this.title.show(TEXT.title, T.subtitle, groups, T.footer(this.host.buildId));
  }

  /** 子頁面的「返回」按鈕 */
  private get back(): DialogAction {
    return { id: 'title-back', text: TEXT.titleMenu.back, primary: true, run: () => this.showMenu() };
  }

  private showSettings(): void {
    const T = TEXT.titleMenu;
    const select = el('select');
    select.dataset.id = 'title-quality';
    for (const q of QUALITIES) {
      const option = el('option', '', TEXT.quality.levels[q]);
      option.value = q;
      select.append(option);
    }
    select.value = this.host.quality.get();
    select.addEventListener('change', () => this.host.quality.set(select.value as Quality));
    const bars = el('input');
    bars.type = 'checkbox';
    bars.dataset.id = 'title-soldier-bars';
    bars.checked = this.host.soldierBars.get();
    bars.addEventListener('change', () => this.host.soldierBars.set(bars.checked));
    const paint = el('select');
    paint.dataset.id = 'title-paint';
    for (const [id, name] of Object.entries(TEXT.paint.choices)) {
      const option = el('option');
      option.value = id;
      option.textContent = name;
      paint.append(option);
    }
    paint.value = this.host.paint.get();
    paint.addEventListener('change', () => this.host.paint.set(paint.value as PaintChoice));
    const blocks = el('input');
    blocks.type = 'checkbox';
    blocks.dataset.id = 'title-unit-blocks';
    blocks.checked = this.host.unitBlocks.get();
    blocks.addEventListener('change', () => this.host.unitBlocks.set(blocks.checked));
    const meshes = el('input');
    meshes.type = 'checkbox';
    meshes.dataset.id = 'title-mesh-figures';
    meshes.checked = this.host.meshFigures.get();
    meshes.addEventListener('change', () => this.host.meshFigures.set(meshes.checked));
    this.dialog.show(T.settings, [
      el('label', 'ground-level', TEXT.quality.label, select),
      el('label', 'ground-level', bars, TEXT.soldierBars),
      el('label', 'ground-level', TEXT.paint.label, paint),
      el('label', 'ground-level', blocks, TEXT.unitBlocks),
      el('label', 'ground-level', meshes, TEXT.meshFigures),
      el('p', 'note', T.qualityNote),
    ], [this.back]);
  }

  private showHelp(): void {
    this.dialog.show(TEXT.titleMenu.help, [definitions('help', TEXT.help), el('h2', '', TEXT.titleMenu.legend), definitions('help', TEXT.legend)], [this.back], true);
  }

  private showArchived(): void {
    const M = TEXT.menu;
    const c = this.campaign;
    const body: (string | Node)[] = [el('p', 'note', M.archivedNote), M.intro];
    if (this.save.status === 'outdated') body.push(el('p', 'warning', M.outdated));
    if (this.save.status === 'broken') body.push(el('p', 'warning', M.broken));
    if (this.save.status === 'unavailable') body.push(el('p', 'warning', M.unavailable));
    if (c.levelIndex >= LEVELS.length) body.push(el('p', 'highlight', M.complete));
    body.push(
      el('ol', 'levels', ...LEVELS.map((level, i) => this.levelRow(level, i))),
      el('p', 'note', M.trialNote),
      this.roster(),
      button('reset', M.reset, () => this.confirmReset()),
    );
    this.dialog.show(M.archivedTitle, body, [this.back], true);
  }

  private showTests(): void {
    const M = TEXT.menu;
    const tests = (Object.keys(M.tests) as TestScenarioName[]).map((id) =>
      button(`test-${id}`, M.tests[id], () => {
        this.host.loadTest(id);
        this.dialog.close();
        this.host.beginBattle();
      }),
    );
    this.dialog.show(M.testsTitle, [el('div', 'buttons three', ...tests)], [this.back]);
  }

  private levelRow(level: LevelDef, i: number): HTMLElement {
    const M = TEXT.menu;
    const current = this.campaign.levelIndex;
    const state = i < current ? M.done : i === current ? M.next : M.locked;
    const info = el(
      'div',
      'level-info',
      el('strong', '', M.levelTitle(i, TEXT.levels[level.id].name)),
      el('span', 'level-state', state),
      el('div', 'level-forces', M.forces(level.width, level.height, enemyCount(level))),
    );
    const actions = el('div', 'level-actions');
    if (i === current) actions.append(button(`start-${i}`, M.start, () => this.openLevel(i, false), 'primary'));
    actions.append(button(`trial-${i}`, M.trial, () => this.openLevel(i, true)));
    return el('li', i === current ? 'current' : '', info, actions);
  }

  private roster(): HTMLElement {
    const M = TEXT.menu;
    const { soldiers } = this.campaign;
    const lines = RANK_ORDER.flatMap((kind) => {
      const list = soldiers.filter((s) => s.kind === kind);
      if (list.length === 0) return [];
      const ranks = TEXT.rank
        .map((name, level) => [name, list.filter((s) => s.level === level).length] as const)
        .filter(([, n]) => n > 0)
        .map(([name, n]) => `${name} ${n}`)
        .join('、');
      return [el('li', '', M.roster(TEXT.kinds[kind], list.length, ranks))];
    });
    return el('section', '', el('h2', '', M.rosterTitle(soldiers.length)), el('ul', 'roster', ...lines));
  }

  private confirmReset(): void {
    const M = TEXT.menu;
    this.dialog.show(M.reset, [M.resetConfirm], [
      { id: 'reset-no', text: M.back, primary: true, run: () => this.showArchived() },
      {
        id: 'reset-yes',
        text: M.resetYes,
        run: () => {
          this.save.update(newCampaign());
          this.showArchived();
        },
      },
    ]);
  }

  // ───────────── 開戰 ─────────────

  /** 建立戰鬥並顯示關卡說明；每次都從開戰前的名冊開始。單獨試玩使用標準兵力。 */
  private openLevel(index: number, trial: boolean): void {
    const level = LEVELS[index]!;
    const deployment = deploy(trial ? standardCampaign(index) : this.campaign);
    const run: LevelRun = { ...createLevelBattle(level, deployment, this.host.seed), index, level, deployment, trial, bands: false };
    this.host.loadLevel(run);
    const B = TEXT.briefing;
    const info = TEXT.levels[level.id];
    const veterans = deployment.deployed.filter((s) => s.battles > 0).length;
    const body = [
      ...(trial ? [el('p', 'highlight', B.trial)] : []),
      info.hint,
      el('h2', '', TEXT.objective.title),
      el('ol', 'roster', ...level.objectives.map((o) => el('li', '', objectiveText(o)))),
      B.mine(describeForces(deployment.deployed)),
      ...(veterans > 0 ? [B.veterans(veterans)] : []),
      B.foes(enemyCount(level), level.enemies.length),
      B.tips,
      el('p', 'note', B.paused),
    ];
    this.dialog.show(TEXT.menu.levelTitle(index, info.name), body, [
      {
        id: 'begin',
        text: B.start,
        primary: true,
        run: () => {
          this.dialog.close();
          this.host.beginBattle();
        },
      },
      { id: 'back', text: TEXT.menu.back, run: () => this.showMenu() },
    ]);
  }

  /** 分組試驗（SPEC §17）：固定編組，不讀也不寫戰役進度 */
  /** dark 是 true 時使用全黑迷霧的版本（SPEC §3.6） */
  private openBandTrial(dark: boolean): void {
    const B = TEXT.bands;
    const level = dark ? BAND_TRIAL_DARK : BAND_TRIAL;
    const created = createBandBattle(level, TRIAL_BANDS, this.host.seed);
    const deployed = [...created.soldiers.values()];
    const deployment: Deployment = { levelIndex: 0, nextId: deployed.length + 1, deployed };
    const run: LevelRun = { ...created, index: 0, level, deployment, trial: true, bands: true };
    this.host.loadLevel(run);
    const body = [
      el('p', 'highlight', TEXT.briefing.trial),
      ...B.briefing,
      el('h2', '', TEXT.objective.title),
      el('ol', 'roster', ...BAND_TRIAL.objectives.map((o) => el('li', '', objectiveText(o)))),
      B.mine(describeForces(deployed)),
      TEXT.briefing.foes(enemyCount(BAND_TRIAL), BAND_TRIAL.enemies.length),
      el('p', 'note', TEXT.briefing.paused),
    ];
    this.dialog.show(bandTitle(level), body, [
      {
        id: 'begin',
        text: TEXT.briefing.start,
        primary: true,
        run: () => {
          this.dialog.close();
          this.host.beginBattle();
        },
      },
      { id: 'back', text: TEXT.menu.back, run: () => this.showMenu() },
    ]);
  }

  /** 城鎮建築的樣品（SPEC §3.9）：沒有敵人，只是看建築和火光 */
  private openTownSample(): void {
    const T = TEXT.titleMenu;
    this.openSample(TOWN_SAMPLE, T.townSample, T.townSampleBody);
  }

  /** 腳本樣品（SPEC §22）：次要任務、互動、門、援軍和英雄加入 */
  private openScriptSample(): void {
    const T = TEXT.titleMenu;
    this.openSample(SCRIPT_SAMPLE, T.scriptSample, T.scriptSampleBody);
  }

  /** 地城樣品（SPEC §22.13）：障眼法的樹林、符石、恢復泉和對話 */
  private openWoodSample(): void {
    const T = TEXT.titleMenu;
    this.openSample(WOOD_SAMPLE, T.woodSample, T.woodSampleBody);
  }

  /** 樣品地圖：第一關的編組，首席騎士帶 4 個人 */
  private openSample(level: LevelDef, title: string, lines: readonly string[]): void {
    const created = createBandBattle(level, TOWN_SAMPLE_BANDS, this.host.seed);
    const deployed = [...created.soldiers.values()];
    const deployment: Deployment = { levelIndex: 0, nextId: deployed.length + 1, deployed };
    const run: LevelRun = { ...created, index: 0, level, deployment, trial: true, bands: true, title };
    this.host.loadLevel(run);
    this.dialog.show(title, [...lines.map((t) => el('p', '', t)), el('p', 'note', TEXT.briefing.paused)], [
      {
        id: 'begin',
        text: TEXT.briefing.start,
        primary: true,
        run: () => {
          this.dialog.close();
          this.host.beginBattle();
        },
      },
      { id: 'back', text: TEXT.menu.back, run: () => this.showMenu() },
    ]);
  }

  /** 離開前先確認；戰鬥途中不存檔 */
  confirmLeave(resume: () => void): void {
    const L = TEXT.leave;
    this.dialog.show(L.title, [L.body], [
      {
        id: 'leave-no',
        text: L.no,
        primary: true,
        run: () => {
          this.dialog.close();
          resume();
        },
      },
      { id: 'leave-yes', text: L.yes, run: () => this.showMenu() },
    ]);
  }

  // ───────────── 結算 ─────────────

  showResult(run: LevelRun): void {
    const view = run.battle;
    const outcome = view.outcome;
    if (!outcome) return;
    if (run.warband) return this.warband.showResult(run, run.warband);
    const R = TEXT.result;
    const results = soldierResults(view, run.soldiers);
    const body: (string | Node)[] = [...this.summary(view, run, results)];
    const won = outcome === 'victory';
    const recruits = RECRUITS[run.index + 1];
    if (won && !run.trial && recruits) body.push(el('p', 'highlight', R.next(results.filter((r) => r.survived).length, total(recruits))));
    body.push(el('p', 'note', run.trial ? R.trialNote : won ? R.pending : R.defeatNote));
    const actions: DialogAction[] = [];
    const retry = {
      id: 'retry',
      text: run.trial ? R.again : R.retry,
      run: () =>
        run.again ? run.again() : run.encounter ? this.encounters.open(run.encounter) : run.level === TOWN_SAMPLE ? this.openTownSample() : run.level === SCRIPT_SAMPLE ? this.openScriptSample() : run.level === WOOD_SAMPLE ? this.openWoodSample() : run.bands ? this.openBandTrial(run.level.view?.fog === 'black') : this.openLevel(run.index, run.trial),
    };
    if (won && !run.trial) {
      actions.push({ id: 'accept', text: R.accept, primary: true, run: () => this.accept(run, results) }, retry);
    } else actions.push({ ...retry, primary: true });
    // 勝利但還沒接受時離開，等於放棄這次結果
    actions.push({ id: 'menu', text: R.menu, run: () => this.showMenu() });
    const name = run.title ?? (run.bands ? bandTitle(run.level) : TEXT.menu.levelTitle(run.index, TEXT.levels[run.level.id].name));
    this.dialog.show(`${R.outcome[outcome]}：${name}`, body, actions);
  }

  private summary(view: BattleView, run: LevelRun, results: readonly SoldierResult[]): (string | Node)[] {
    const R = TEXT.result;
    const seconds = Math.round(view.tick / 30);
    const byId = new Map(results.map((r) => [r.id, r]));
    const { deployed } = run.deployment;
    // 戰鬥中由腳本加入的人也算進生還和陣亡（SPEC §22）
    const joined = recruitResults(view, run.recruits);
    const fallen = [...deployed.filter((s) => !byId.get(s.id)?.survived), ...joined.filter((r) => !r.survived).map((r) => r.soldier)];
    const fielded = deployed.length + joined.length;
    const grown = deployed.filter((s) => {
      const r = byId.get(s.id);
      return r?.survived && promote(s, r.merit).level > s.level;
    });
    let dealt = 0;
    let friendly = 0;
    let taken = 0;
    for (const u of view.everyone) {
      if (u.team === 'player') {
        dealt += u.record.damageDealt;
        friendly += u.record.friendlyDamage;
      } else taken += u.record.damageDealt;
    }
    const names = (list: readonly Soldier[]): string => list.map(soldierName).join('、');
    // 只有獲勝時，潰散的人才有歸隊或失蹤的結果
    const bandLines = run.bands && view.outcome === 'victory' ? [this.routedLine(view, run)] : [];
    return [
      ...bandLines,
      R.time(Math.floor(seconds / 60), seconds % 60),
      R.survivors(fielded - fallen.length, fielded),
      R.damage(dealt, taken),
      R.friendly(friendly),
      fallen.length > 0 ? R.fallen(names(fallen)) : R.noneFallen,
      grown.length > 0 ? R.promoted(names(grown)) : R.nonePromoted,
    ];
  }

  /** 潰散後還活著的人：撤離型目標算失蹤，其他算歸隊（SPEC §17.6） */
  private routedLine(view: BattleView, run: LevelRun): string {
    const B = TEXT.bands;
    const routed = view.everyone.filter((u) => u.team === 'player' && u.status === 'active' && u.routed);
    if (routed.length === 0) return B.noneRouted;
    const list = routed.flatMap((u) => run.soldiers.get(u.id) ?? run.recruits.get(u.id) ?? []).map(soldierName).join('、');
    const escape = run.level.objectives.some((o) => o.type === 'escape');
    return escape ? B.missing(list) : B.back(list);
  }

  private accept(run: LevelRun, results: readonly SoldierResult[]): void {
    this.save.update(acceptVictory(this.campaign, run.deployment, results));
    this.showMenu();
  }
}
