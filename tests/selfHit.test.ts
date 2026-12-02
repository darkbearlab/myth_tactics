/**
 * 弓手不能射中自己。實際發生過的情況：前方有隊友擋住平射，只能高拋；
 * 敵人又正朝弓手衝過來，預判的落點剛好在弓手身上，箭飛了 3 秒多後掉回來。
 */
import { describe, expect, it } from 'vitest';
import { createLevelBattle } from '../src/app/levelBattle';
import { deploy, standardCampaign } from '../src/roster/roster';
import { Battle } from '../src/sim/battle';
import { LEVELS } from '../src/sim/data/levels';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { UnitSpawn } from '../src/sim/unit';
import { Autopilot } from '../tools/autopilot';
import { ground, unit } from './helpers';

const sturdy = (id: number, x: number, y: number, team: 'player' | 'enemy', kind: 'guard' | 'skirmisher' | 'archer', speed?: number): UnitSpawn => {
  const def = UNIT_DEFS[kind];
  const still = speed === undefined ? {} : { speed };
  return { ...unit(id, x, y, kind, team, team === 'player' ? 0 : Math.PI), def: { ...def, maxHp: 100000, ...still, melee: { ...def.melee, reach: -10 } } };
};

/**
 * 現在弓手的仰角不能超過 45°，不會再高拋。
 * 這裡拿掉限制，確認還能高拋的射手（例如擲彈兵）也不會射中自己。
 */
const lobber = { ...UNIT_DEFS.archer, ranged: { ...UNIT_DEFS.archer.ranged!, pitchLimit: Math.PI } };

/** 弓手在 (10, 10)，前面有一排隊友；敵人從東邊衝過來，停在隊友前面 */
function charge(seed: number): Battle {
  const spawns = [
    { ...unit(1, 10, 10, 'archer', 'player'), def: { ...lobber, maxHp: 100000 } },
    sturdy(2, 11.2, 9.2, 'player', 'guard', 0.0001),
    sturdy(3, 11.2, 10, 'player', 'guard', 0.0001),
    sturdy(4, 11.2, 10.8, 'player', 'guard', 0.0001),
    sturdy(5, 30, 10, 'enemy', 'guard'),
  ];
  const b = new Battle({ seed, terrain: ground(40, 20), obstacles: [], combat: true, spawns });
  b.enqueue({ type: 'move', team: 'enemy', unitIds: [5], point: { x: 12.4, y: 10 }, facing: null, formation: 'line', width: null });
  return b;
}

describe('弓手不會射中自己', () => {
  it('重播實際發生過的戰鬥：第 1 關、種子 3、遇敵堅守，第 765 拍 16 號弓手曾經射中自己', () => {
    const { battle } = createLevelBattle(LEVELS[0]!, deploy(standardCampaign(0)), 3);
    const pilot = new Autopilot('hold');
    const selfHits: SimEvent[] = [];
    while (battle.tick < 900) {
      for (const c of pilot.commands(battle)) battle.enqueue(c);
      selfHits.push(...battle.step().filter((e) => e.type === 'damage' && e.sourceId === e.targetId));
    }
    expect(selfHits).toEqual([]);
  });

  it('敵人衝過來時，預判的落點離自己太近就不射', () => {
    const b = charge(1);
    while (b.unit(5)!.pos.x > 18.5) b.step();
    // 敵人正在移動，而且距離還在射程內
    expect(b.unit(5)!.pos.x).toBeLessThan(b.unit(5)!.prevPos.x);
    const lob = b.previewShot(1, 5, 'lob');
    expect(lob?.ok).toBe(false);
  });

  it('實際戰鬥中，弓手不會射中自己', () => {
    let selfHits = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const b = charge(seed);
      const events: SimEvent[] = [];
      for (let k = 0; k < 600; k++) events.push(...b.step());
      selfHits += events.filter((e) => e.type === 'damage' && e.sourceId === 1 && e.targetId === 1).length;
    }
    expect(selfHits).toBe(0);
  });

  it('評估誤傷風險時也會算上射手自己；箭只在離手的一小段距離內不會碰到射手', () => {
    // 幾乎垂直往上射的箭會落回原地
    const base = sturdy(1, 10, 10, 'player', 'archer');
    const shooter = { ...base, def: { ...base.def!, ranged: lobber.ranged } };
    const b = new Battle({ seed: 1, terrain: ground(40, 20), obstacles: [], combat: true, spawns: [shooter, sturdy(2, 30, 10, 'enemy', 'guard', 0.0001)] });
    const plan = b.previewShot(1, 2, 'lob');
    expect(plan?.ok).toBe(true);
    expect(plan?.allies).not.toContain(1);
  });
});
