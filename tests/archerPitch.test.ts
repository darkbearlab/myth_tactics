/**
 * 弓手出手仰角限制在 ±45° 內（設計師在 2026-12-02 決定）。
 * 初速固定時，射中同一點只有平射和高拋兩種角度；平地上高拋一定超過 45°，所以弓手實際上只會平射。
 */
import { describe, expect, it } from 'vitest';
import { createLevelBattle } from '../src/app/levelBattle';
import { deploy, standardCampaign } from '../src/roster/roster';
import { Battle } from '../src/sim/battle';
import { pitchOf } from '../src/sim/combat/shooting';
import { LEVELS } from '../src/sim/data/levels';
import type { UnitDef } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import type { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle } from '../src/sim/terrain/mapData';
import type { UnitSpawn } from '../src/sim/unit';
import { Autopilot } from '../tools/autopilot';
import { ground, unit, wall } from './helpers';

const LIMIT = UNIT_DEFS.archer.ranged!.pitchLimit!;

/** 不會動、打不死的單位 */
const still = (id: number, x: number, y: number, team: 'player' | 'enemy', kind: UnitDef['kind'] = 'guard', ranged?: UnitDef['ranged']): UnitSpawn => {
  const def = UNIT_DEFS[kind];
  return { ...unit(id, x, y, kind, team), def: { ...def, maxHp: 100000, speed: 0.0001, melee: { ...def.melee, reach: -10 }, ...(ranged ? { ranged } : {}) } };
};
const free = { ...UNIT_DEFS.archer.ranged!, pitchLimit: Math.PI };
const battle = (spawns: UnitSpawn[], terrain: Heightfield = ground(60, 30), obstacles: Obstacle[] = []): Battle =>
  new Battle({ seed: 1, terrain, obstacles, spawns, squads: [], combat: true });

describe('弓手的仰角限制', () => {
  it('資料：弓手限制在 45° 以內，不能切換射擊方式；擲彈兵不受影響', () => {
    expect(LIMIT).toBeCloseTo(Math.PI / 4);
    expect(UNIT_DEFS.archer.ranged!.switchMode).toBeFalsy();
    expect(UNIT_DEFS.grenadier.ranged!.pitchLimit).toBeUndefined();
    expect(UNIT_DEFS.grenadier.ranged!.switchMode).toBe(true);
  });

  it('隊友擋住平射時，弓手不會改成高拋，而是說明會誤傷', () => {
    const b = battle([still(1, 10, 10, 'player', 'archer'), still(2, 14, 10, 'player'), still(3, 20, 10, 'enemy')]);
    expect(b.previewShot(1, 3, 'lob')).toMatchObject({ ok: false, reason: 'outOfRange' });
    expect(b.previewShot(1, 3)).toMatchObject({ ok: false, reason: 'unsafe' });
    // 同樣的位置，沒有仰角限制時會從隊友頭頂拋過去，角度接近垂直
    const old = battle([still(1, 10, 10, 'player', 'archer', free), still(2, 14, 10, 'player'), still(3, 20, 10, 'enemy')]);
    const lob = old.previewShot(1, 3)!;
    expect(lob).toMatchObject({ ok: true, arc: 'lob' });
    expect(pitchOf(lob.launch!)).toBeGreaterThan(1.2);
  });

  it('牆後的敵人：弓手射不到，擲彈兵仍然可以拋過去', () => {
    const walls = [wall(18, 0, 1, 30)];
    const b = battle([still(1, 10, 10, 'player', 'archer'), still(2, 24, 10, 'enemy'), still(3, 10, 20, 'player', 'grenadier')], ground(60, 30), walls);
    expect(b.previewShot(1, 2)!.ok).toBe(false);
    expect(b.previewShot(3, 2)).toMatchObject({ ok: true, arc: 'lob' });
  });

  it('從高處往下射可以用負的仰角', () => {
    // 西邊是 8 公尺高的台地，東邊是低地
    const cliff = ground(60, 30, (x) => (x < 14 ? 8 : x < 18 ? 8 - (x - 14) * 1.875 : 0.5));
    const b = battle([still(1, 10, 15, 'player', 'archer'), still(2, 30, 15, 'enemy')], cliff);
    const plan = b.previewShot(1, 2)!;
    expect(plan).toMatchObject({ ok: true, arc: 'direct' });
    expect(pitchOf(plan.launch!)).toBeLessThan(0);
  });

  it('往上射接近最大射程時，平射也會超過 45°，弓手就不射', () => {
    // 東邊是 7 公尺高的台地；目標在台地上，水平距離 20 公尺
    const plateau = ground(60, 30, (x) => (x < 22 ? 1 : x < 26 ? 1 + (x - 22) * 1.75 : 8));
    const b = battle([still(1, 10, 15, 'player', 'archer'), still(2, 30, 15, 'enemy')], plateau);
    expect(b.previewShot(1, 2)).toMatchObject({ ok: false, reason: 'outOfRange' });
    const old = battle([still(1, 10, 15, 'player', 'archer', free), still(2, 30, 15, 'enemy')], plateau);
    const plan = old.previewShot(1, 2, 'direct')!;
    expect(plan.ok).toBe(true);
    expect(pitchOf(plan.launch!)).toBeGreaterThan(LIMIT);
  });

  it('玩家不能切換弓手的射擊方式；同時選到擲彈兵時只改擲彈兵', () => {
    const b = battle([still(1, 10, 10, 'player', 'archer'), still(2, 10, 14, 'player', 'grenadier'), still(3, 40, 10, 'enemy')]);
    b.enqueue({ type: 'setFireMode', team: 'player', unitIds: [1], mode: 'lob' });
    const events: readonly SimEvent[] = b.step();
    expect(events.find((e) => e.type === 'commandRejected')).toMatchObject({ reason: 'noArchers' });
    b.enqueue({ type: 'setFireMode', team: 'player', unitIds: [1, 2], mode: 'direct' });
    b.step();
    expect([b.unit(1)!.fireMode, b.unit(2)!.fireMode]).toEqual(['auto', 'direct']);
  });

  it('實際關卡中，敵我弓手射出的每一箭都在 45° 以內', () => {
    const { battle: b } = createLevelBattle(LEVELS[0]!, deploy(standardCampaign(0)), 3);
    const pilot = new Autopilot('hold');
    let shots = 0;
    while (!b.outcome && b.tick < 30 * 300) {
      for (const c of pilot.commands(b)) b.enqueue(c);
      for (const e of b.step()) {
        if (e.type !== 'shot') continue;
        const arrow = b.arrows.find((a) => a.id === e.projectileId)!;
        if (b.unit(e.unitId)?.def.kind !== 'archer') continue;
        shots++;
        expect(Math.abs(pitchOf(arrow))).toBeLessThanOrEqual(LIMIT + 0.05);
      }
    }
    expect(shots).toBeGreaterThan(20);
  });
});
