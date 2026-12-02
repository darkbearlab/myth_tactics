import { describe, expect, it } from 'vitest';
import { Battle } from '../src/sim/battle';
import { positionAt, solveLaunch, traceArc } from '../src/sim/combat/ballistics';
import { blockChance } from '../src/sim/combat/combat';
import { segmentBox, segmentCapsule, segmentCapsuleGap } from '../src/sim/combat/geometry';
import { canSee } from '../src/sim/combat/sight';
import { PROJECTILE_RULES } from '../src/sim/data/combat';
import type { SquadSetup } from '../src/sim/data/squads';
import type { UnitDef } from '../src/sim/data/units';
import { UNIT_DEFS } from '../src/sim/data/units';
import type { SimEvent } from '../src/sim/events';
import { Rng } from '../src/sim/rng';
import type { Heightfield } from '../src/sim/terrain/heightfield';
import type { Obstacle } from '../src/sim/terrain/mapData';
import type { UnitSpawn } from '../src/sim/unit';
import { checkBodies, dist, ground, unit, wall } from './helpers';

function fight(spawns: UnitSpawn[], terrain: Heightfield = ground(60, 30), obstacles: Obstacle[] = [], seed = 1, squads: SquadSetup[] = []): Battle {
  return new Battle({ seed, terrain, obstacles, spawns, squads, combat: true });
}

function run(b: Battle, ticks: number, each?: () => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks && !b.outcome; i++) {
    out.push(...b.step());
    checkBodies(b);
    each?.();
  }
  return out;
}

/** 修改部分屬性的單位 */
function custom(id: number, x: number, y: number, team: 'player' | 'enemy', def: Partial<UnitDef>, kind: UnitDef['kind'] = 'guard', facing = 0): UnitSpawn {
  return { ...unit(id, x, y, kind, team, facing), def: { ...UNIT_DEFS[kind], ...def } };
}

/** 沒有仰角限制、可以切換射擊方式的弓手；用來測試擲彈兵也會用到的拋射規則 */
const lobber = { ranged: { ...UNIT_DEFS.archer.ranged!, pitchLimit: Math.PI, switchMode: true } };

/** 不會動手、打不死的靶子 */
const dummyDef = { maxHp: 100000, speed: 0.0001, defense: 0, melee: { ...UNIT_DEFS.guard.melee, reach: -10 }, shield: undefined } as Partial<UnitDef>;
const dummy = (id: number, x: number, y: number, team: 'player' | 'enemy' = 'enemy', facing = 0): UnitSpawn => custom(id, x, y, team, dummyDef, 'guard', facing);

const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('碰撞幾何', () => {
  it('膠囊和長方體的結果，和細分線段後逐點檢查的結果相同', () => {
    const rng = new Rng(5);
    const capsule = { foot: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.8 };
    const box = { x: -0.5, y: -0.4, w: 1, h: 0.8, bottom: 0.2, top: 1.5 };
    const inCapsule = (x: number, y: number, z: number): boolean => {
      const cz = Math.max(0.35, Math.min(1.45, z));
      return x * x + y * y + (z - cz) ** 2 <= 0.35 ** 2;
    };
    const inBox = (x: number, y: number, z: number): boolean => x >= -0.5 && x <= 0.5 && y >= -0.4 && y <= 0.4 && z >= 0.2 && z <= 1.5;
    let hits = 0;
    for (let i = 0; i < 600; i++) {
      const p = () => ({ x: rng.range(-2, 2), y: rng.range(-2, 2), z: rng.range(-1, 3) });
      const a = p();
      const b = p();
      for (const [inside, got] of [[inCapsule, segmentCapsule(a, b, capsule)], [inBox, segmentBox(a, b, box)]] as const) {
        let expected: number | null = null;
        for (let k = 0; k <= 2000 && expected === null; k++) {
          const t = k / 2000;
          if (inside(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) expected = t;
        }
        if (expected === null) continue;
        hits++;
        expect(got).not.toBeNull();
        expect(Math.abs(got! - expected)).toBeLessThan(0.002);
      }
    }
    expect(hits).toBeGreaterThan(100);
    expect(segmentCapsuleGap({ x: -2, y: 1, z: 1 }, { x: 2, y: 1, z: 1 }, capsule)).toBeCloseTo(0.65, 9);
    expect(segmentCapsuleGap({ x: -2, y: 0, z: 1 }, { x: 2, y: 0, z: 1 }, capsule)).toBe(0);
  });
});

describe('彈道', () => {
  const from = { x: 0, y: 0, z: 1.5 };

  it('平射和拋射都會經過瞄準點，拋射飛得比較高', () => {
    for (const to of [{ x: 15, y: 5, z: 1 }, { x: 10, y: -8, z: 6 }, { x: 20, y: 0, z: -4 }]) {
      const [direct, lob] = solveLaunch(from, to, 17);
      for (const l of [direct!, lob!]) {
        const p = positionAt(from, l.velocity, l.time);
        expect([p.x, p.y, p.z].map((v, i) => Math.abs(v - [to.x, to.y, to.z][i]!) < 1e-6)).toEqual([true, true, true]);
      }
      expect(lob!.time).toBeGreaterThan(direct!.time);
    }
  });

  it('從高處可以射得比平地遠，從低處則比較近', () => {
    const reach = (dz: number): number => {
      let d = 1;
      while (solveLaunch({ x: 0, y: 0, z: dz }, { x: d, y: 0, z: 0 }, 17).length > 0) d += 0.1;
      return d;
    };
    expect(reach(5)).toBeGreaterThan(reach(0) + 3);
    expect(reach(-5)).toBeLessThan(reach(0) - 3);
  });

  it('山丘會擋住平射；拋射可以越過', () => {
    const hill = ground(40, 10, (x) => Math.max(1, 7 - Math.abs(x - 20) * 0.6));
    const a = { x: 8, y: 5, z: 2.5 };
    const [direct, lob] = solveLaunch(a, { x: 32, y: 5, z: 2 }, 17);
    expect(traceArc(a, direct!, hill, []).blockedAt).not.toBeNull();
    expect(traceArc(a, lob!, hill, []).blockedAt).toBeNull();
    expect(traceArc(a, lob!, ground(40, 10), [wall(30, 0, 1, 10)]).blockedAt).not.toBeNull();
  });

  it('分段飛行和精確弧線的誤差小於 1 mm', () => {
    const dt = 1 / 30 / PROJECTILE_RULES.substeps;
    const v = { x: 12, y: 0, z: 12 };
    let worst = 0;
    for (let i = 0; i < 100; i++) {
      const a = positionAt(from, v, i * dt);
      const b = positionAt(from, v, (i + 1) * dt);
      worst = Math.max(worst, Math.abs(positionAt(from, v, (i + 0.5) * dt).z - (a.z + b.z) / 2));
    }
    expect(worst).toBeLessThan(0.001);
  });
});

describe('視線', () => {
  it('雙向結果相同；牆和山丘都會擋住', () => {
    const rng = new Rng(6);
    const t = ground(40, 30, (x, y) => 1 + 3 * Math.exp(-(((x - 20) / 4) ** 2 + ((y - 15) / 4) ** 2)));
    const obstacles = [wall(10, 10, 2, 6)];
    let seen = 0;
    for (let i = 0; i < 300; i++) {
      const a = { pos: { x: rng.range(1, 39), y: rng.range(1, 29) }, def: UNIT_DEFS.archer };
      const b = { pos: { x: rng.range(1, 39), y: rng.range(1, 29) }, def: UNIT_DEFS.guard };
      const ab = canSee(a, b, t, obstacles);
      expect(canSee(b, a, t, obstacles)).toBe(ab);
      if (ab) seen++;
    }
    expect(seen).toBeGreaterThan(50);
    expect(seen).toBeLessThan(290);
    const at = (x: number, y: number) => ({ pos: { x, y }, def: UNIT_DEFS.guard });
    expect(canSee(at(8, 13), at(14, 13), t, obstacles)).toBe(false);
    expect(canSee(at(12, 15.1), at(28, 15.1), t, [])).toBe(false);
  });
});

describe('近戰', () => {
  it('準備時間結束才造成傷害，恢復期間不能移動', () => {
    const b = fight([custom(1, 10, 10, 'player', { melee: { ...UNIT_DEFS.guard.melee, accuracy: 9 } }), dummy(2, 11.1, 10)]);
    const events: SimEvent[] = [];
    while (of(events, 'damage').length + of(events, 'miss').length === 0 && b.tick < 100) events.push(...b.step());
    expect(b.tick).toBeGreaterThanOrEqual(Math.round(UNIT_DEFS.guard.melee.windup * 30));
    expect(b.unit(1)!.action!.phase).toBe('recovery');
    const at = b.unit(1)!.pos;
    b.enqueue({ type: 'move', team: 'player', unitIds: [1], point: { x: 20, y: 10 }, facing: null, formation: 'line', width: null });
    run(b, 15);
    expect(b.unit(1)!.pos).toEqual(at);
    run(b, 60);
    expect(b.unit(1)!.pos.x).not.toBe(at.x);
  });

  it('準備期間下達新指令，會取消攻擊', () => {
    const b = fight([unit(1, 10, 10), dummy(2, 11.1, 10)]);
    while (!b.unit(1)!.action) b.step();
    b.enqueue({ type: 'stop', team: 'player', unitIds: [1] });
    b.enqueue({ type: 'move', team: 'player', unitIds: [1], point: { x: 4, y: 10 }, facing: null, formation: 'line', width: null });
    const events = run(b, 30);
    expect(of(events, 'damage')).toEqual([]);
    expect(b.unit(1)!.pos.x).toBeLessThan(10);
  });

  it('長柄手可以隔著前排攻擊，但不能隔牆攻擊', () => {
    const front = dummy(2, 11, 10, 'player');
    const open = run(fight([unit(1, 10, 10, 'polearm'), front, dummy(3, 12, 10)]), 200);
    expect(of(open, 'damage').some((e) => e.sourceId === 1 && e.targetId === 3)).toBe(true);
    // 近戰不會打到中間的隊友
    expect(of(open, 'damage').every((e) => !e.friendly)).toBe(true);
    const blocked = fight([unit(1, 10, 10, 'polearm'), dummy(3, 12.4, 10)], ground(60, 30), [wall(11, 5, 0.3, 10)]);
    blocked.enqueue({ type: 'hold', team: 'player', unitIds: [1] });
    expect(of(run(blocked, 150), 'damage')).toEqual([]);
  });

  it('長柄手被貼身，或附近沒有隊友時，命中率會降低', () => {
    const rate = (spawns: UnitSpawn[]): number => {
      let hits = 0;
      let total = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const e = run(fight(spawns, undefined, undefined, seed), 900);
        hits += of(e, 'damage').filter((d) => d.sourceId === 1).length;
        total += [...of(e, 'damage'), ...of(e, 'miss')].filter((d) => d.sourceId === 1).length;
      }
      return hits / total;
    };
    const pole = unit(1, 10, 10, 'polearm');
    // 靶子面向長柄手，排除側面和背後的加成
    const supported = rate([pole, dummy(2, 10, 11, 'player'), dummy(3, 12, 10, 'enemy', Math.PI)]);
    expect(rate([pole, dummy(3, 12, 10, 'enemy', Math.PI)])).toBeLessThan(supported - 0.05);
    expect(rate([pole, dummy(2, 10, 11, 'player'), dummy(3, 10.9, 10, 'enemy', Math.PI)])).toBeLessThan(supported - 0.15);
  });

  it('同一拍造成的傷害會一起結算；雙方同時全滅算失敗', () => {
    const duel = { maxHp: 1, shield: undefined, defense: 0, melee: { ...UNIT_DEFS.guard.melee, accuracy: 9 } };
    let both = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const b = fight([custom(1, 10, 10, 'player', duel), custom(2, 11.1, 10, 'enemy', duel, 'guard', Math.PI)], undefined, undefined, seed);
      const e = run(b, 120);
      if (of(e, 'death').length === 2) {
        both++;
        expect(b.outcome).toBe('defeat');
      }
    }
    expect(both).toBeGreaterThan(5);
  });
});

describe('盾牌', () => {
  const alwaysBlock = { shield: { ...UNIT_DEFS.guard.shield!, melee: 1, projectile: 1, busy: { melee: 1, projectile: 1 } }, maxHp: 100000, defense: 0 };
  const sure = { melee: { ...UNIT_DEFS.skirmisher.melee, accuracy: 9 }, maxHp: 100000 };

  it('可以擋下正面的攻擊；側面和背後擋不住', () => {
    const hits = (facing: number): { damage: number; blocked: number } => {
      const still = { ...alwaysBlock, speed: 0.0001, turnRate: 0.0001, melee: { ...UNIT_DEFS.guard.melee, reach: -10 } };
      const b = fight([custom(1, 10, 10, 'player', sure, 'skirmisher'), custom(2, 11.1, 10, 'enemy', still, 'guard', facing)]);
      const e = run(b, 200);
      return { damage: of(e, 'damage').filter((d) => d.targetId === 2).length, blocked: of(e, 'blocked').filter((d) => d.targetId === 2).length };
    };
    expect(hits(Math.PI)).toMatchObject({ damage: 0 });
    expect(hits(Math.PI).blocked).toBeGreaterThan(1);
    expect(hits(0)).toMatchObject({ blocked: 0 });
    expect(hits(Math.PI / 2)).toMatchObject({ blocked: 0 });
  });

  it('忙碌時擋箭的折扣比近戰重：接戰中的盾衛主要靠近戰格擋', () => {
    const shield = UNIT_DEFS.guard.shield!;
    expect(blockChance(shield, 'projectile', false)).toBeCloseTo(0.75, 9);
    expect(blockChance(shield, 'projectile', true)).toBeCloseTo(0.15, 9);
    expect(blockChance(shield, 'melee', false)).toBeCloseTo(0.4, 9);
    expect(blockChance(shield, 'melee', true)).toBeCloseTo(0.24, 9);
    expect(blockChance(shield, 'melee', true, 1)).toBeCloseTo(0.18, 9);
  });

  it('可以擋下正面飛來的箭，箭不會穿過盾牌', () => {
    const still = { ...alwaysBlock, speed: 0.0001, melee: { ...UNIT_DEFS.guard.melee, reach: -10 } };
    const b = fight([unit(1, 10, 10, 'archer'), custom(2, 22, 10, 'enemy', still, 'guard', Math.PI), dummy(3, 23, 10)]);
    const e = run(b, 1200);
    expect(of(e, 'blocked').filter((d) => d.by === 'projectile' && d.targetId === 2).length).toBeGreaterThan(2);
    expect(of(e, 'damage').filter((d) => d.targetId === 2)).toEqual([]);
    expect(b.everyone.find((u) => u.id === 2)!.record.blocks).toBeGreaterThan(2);
  });
});

describe('射箭與誤傷', () => {
  const precise = { ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0, recovery: 0.3 } };

  it('會射中遠處的目標；散布是零時，移動中的目標也能射中', () => {
    const still = run(fight([custom(1, 10, 10, 'player', precise, 'archer'), dummy(2, 30, 10)]), 300);
    expect(of(still, 'damage').filter((d) => d.targetId === 2).length).toBeGreaterThan(2);
    const runner = fight([custom(1, 10, 5, 'player', precise, 'archer'), custom(2, 22, 8, 'enemy', { ...dummyDef, speed: 2 })]);
    runner.enqueue({ type: 'move', team: 'enemy', unitIds: [2], point: { x: 22, y: 28 }, facing: null, formation: 'line', width: null });
    const e = run(runner, 240);
    expect(of(e, 'shot').length).toBeGreaterThan(2);
    expect(of(e, 'damage').filter((d) => d.targetId === 2).length).toBeGreaterThanOrEqual(of(e, 'shot').length - 3);
  });

  it('目標倒下後，箭會照原本的路線繼續飛', () => {
    const b = fight([custom(1, 10, 10, 'player', precise, 'archer'), custom(2, 30, 10, 'enemy', { ...dummyDef, maxHp: 1 }), dummy(3, 50, 25), dummy(4, 32, 10)]);
    const e: SimEvent[] = [];
    while (of(e, 'shot').length < 2 && b.tick < 400) e.push(...b.step());
    const flying = b.arrows.length;
    expect(flying).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) e.push(...b.step());
    expect(of(e, 'death').length).toBe(1);
    expect(of(e, 'damage').length + of(e, 'arrowLanded').length).toBeGreaterThanOrEqual(2);
  });

  it('箭很快時也不會穿過單位或薄牆', () => {
    const fast = { ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0, speed: 120 } };
    const e = run(fight([custom(1, 10, 10, 'player', fast, 'archer'), dummy(2, 25.3, 10)]), 200);
    expect(of(e, 'shot').length).toBeGreaterThan(0);
    expect(of(e, 'damage').filter((d) => d.targetId === 2).length).toBe(of(e, 'shot').length);
  });

  it('射手和緊鄰的隊友受到短距離保護', () => {
    const b = fight([custom(1, 10, 10, 'player', precise, 'archer'), dummy(2, 11, 10, 'player'), dummy(3, 28, 10)]);
    const e = run(b, 400);
    expect(of(e, 'shot').length).toBeGreaterThan(2);
    expect(of(e, 'damage').filter((d) => d.friendly)).toEqual([]);
  });

  it('隊友擋在彈道上時不會射，指定攻擊時會說明原因；預覽也會列出那名隊友', () => {
    const flat = { ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0.02 } };
    const b = fight([custom(1, 10, 10, 'player', flat, 'archer'), dummy(2, 16, 10, 'player'), dummy(3, 22, 10)]);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 3 });
    const e = run(b, 200);
    expect(of(e, 'shot')).toEqual([]);
    expect(of(e, 'noShot')[0]).toMatchObject({ unitId: 1, reason: 'unsafe' });
    const plan = b.previewShot(1, 3)!;
    expect(plan).toMatchObject({ ok: false, reason: 'unsafe', allies: [2] });
    // 弓手不能往天上射，所以也不會改成從隊友頭頂拋過去
    expect(b.previewShot(1, 3, 'lob')).toMatchObject({ ok: false, reason: 'outOfRange' });
  });

  it('開火後才走進彈道的隊友會受到全額傷害，並記錄為誤傷', () => {
    // 目標較近時彈道較平，箭經過隊友時約在身體高度
    const b = fight([custom(1, 10, 10, 'player', precise, 'archer'), custom(2, 20, 11.6, 'player', { ...dummyDef, speed: 6 }), dummy(3, 22, 10)]);
    while (b.arrows.length === 0 && b.tick < 200) b.step();
    expect(b.arrows.length).toBe(1);
    b.enqueue({ type: 'move', team: 'player', unitIds: [2], point: { x: 20, y: 10 }, facing: null, formation: 'line', width: null });
    const friendly = of(run(b, 60), 'damage').find((d) => d.friendly);
    expect(friendly).toBeDefined();
    const [min, max] = UNIT_DEFS.archer.ranged!.damage;
    expect(friendly!.amount).toBeGreaterThanOrEqual(min);
    expect(friendly!.amount).toBeLessThanOrEqual(max);
    const shooter = b.everyone.find((u) => u.id === 1)!;
    expect(shooter.record.friendlyDamage).toBeGreaterThan(0);
  });

  it('停火時不射箭、不會自動解除，也會拒絕攻擊指令；貼身時仍會自衛', () => {
    const b = fight([unit(1, 10, 10, 'archer'), dummy(2, 25, 10)]);
    b.enqueue({ type: 'setFirePolicy', team: 'player', unitIds: [1], policy: 'cease' });
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 2 });
    const e = run(b, 300);
    expect(of(e, 'shot')).toEqual([]);
    expect(of(e, 'commandRejected')[0]).toMatchObject({ reason: 'ceaseFire' });
    expect(b.unit(1)!.firePolicy).toBe('cease');
    const close = fight([unit(1, 10, 10, 'archer'), dummy(2, 10.9, 10)]);
    close.enqueue({ type: 'setFirePolicy', team: 'player', unitIds: [1], policy: 'cease' });
    const c = run(close, 400);
    expect([...of(c, 'damage'), ...of(c, 'miss')].some((d) => d.sourceId === 1)).toBe(true);
    expect(of(c, 'shot')).toEqual([]);
  });

  it('沒有仰角限制的射手：三種射擊模式會選擇對應的彈道；牆後的敵人只能用拋射', () => {
    // 擲彈兵用的就是這套規則；這裡借用弓手的箭，只拿掉仰角限制
    const b = fight([custom(1, 10, 10, 'player', lobber, 'archer'), dummy(2, 28, 10)], ground(60, 30), [wall(18, 0, 1, 30)]);
    expect(b.previewShot(1, 2, 'direct')).toMatchObject({ ok: false });
    expect(b.previewShot(1, 2, 'lob')).toMatchObject({ ok: true, arc: 'lob' });
    expect(b.previewShot(1, 2, 'auto')).toMatchObject({ ok: true, arc: 'lob' });
    const open = fight([custom(1, 10, 10, 'player', lobber, 'archer'), dummy(2, 28, 10), dummy(3, 59, 29)]);
    expect(open.previewShot(1, 2, 'auto')).toMatchObject({ ok: true, arc: 'direct' });
    expect(open.previewShot(1, 3)).toMatchObject({ ok: false, reason: 'outOfRange' });
  });

  it('預覽射擊不會改變狀態或亂數', () => {
    const trace = (peek: boolean): string[] => {
      const b = fight([unit(1, 10, 10, 'archer'), unit(2, 12, 10), dummy(3, 28, 10)], undefined, undefined, 9);
      const out: string[] = [];
      for (let i = 0; i < 300; i++) {
        if (peek) for (const mode of ['auto', 'direct', 'lob'] as const) b.previewShot(1, 3, mode);
        b.step();
        out.push(b.hash());
      }
      return out;
    };
    expect(trace(true)).toEqual(trace(false));
  });
});

describe('交戰行為', () => {
  it('待命時會迎戰附近的敵人，但不會追太遠；堅守時不離開站位', () => {
    for (const hold of [false, true]) {
      const b = fight([unit(1, 10, 10), custom(2, 13, 10, 'enemy', { ...dummyDef, speed: 5 })]);
      if (hold) b.enqueue({ type: 'hold', team: 'player', unitIds: [1] });
      run(b, 60);
      b.enqueue({ type: 'move', team: 'enemy', unitIds: [2], point: { x: 40, y: 10 }, facing: null, formation: 'line', width: null });
      let far = 0;
      run(b, 300, () => {
        far = Math.max(far, dist(b.unit(1)!.pos, { x: 10, y: 10 }));
      });
      if (hold) expect(far).toBe(0);
      else {
        expect(far).toBeGreaterThan(0.5);
        expect(far).toBeLessThan(4);
      }
      expect(dist(b.unit(1)!.pos, b.unit(1)!.post)).toBeLessThan(0.1);
    }
  });

  it('攻擊移動途中會接戰，打倒敵人後繼續前進；一般移動不會主動接戰', () => {
    const order = (type: 'move' | 'attackMove'): { b: Battle; events: SimEvent[] } => {
      const b = fight([unit(1, 5, 10), unit(2, 5, 11.2), custom(3, 20, 14, 'enemy', { ...dummyDef, maxHp: 40 }), dummy(4, 58, 28)]);
      b.enqueue({ type, team: 'player', unitIds: [1, 2], point: { x: 35, y: 10 }, facing: null, formation: 'line', width: null });
      return { b, events: run(b, 1500) };
    };
    const attack = order('attackMove');
    expect(of(attack.events, 'death').map((e) => e.unitId)).toContain(3);
    expect(attack.b.unit(1)!.pos.x).toBeGreaterThan(33);
    const move = order('move');
    expect(of(move.events, 'death')).toEqual([]);
    expect(move.b.unit(1)!.pos.x).toBeGreaterThan(33);
  });

  it('指定攻擊會追上敵人；目標倒下後留在原地。不能攻擊隊友', () => {
    const b = fight([unit(1, 5, 10), custom(2, 25, 10, 'enemy', { ...dummyDef, maxHp: 30 }), dummy(3, 58, 28), dummy(4, 8, 20, 'player')]);
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 4 });
    expect(of(run(b, 1), 'commandRejected')[0]).toMatchObject({ reason: 'badTarget' });
    b.enqueue({ type: 'attack', team: 'player', unitIds: [1], targetId: 2 });
    const e = run(b, 900);
    expect(of(e, 'death').map((d) => d.unitId)).toEqual([2]);
    expect(b.unit(1)!.pos.x).toBeGreaterThan(20);
    expect(b.unit(1)!.target).toBeNull();
  });

  it('前排有人陣亡時，後排會補位，其他人不會移動', () => {
    const front = custom(1, 10, 10, 'player', { maxHp: 1, shield: undefined }, 'guard');
    const b = fight([front, unit(2, 8.8, 10, 'polearm'), unit(3, 8.8, 15, 'polearm'), custom(4, 22, 10, 'enemy', { ranged: { ...UNIT_DEFS.archer.ranged!, spread: 0 } }, 'archer', Math.PI)]);
    // 第一個人陣亡後就檢查，避免補位的人接著倒下
    while (b.unit(1) && b.tick < 300) b.step();
    expect(b.unit(1)).toBeUndefined();
    expect(b.unit(2)!.post).toEqual({ x: 10, y: 10 });
    expect(b.unit(3)!.post).toEqual({ x: 8.8, y: 15 });
  });
});

describe('增援與勝敗', () => {
  const squad = (id: string, unitIds: number[], extra: Partial<SquadSetup>): SquadSetup => ({
    id,
    team: 'enemy',
    kinds: {},
    unitIds,
    center: { x: 55, y: 15 },
    facing: Math.PI,
    formation: 'line',
    width: null,
    mission: { type: 'attack', delay: 0 },
    ...extra,
  });
  const pending = (id: number): UnitSpawn => ({ ...unit(id, 55, 15, 'guard', 'enemy'), pending: true });

  it('還有增援沒進場時，不算獲勝；進場後全部倒下才獲勝', () => {
    const killer = { maxHp: 100000, melee: { ...UNIT_DEFS.guard.melee, damage: [500, 500] as const, accuracy: 9 } };
    const b = fight(
      [custom(1, 10, 10, 'player', killer), custom(2, 11.1, 10, 'enemy', dummyDef && { ...dummyDef, maxHp: 1 }), pending(3), pending(4)],
      undefined,
      undefined,
      1,
      [squad('late', [3, 4], { arrival: { afterSeconds: 10 } })],
    );
    const first = run(b, 9 * 30);
    expect(of(first, 'death').length).toBe(1);
    expect(b.outcome).toBeNull();
    const rest = run(b, 60 * 30);
    expect(of(rest, 'reinforced')).toEqual([{ type: 'reinforced', team: 'enemy', unitIds: [3, 4] }]);
    expect(b.outcome).toBe('victory');
    const before = b.hash();
    expect(b.step()).toEqual([]);
    expect(b.hash()).toBe(before);
  });

  it('剩餘人數達到條件時也會進場；進場點附近有敵人時會先等待', () => {
    const near = fight([dummy(1, 50, 15, 'player'), dummy(2, 10, 10), pending(3)], undefined, undefined, 1, [squad('late', [3], { arrival: { whenRemaining: 1 } })]);
    expect(of(run(near, 60), 'reinforced')).toEqual([]);
    const far = fight([dummy(1, 20, 15, 'player'), dummy(2, 10, 25), pending(3)], undefined, undefined, 1, [squad('late', [3], { arrival: { whenRemaining: 1 } })]);
    expect(of(run(far, 60), 'reinforced').length).toBe(1);
  });

  it('守軍會守在原地，敵人靠近才迎戰，之後回到原位；進攻隊會主動前進', () => {
    const guard = squad('g', [2], { center: { x: 30, y: 15 }, mission: { type: 'defend', radius: 8 } });
    const b = fight([custom(1, 5, 15, 'player', { ...dummyDef, speed: 4 }), unit(2, 30, 15, 'guard', 'enemy')], undefined, undefined, 1, [guard]);
    run(b, 300);
    expect(b.unit(2)!.pos).toEqual({ x: 30, y: 15 });
    b.enqueue({ type: 'move', team: 'player', unitIds: [1], point: { x: 24, y: 15 }, facing: null, formation: 'line', width: null });
    let moved = 0;
    run(b, 500, () => {
      moved = Math.max(moved, dist(b.unit(2)!.pos, { x: 30, y: 15 }));
    });
    expect(moved).toBeGreaterThan(2);
    b.enqueue({ type: 'move', team: 'player', unitIds: [1], point: { x: 2, y: 2 }, facing: null, formation: 'line', width: null });
    run(b, 1500);
    expect(dist(b.unit(2)!.pos, { x: 30, y: 15 })).toBeLessThan(6);

    const attacker = fight([dummy(1, 5, 15, 'player'), unit(2, 50, 15, 'guard', 'enemy')], undefined, undefined, 1, [
      squad('a', [2], { mission: { type: 'attack', delay: 2 } }),
    ]);
    run(attacker, 45);
    expect(attacker.unit(2)!.pos.x).toBe(50);
    run(attacker, 400);
    expect(attacker.unit(2)!.pos.x).toBeLessThan(30);
  });
});
