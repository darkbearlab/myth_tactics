import type { Campaign, Deployment, Soldier, SoldierResult } from '../roster/roster';
import { RECRUITS } from '../roster/data/force';
import { acceptVictory, deploy, newCampaign, promote, standardCampaign } from '../roster/roster';
import type { BattleView } from '../sim/battle';
import type { LevelDef } from '../sim/data/levels';
import { LEVELS } from '../sim/data/levels';
import type { UnitKind } from '../sim/data/units';
import { RANK_ORDER } from '../sim/data/units';
import type { Dialog, DialogAction } from '../ui/dialog';
import { button, el } from '../ui/dom';
import type { TestScenarioName } from '../ui/text';
import { TEXT } from '../ui/text';
import type { LevelBattle } from './levelBattle';
import { createLevelBattle, soldierResults } from './levelBattle';
import { objectiveText } from './objectiveText';
import type { CampaignSave } from './save';

/** 目前進行的關卡；trial 代表單獨試玩，不影響戰役 */
export interface LevelRun extends LevelBattle {
  readonly index: number;
  readonly level: LevelDef;
  readonly deployment: Deployment;
  readonly trial: boolean;
}

export interface FlowHost {
  /** 載入戰鬥並顯示在背景；要等玩家關閉說明後才開始 */
  loadLevel(run: LevelRun): void;
  loadTest(id: TestScenarioName): void;
  /** 關閉視窗後開始操作；戰鬥會先暫停 */
  beginBattle(): void;
  /** 回到選單前，清除目前的戰鬥介面 */
  showMenuScreen(): void;
  readonly seed: number;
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
  for (const s of soldiers) out[s.kind] = (out[s.kind] ?? 0) + 1;
  return out;
}

export const soldierName = (s: Soldier): string => TEXT.soldier(TEXT.kinds[s.kind], s.id);

/** 選單 → 關卡說明 → 戰鬥 → 結算 → 下一關（SPEC §9） */
export class CampaignFlow {
  constructor(
    private readonly dialog: Dialog,
    private readonly save: CampaignSave,
    private readonly host: FlowHost,
  ) {}

  private get campaign(): Campaign {
    return this.save.campaign;
  }

  // ───────────── 選單 ─────────────

  showMenu(): void {
    this.host.showMenuScreen();
    const M = TEXT.menu;
    const c = this.campaign;
    const body: (string | Node)[] = [M.intro];
    if (this.save.status === 'outdated') body.push(el('p', 'warning', M.outdated));
    if (this.save.status === 'broken') body.push(el('p', 'warning', M.broken));
    if (this.save.status === 'unavailable') body.push(el('p', 'warning', M.unavailable));
    if (c.levelIndex >= LEVELS.length) body.push(el('p', 'highlight', M.complete));
    body.push(el('ol', 'levels', ...LEVELS.map((level, i) => this.levelRow(level, i))), el('p', 'note', M.trialNote), this.roster());
    const tests = (Object.keys(M.tests) as TestScenarioName[]).map((id) =>
      button(`test-${id}`, M.tests[id], () => {
        this.host.loadTest(id);
        this.dialog.close();
        this.host.beginBattle();
      }),
    );
    body.push(el('details', '', el('summary', '', M.testsTitle), el('div', 'buttons three', ...tests)));
    this.dialog.show(TEXT.title, body, [{ id: 'reset', text: M.reset, run: () => this.confirmReset() }], true);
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
      { id: 'reset-no', text: M.back, primary: true, run: () => this.showMenu() },
      {
        id: 'reset-yes',
        text: M.resetYes,
        run: () => {
          this.save.update(newCampaign());
          this.showMenu();
        },
      },
    ]);
  }

  // ───────────── 開戰 ─────────────

  /** 建立戰鬥並顯示關卡說明；每次都從開戰前的名冊開始。單獨試玩使用標準兵力。 */
  private openLevel(index: number, trial: boolean): void {
    const level = LEVELS[index]!;
    const deployment = deploy(trial ? standardCampaign(index) : this.campaign);
    const run: LevelRun = { ...createLevelBattle(level, deployment, this.host.seed), index, level, deployment, trial };
    this.host.loadLevel(run);
    const B = TEXT.briefing;
    const info = TEXT.levels[level.id];
    const veterans = deployment.deployed.filter((s) => s.battles > 0).length;
    const body = [
      ...(trial ? [el('p', 'highlight', B.trial)] : []),
      info.hint,
      el('h2', '', TEXT.objective.title),
      el('ol', 'roster', ...level.objectives.map((o) => el('li', '', objectiveText(o)))),
      B.mine(describe(countSoldiers(deployment.deployed))),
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
    const R = TEXT.result;
    const results = soldierResults(view, run.soldiers);
    const body: (string | Node)[] = [...this.summary(view, run, results)];
    const won = outcome === 'victory';
    const recruits = RECRUITS[run.index + 1];
    if (won && !run.trial && recruits) body.push(el('p', 'highlight', R.next(results.filter((r) => r.survived).length, total(recruits))));
    body.push(el('p', 'note', run.trial ? R.trialNote : won ? R.pending : R.defeatNote));
    const actions: DialogAction[] = [];
    const retry = { id: 'retry', text: run.trial ? R.again : R.retry, run: () => this.openLevel(run.index, run.trial) };
    if (won && !run.trial) {
      actions.push({ id: 'accept', text: R.accept, primary: true, run: () => this.accept(run, results) }, retry);
    } else actions.push({ ...retry, primary: true });
    // 勝利但還沒接受時離開，等於放棄這次結果
    actions.push({ id: 'menu', text: R.menu, run: () => this.showMenu() });
    const name = TEXT.menu.levelTitle(run.index, TEXT.levels[run.level.id].name);
    this.dialog.show(`${R.outcome[outcome]}：${name}`, body, actions);
  }

  private summary(view: BattleView, run: LevelRun, results: readonly SoldierResult[]): (string | Node)[] {
    const R = TEXT.result;
    const seconds = Math.round(view.tick / 30);
    const byId = new Map(results.map((r) => [r.id, r]));
    const { deployed } = run.deployment;
    const fallen = deployed.filter((s) => !byId.get(s.id)?.survived);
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
    return [
      R.time(Math.floor(seconds / 60), seconds % 60),
      R.survivors(deployed.length - fallen.length, deployed.length),
      R.damage(dealt, taken),
      R.friendly(friendly),
      fallen.length > 0 ? R.fallen(names(fallen)) : R.noneFallen,
      grown.length > 0 ? R.promoted(names(grown)) : R.nonePromoted,
    ];
  }

  private accept(run: LevelRun, results: readonly SoldierResult[]): void {
    this.save.update(acceptVictory(this.campaign, run.deployment, results));
    this.showMenu();
  }
}
