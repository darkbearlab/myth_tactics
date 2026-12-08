import { describe, expect, it } from 'vitest';
import { createSetupBattle, enemyHero } from '../src/app/levelBattle';
import { setups } from '../src/app/warbandFlow';
import { newLineup } from '../src/roster/lineup';
import { KNIGHT_LEVELS } from '../src/sim/data/levels';
import { unitLines } from '../src/ui/unitInfo';
import { TEXT } from '../src/ui/text';

describe('騎士就是他自己，不寫沿用的兵種（設計師在 2026-12-09 要求）', () => {
  it('游標說明的第一行：騎士只有名字，小兵寫兵種', () => {
    const { battle } = createSetupBattle(KNIGHT_LEVELS.youth1, setups(newLineup()), 3);
    battle.step();
    const champion = battle.units.find((u) => u.label === 'champion')!;
    const title = unitLines(champion, TEXT.heroes.champion, 0, true)[0]!;
    expect(title).toContain(TEXT.heroes.champion);
    expect(title).not.toContain(TEXT.kinds[champion.def.kind]);
    const soldier = battle.units.find((u) => u.team === 'player' && u.label === null)!;
    expect(unitLines(soldier, '某人', 0)[0]).toContain(TEXT.kinds[soldier.def.kind]);
  });

  it('敵方的騎士（獵人騎士）算騎士；借外觀的屍體不算', () => {
    const hunt = createSetupBattle(KNIGHT_LEVELS.tri1, setups(newLineup()), 3);
    expect(enemyHero(hunt.battle.everyone.find((u) => u.label === 'hunter')!)).toBe('hunter');
    const grave = createSetupBattle(KNIGHT_LEVELS.sun1, setups(newLineup()), 3);
    expect(enemyHero(grave.battle.everyone.find((u) => u.label === 'sunDead')!)).toBeUndefined();
  });
});
