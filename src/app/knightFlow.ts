import { newLineup } from '../roster/lineup';
import type { Warband } from '../roster/warband';
import type { KnightChain, KnightLevelId } from '../sim/data/knightLevels';
import { KNIGHT_BAND_LIMIT, KNIGHT_CHAINS } from '../sim/data/knightLevels';
import { KNIGHT_LEVELS } from '../sim/data/levels';
import type { HeroId } from '../roster/data/heroes';
import type { Dialog } from '../ui/dialog';
import { el } from '../ui/dom';
import type { TitleGroup } from '../ui/titleScreen';
import { TEXT } from '../ui/text';
import type { FlowHost, LevelRun } from './campaignFlow';
import type { BandSetup } from './levelBattle';
import { createSetupBattle } from './levelBattle';
import { objectiveText } from './objectiveText';
import type { WarbandSave } from './save';
import { setups } from './warbandFlow';

/** 這一場上場的組：這一串的騎士已經在陣容裡時不重複上場；有參戰限制時只取前幾組，同行者也不上場 */
export function knightBands(w: Warband, chain: KnightChain, level: KnightLevelId): { bands: BandSetup[]; sidelined: HeroId[] } {
  const sidelined: HeroId[] = [];
  const kept = setups(w).filter((b) => {
    const hero = b.captain.soldier?.hero;
    if (hero && chain.heroes.includes(hero)) {
      sidelined.push(hero);
      return false;
    }
    return true;
  });
  const limit = KNIGHT_BAND_LIMIT[level];
  const bands = limit === undefined ? kept : kept.filter((b) => !b.solo).slice(0, limit);
  return { bands, sidelined };
}

/**
 * 騎士的系列關卡（設計師在 2026-12-08 要求，SPEC §25）：系列任務裡要打的那幾步，做成實際的戰鬥。
 * 用測試陣容上場（SPEC §24.2），打完不會改變陣容。
 */
export class KnightFlow {
  constructor(
    private readonly dialog: Dialog,
    private readonly save: WarbandSave,
    private readonly host: FlowHost,
    private readonly showMenu: () => void,
  ) {}

  private get lineupNow(): Warband {
    return this.save.warband ?? newLineup();
  }

  /** 入口選單的「騎士的系列關卡」群組：每位騎士一項，點了再選要打哪一步 */
  titleGroup(): TitleGroup {
    const K = TEXT.knights;
    return {
      title: K.group,
      items: KNIGHT_CHAINS.map((chain) => ({
        id: `knights-${chain.id}`,
        text: K.chains[chain.id],
        note: K.chainNote(chain.steps.map((s) => K.stepItem(s.step, K.names[s.level])).join('、')),
        run: () => this.choose(chain),
      })),
    };
  }

  private choose(chain: KnightChain): void {
    const K = TEXT.knights;
    this.dialog.show(K.chains[chain.id], [el('p', 'note', K.chooseIntro)], [
      ...chain.steps.map((s, i) => ({ id: `knight-step-${s.level}`, text: K.stepItem(s.step, K.names[s.level]), primary: i === 0, run: () => this.open(chain, s.level) })),
      { id: 'back', text: TEXT.menu.back, run: () => this.showMenu() },
    ]);
  }

  open(chain: KnightChain, id: KnightLevelId): void {
    const K = TEXT.knights;
    const w = this.lineupNow;
    const { bands, sidelined } = knightBands(w, chain, id);
    const title = K.names[id];
    if (bands.length === 0) {
      this.dialog.show(title, [el('p', 'warning', K.needBand)], [{ id: 'back', text: TEXT.menu.back, run: () => this.showMenu() }]);
      return;
    }
    const level = KNIGHT_LEVELS[id];
    const created = createSetupBattle(level, bands, this.host.seed);
    const run: LevelRun = {
      ...created,
      index: 0,
      level,
      deployment: { levelIndex: 0, nextId: w.nextId, deployed: [...created.soldiers.values()] },
      trial: true,
      bands: true,
      title,
      again: () => this.open(chain, id),
    };
    this.host.loadLevel(run);
    const limit = KNIGHT_BAND_LIMIT[id];
    const body = [
      ...K.briefings[id].map((t) => el('p', '', t)),
      ...(limit !== undefined ? [el('p', 'highlight', K.limit(limit))] : []),
      ...(sidelined.length > 0 ? [el('p', 'note', K.sidelined(sidelined.map((h) => TEXT.heroes[h]).join('、')))] : []),
      el('h2', '', TEXT.objective.title),
      el('ol', 'roster', ...level.objectives.map((o) => el('li', '', objectiveText(o)))),
      el('p', 'note', TEXT.encounter.noChange),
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
