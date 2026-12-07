import { LINEUP } from '../roster/data/lineup';
import { fieldedCount, heroPrice, heroesForHire, hireHero, hireSoldier, newLineup } from '../roster/lineup';
import { hashRandom } from '../roster/hashRandom';
import type { Warband } from '../roster/warband';
import { affordable } from '../roster/warband';
import type { EncounterId } from '../sim/data/encounters';
import { ENCOUNTER_IDS, banditCount } from '../sim/data/encounters';
import type { LevelDef } from '../sim/data/levels';
import { ENCOUNTERS, banditLevel } from '../sim/data/levels';
import type { Dialog } from '../ui/dialog';
import { button, el } from '../ui/dom';
import type { TitleGroup } from '../ui/titleScreen';
import { TEXT } from '../ui/text';
import type { FlowHost, LevelRun } from './campaignFlow';
import { createSetupBattle } from './levelBattle';
import { objectiveText } from './objectiveText';
import type { WarbandSave } from './save';
import { prepBody, setups } from './warbandFlow';

/**
 * 遭遇戰和測試陣容（設計師在 2026-12-08 要求，SPEC §24）。
 * 測試陣容存在這個瀏覽器，和戰役分開；遭遇戰用它上場，打完不會改變陣容。
 */
export class EncounterFlow {
  constructor(
    private readonly dialog: Dialog,
    private readonly save: WarbandSave,
    private readonly host: FlowHost,
    private readonly showMenu: () => void,
  ) {}

  /** 目前的測試陣容；還沒有或存檔有問題時用新的 */
  private get lineupNow(): Warband {
    return this.save.warband ?? newLineup();
  }

  /** 入口選單的「遭遇戰」群組 */
  titleGroup(): TitleGroup {
    const E = TEXT.encounter;
    const w = this.lineupNow;
    return {
      title: E.group,
      notes: this.save.status === 'broken' ? [{ text: E.broken, tone: 'warning' }] : [],
      items: [
        { id: 'lineup', text: E.lineup, note: E.lineupNote(fieldedCount(w), w.bands.length), primary: true, run: () => this.lineup() },
        ...ENCOUNTER_IDS.map((id) => ({ id: `encounter-${id}`, text: E.names[id], note: E.notes[id], run: () => this.open(id) })),
      ],
    };
  }

  // ───────────── 測試陣容 ─────────────

  private change(next: Warband | null): void {
    if (next) this.save.update(next);
    this.lineup();
  }

  /** 和戰役的城鎮相同的介面：酒館（金幣買小兵、聲望請騎士和隨行人員），下面是編制 */
  lineup(): void {
    const E = TEXT.encounter;
    const w = this.lineupNow;
    this.host.showMenuScreen();
    const row = (id: string, text: string, label: string, enabled: boolean, run: () => void): HTMLElement => {
      const b = button(id, label, run);
      b.disabled = !enabled;
      return el('li', '', el('span', '', text), b);
    };
    const soldiers = LINEUP.soldiers.map((o) =>
      row(`lineup-buy-${o.kind}`, E.soldierRow(TEXT.kinds[o.kind], o.gold), E.hire, affordable(w.purse, { gold: o.gold, renown: 0 }), () => this.change(hireSoldier(w, o.kind))),
    );
    const heroes = heroesForHire(w).map((h) => {
      const price = heroPrice(h);
      return row(`lineup-hero-${h}`, E.heroRow(TEXT.heroes[h], price.renown), E.invite, affordable(w.purse, price), () => this.change(hireHero(w, h)));
    });
    // 整備內容的第一行是錢，放到最上面
    const [purse, ...organize] = prepBody(w, (next) => this.change(next), false);
    const body: (string | Node)[] = [
      el('p', 'note', E.lineupIntro),
      purse!,
      el('h2', '', E.tavernTitle),
      el('ul', 'prep-list', ...soldiers),
      el('h2', '', E.heroesTitle),
      heroes.length > 0 ? el('ul', 'prep-list', ...heroes) : el('p', 'note', E.noHeroes),
      ...organize,
    ];
    this.dialog.show(
      E.lineup,
      body,
      [
        { id: 'lineup-done', text: E.done, primary: true, run: () => this.showMenu() },
        { id: 'lineup-reset', text: E.reset, run: () => this.confirmReset() },
      ],
      true,
    );
  }

  private confirmReset(): void {
    const E = TEXT.encounter;
    this.dialog.show(E.reset, [E.resetConfirm], [
      { id: 'reset-no', text: TEXT.menu.back, primary: true, run: () => this.lineup() },
      { id: 'reset-yes', text: E.resetYes, run: () => this.change(newLineup()) },
    ]);
  }

  // ───────────── 遭遇戰 ─────────────

  /** 盜賊的人數依上場人數和這一場的種子決定 */
  private level(id: EncounterId, w: Warband): { level: LevelDef; bandits: number | null } {
    if (id !== 'bandits') return { level: ENCOUNTERS[id], bandits: null };
    const count = banditCount(fieldedCount(w), hashRandom(this.host.seed, 0xba4d));
    return { level: banditLevel(count), bandits: count };
  }

  open(id: EncounterId): void {
    const E = TEXT.encounter;
    const w = this.lineupNow;
    if (w.bands.length === 0) {
      this.dialog.show(E.names[id], [el('p', 'warning', E.needBand)], [
        { id: 'to-lineup', text: E.lineup, primary: true, run: () => this.lineup() },
        { id: 'back', text: TEXT.menu.back, run: () => this.showMenu() },
      ]);
      return;
    }
    const { level, bandits } = this.level(id, w);
    const created = createSetupBattle(level, setups(w), this.host.seed);
    const deployed = [...created.soldiers.values()];
    const title = E.names[id];
    const run: LevelRun = {
      ...created,
      index: 0,
      level,
      deployment: { levelIndex: 0, nextId: w.nextId, deployed },
      trial: true,
      bands: true,
      title,
      encounter: id,
    };
    this.host.loadLevel(run);
    const body = [
      ...E.briefings[id].map((t) => el('p', '', t)),
      ...(bandits !== null ? [el('p', 'highlight', E.banditCount(bandits, fieldedCount(w)))] : []),
      el('h2', '', TEXT.objective.title),
      el('ol', 'roster', ...level.objectives.map((o) => el('li', '', objectiveText(o)))),
      el('p', 'note', E.noChange),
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
      { id: 'back', text: TEXT.menu.back, run: () => this.showMenu() },
    ]);
  }
}
