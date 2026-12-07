import type { OfferDef } from '../roster/data/campaign';
import { STAGES } from '../roster/data/campaign';
import { HEROES } from '../roster/data/heroes';
import { hasMerit } from '../roster/roster';
import type { BattleGains, WarResult, WarSoldier, Warband } from '../roster/warband';
import { affordable, assign, buy, canLead, everyone, finished, left, makeCaptain, market, newWarband, reward, settle, toReserve } from '../roster/warband';
import type { BattleView } from '../sim/battle';
import type { LevelDef } from '../sim/data/levels';
import { BAND_TRIAL, BAND_TRIAL_DARK, CAPITAL } from '../sim/data/levels';
import type { Dialog } from '../ui/dialog';
import { button, el } from '../ui/dom';
import { playInterlude } from '../ui/interlude';
import { INTERLUDES } from '../ui/story';
import type { TitleGroup, TitleItem } from '../ui/titleScreen';
import { TEXT } from '../ui/text';
import type { FlowHost, LevelRun } from './campaignFlow';
import { soldierName } from './campaignFlow';
import type { BandSetup } from './levelBattle';
import { createSetupBattle } from './levelBattle';
import { objectiveText } from './objectiveText';
import type { WarbandSave } from './save';

const FIELDS = { capital: CAPITAL, trial: BAND_TRIAL, trialDark: BAND_TRIAL_DARK } as const;

/** 戰役骨架這一場的資訊（SPEC §18）：開戰時的隊伍，用來結算 */
export interface WarbandRun {
  readonly stage: number;
  readonly start: Warband;
}

/** 戰鬥結束後每名士兵的戰果；組號換回隊伍的索引 */
export function warResults(view: BattleView, run: LevelRun): WarResult[] {
  const escape = run.level.objectives.some((o) => o.type === 'escape');
  return view.everyone.flatMap((u) => {
    const s = run.soldiers.get(u.id);
    if (!s) return [];
    const survived = u.status === 'active';
    return [{ id: s.id, survived, merit: survived && hasMerit(u.record), missing: survived && u.routed && escape, band: u.band === null ? null : u.band - 1 }];
  });
}

/** 腳本帶來的收穫（SPEC §22）：完成的次要任務的金錢，以及戰鬥中加入、最後還在場而且沒有潰散的人 */
export function battleGains(view: BattleView, run: LevelRun): BattleGains {
  const gold = view.quests.filter((q) => q.state === 'done').reduce((sum, q) => sum + q.def.gold, 0);
  const joined = [...run.recruits].flatMap(([id, s]) => {
    const u = view.everyone.find((e) => e.id === id);
    return u?.status === 'active' && !u.routed ? [{ kind: s.kind, ...(s.hero ? { hero: s.hero } : {}) }] : [];
  });
  return { gold, joined };
}

/** 上場的分組；隊長本人不會潰散，傾向填投靠 */
export const setups = (w: Warband): BandSetup[] => [
  ...w.bands.map((b) => ({
    captain: { kind: b.captain.kind, rout: 'join' as const, soldier: b.captain },
    skill: b.skill,
    members: b.members.map((m) => ({ kind: m.kind, rout: m.rout, soldier: m })),
  })),
  // 同行者排在所有分組後面，各自一組
  ...w.companions.map((c) => ({ captain: { kind: c.kind, rout: 'join' as const, soldier: c }, skill: HEROES[c.hero!].skill, members: [], solo: true })),
];

type Change = (next: Warband | null) => void;

/** 整備的內容（SPEC §18.2）：金幣和聲望、徵兵、分組、同行者和預備隊；世界地圖也用（SPEC §23） */
export function prepBody(w: Warband, change: Change, withMarket: boolean): (string | Node)[] {
  const W = TEXT.warband;
  const body: (string | Node)[] = [
    el('p', 'highlight', W.purse(w.purse.gold, w.purse.renown)),
    ...(withMarket ? [el('h2', '', W.marketTitle), marketList(w, change)] : []),
    el('h2', '', W.bandsTitle),
    ...w.bands.map((_, i) => bandBox(w, i, change)),
    el('h2', '', W.companionsTitle),
    w.companions.length === 0 ? el('p', 'note', W.companionsEmpty) : el('ul', 'prep-list', ...w.companions.map((s) => el('li', 'prep-captain', el('span', '', soldierName(s))))),
    el('h2', '', W.reserveTitle(w.reserve.length)),
    w.reserve.length === 0 ? el('p', 'note', W.reserveEmpty) : el('ul', 'prep-list', ...w.reserve.map((s) => reserveRow(w, s, change))),
  ];
  if (w.bands.length === 0) body.push(el('p', 'warning', W.needBand));
  return body;
}

function marketList(w: Warband, change: Change): HTMLElement {
  const W = TEXT.warband;
  const offers = market(w);
  if (offers.length === 0) return el('p', 'note', W.marketEmpty);
  const row = (o: OfferDef): HTMLElement => {
    const n = left(w, o);
    const b = button(`buy-${o.id}`, W.buy, () => change(buy(w, o.id)));
    b.disabled = n <= 0 || !affordable(w.purse, o.price);
    const label = W.offer(TEXT.kinds[o.kind], W.price(o.price.gold, o.price.renown), n);
    return el('li', '', el('span', 'prep-tag', W.source[o.source]), el('span', '', label), b);
  };
  return el('ul', 'prep-list', ...offers.map(row));
}

/** 隊長本人不會潰散，所以不顯示潰散傾向 */
function line(s: WarSoldier, rout = true): string {
  // 騎士和英雄沒有等級；小兵加上參戰次數（設計師在 2026-12-07 要求：經歷只用統計數字）
  if (s.hero) return soldierName(s);
  const rank = s.battles > 0 ? `${TEXT.rank[s.level] ?? ''}，${TEXT.warband.battles(s.battles)}` : (TEXT.rank[s.level] ?? '');
  return rout ? TEXT.warband.soldierLine(soldierName(s), rank, TEXT.warband.rout[s.rout]) : `${soldierName(s)}（${rank}）`;
}

function bandBox(w: Warband, i: number, change: Change): HTMLElement {
  const W = TEXT.warband;
  const band = w.bands[i]!;
  const captain = el('li', 'prep-captain', el('span', '', TEXT.bands.captain(line(band.captain, false))), button(`disband-${i}`, W.captainToReserve, () => change(toReserve(w, band.captain.id))));
  const members = band.members.map((s) => el('li', '', el('span', '', line(s)), button(`reserve-${s.id}`, W.toReserve, () => change(toReserve(w, s.id)))));
  return el('div', 'prep-band', el('h3', '', W.bandTitle(i + 1, band.captain.hero ? soldierName(band.captain) : TEXT.kinds[band.captain.kind], band.members.length + 1)), el('ul', 'prep-list', captain, ...members));
}

function reserveRow(w: Warband, s: WarSoldier, change: Change): HTMLElement {
  const W = TEXT.warband;
  // 英雄只當隊長，不能分到別組當隊員
  const moves = s.hero ? [] : w.bands.map((_, i) => button(`assign-${s.id}-${i}`, W.assignTo(i + 1), () => change(assign(w, s.id, i))));
  // 小兵不能當隊長，只有英雄有「設為新隊長」
  const lead = canLead(s) ? [button(`captain-${s.id}`, W.makeCaptain, () => change(makeCaptain(w, s.id)))] : [];
  return el('li', '', el('span', '', line(s)), ...moves, ...lead);
}

/** 過場 → 整備 → 戰鬥 → 結算（SPEC §18.1） */
export class WarbandFlow {
  constructor(
    private readonly dialog: Dialog,
    private readonly save: WarbandSave,
    private readonly host: FlowHost,
    private readonly showMenu: () => void,
    private readonly summary: (view: BattleView, run: LevelRun) => (string | Node)[],
  ) {}

  // ───────────── 選單 ─────────────

  /** 入口選單的「戰役」群組 */
  titleGroup(): TitleGroup {
    const W = TEXT.warband;
    const T = TEXT.titleMenu;
    const w = this.save.warband;
    const list: { text: string; tone: 'warning' | 'highlight' | 'note' }[] = [];
    if (this.save.status === 'broken') list.push({ text: W.broken, tone: 'warning' });
    if (w && finished(w)) list.push({ text: W.finished, tone: 'highlight' });
    const going = w !== null && !finished(w);
    const items: TitleItem[] = [];
    if (going) items.push({ id: 'warband-resume', text: W.resume(w.stage), primary: true, run: () => this.prep() });
    items.push({
      id: 'warband-start',
      text: T.newCampaign,
      note: T.campaignNote,
      primary: !going,
      run: () => (going ? this.confirmRestart() : this.begin()),
    });
    return { title: T.campaign, notes: list, items };
  }

  private confirmRestart(): void {
    const W = TEXT.warband;
    this.dialog.show(W.start, [W.restartConfirm], [
      { id: 'restart-no', text: TEXT.menu.back, primary: true, run: () => this.showMenu() },
      { id: 'restart-yes', text: W.restartYes, run: () => this.begin() },
    ]);
  }

  private begin(): void {
    this.save.update(newWarband());
    this.interlude(0);
  }

  /** 第 stage 段過場；之後打完了就回選單，否則進入整備 */
  private interlude(stage: number): void {
    const scene = INTERLUDES[stage];
    const after = (): void => (stage >= STAGES.length ? this.showMenu() : this.prep());
    if (!scene) return after();
    this.dialog.close();
    const traveled = INTERLUDES.slice(0, stage).map((i) => i.route);
    playInterlude(this.host.overlay, scene, traveled, after);
  }

  // ───────────── 整備 ─────────────

  private change(next: Warband | null): void {
    if (next) this.save.update(next);
    this.prep();
  }

  private prep(): void {
    const w = this.save.warband;
    if (!w || finished(w)) return this.showMenu();
    this.host.showMenuScreen();
    const W = TEXT.warband;
    const body = prepBody(w, (next) => this.change(next), true);
    const actions = [{ id: 'menu', text: TEXT.result.menu, run: () => this.showMenu() }];
    this.dialog.show(
      W.prepTitle(w.stage),
      body,
      w.bands.length > 0 ? [{ id: 'depart', text: W.depart, primary: true, run: () => this.depart() }, ...actions] : actions,
      true,
    );
  }

  // ───────────── 開戰 ─────────────

  private depart(): void {
    const w = this.save.warband;
    if (!w || finished(w) || w.bands.length === 0) return this.prep();
    const stage = STAGES[w.stage]!;
    const level: LevelDef = FIELDS[stage.field];
    const created = createSetupBattle(level, setups(w), this.host.seed);
    const deployed = [...created.soldiers.values()];
    const title = `${TEXT.warband.stageTitle(w.stage)}　${INTERLUDES[w.stage]?.title ?? ''}`;
    const run: LevelRun = {
      ...created,
      index: 0,
      level,
      deployment: { levelIndex: w.stage, nextId: w.nextId, deployed },
      trial: false,
      bands: true,
      title,
      warband: { stage: w.stage, start: w },
    };
    this.host.loadLevel(run);
    const fielded = everyone(w).length - w.reserve.length;
    const body = [
      TEXT.warband.briefing,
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
      { id: 'back', text: TEXT.warband.backToPrep, run: () => this.prep() },
    ]);
  }

  // ───────────── 結算 ─────────────

  showResult(run: LevelRun, info: WarbandRun): void {
    const view = run.battle;
    const outcome = view.outcome;
    if (!outcome) return;
    const W = TEXT.warband;
    const body = this.summary(view, run);
    const actions = [];
    if (outcome === 'victory') {
      const results = warResults(view, run);
      const gains = battleGains(view, run);
      const { base, bonus } = reward(info.start, results);
      const stage = STAGES[info.stage]!;
      const goal = W.goals[stage.bonus.goal];
      body.push(
        el('h2', '', W.rewardTitle),
        el('p', 'highlight', W.base(base.gold, base.renown)),
        bonus ? el('p', 'highlight', W.bonus(goal, bonus.gold, bonus.renown)) : el('p', 'note', W.bonusMissed(goal)),
        ...(gains.gold > 0 ? [el('p', 'highlight', W.questGold(gains.gold))] : []),
        ...(gains.joined.length > 0 ? [el('p', 'highlight', W.joinedAfter(gains.joined.map((j) => (j.hero ? TEXT.heroes[j.hero] : TEXT.kinds[j.kind])).join('、')))] : []),
        el('p', 'note', W.afterNote),
      );
      actions.push({ id: 'accept', text: W.accept, primary: true, run: () => this.accept(info, results, gains) });
      actions.push({ id: 'prep', text: W.backToPrep, run: () => this.prep() });
    } else {
      body.push(el('p', 'note', W.defeatNote));
      actions.push({ id: 'prep', text: W.backToPrep, primary: true, run: () => this.prep() });
    }
    actions.push({ id: 'menu', text: TEXT.result.menu, run: () => this.showMenu() });
    this.dialog.show(`${TEXT.result.outcome[outcome]}：${run.title ?? ''}`, body, actions);
  }

  private accept(info: WarbandRun, results: readonly WarResult[], gains: BattleGains): void {
    const now = this.save.warband;
    // 只接受目前進度的那一場（例如重複按接受時不會再給一次獎勵）
    if (!now || now.stage !== info.stage || now.nextId !== info.start.nextId) return this.showMenu();
    const next = settle(info.start, results, gains);
    this.save.update(next);
    this.host.showMenuScreen();
    this.interlude(next.stage);
  }
}
