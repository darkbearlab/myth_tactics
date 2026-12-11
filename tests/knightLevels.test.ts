import { describe, expect, it } from 'vitest';
import { knightBands } from '../src/app/knightFlow';
import { createSetupBattle } from '../src/app/levelBattle';
import { objectiveText } from '../src/app/objectiveText';
import { setups } from '../src/app/warbandFlow';
import { HEROES } from '../src/roster/data/heroes';
import { hireHero, hireSoldier, newLineup } from '../src/roster/lineup';
import { assign, makeCaptain } from '../src/roster/warband';
import type { Battle } from '../src/sim/battle';
import type { KnightLevelId } from '../src/sim/data/knightLevels';
import { KNIGHT_BAND_LIMIT, KNIGHT_CHAINS, KNIGHT_LAYOUTS, KNIGHT_LEVEL_IDS } from '../src/sim/data/knightLevels';
import { KNIGHT_LEVELS } from '../src/sim/data/levels';
import type { Action, Condition } from '../src/sim/data/script';
import { Objectives } from '../src/sim/objectives';
import { parseMap } from '../src/sim/terrain/mapData';
import type { UnitState } from '../src/sim/unit';
import { SCRIPT_TEXT } from '../src/ui/scriptText';
import { TEXT } from '../src/ui/text';

const chainOf = (id: KnightLevelId) => KNIGHT_CHAINS.find((c) => c.steps.some((s) => s.level === id))!;

/** 跑幾秒；遇到對話就整段跳過 */
function play(b: Battle, seconds: number): void {
  for (let i = 0; i < 30 * seconds && !b.outcome; i++) {
    if (b.talk) b.enqueue({ type: 'talk', team: 'player', unitIds: [], skip: true });
    b.step();
  }
}

/** 大一點的陣容：5 組加 2 名同行者，包括這幾串的騎士 */
function bigLineup() {
  let big = newLineup();
  for (const h of ['hunter', 'sun', 'pure', 'elder', 'herbalist', 'sail'] as const) big = hireHero(big, h)!;
  for (const s of big.reserve.filter((x) => x.hero)) big = makeCaptain(big, s.id);
  for (let i = 0; i < 20; i++) big = hireSoldier(big, i % 2 === 0 ? 'guard' : 'archer')!;
  for (const [i, s] of big.reserve.entries()) big = assign(big, s.id, i % big.bands.length);
  return big;
}

describe('騎士的系列關卡（SPEC §25）', () => {
  it('十四場：地圖讀得進來，大小和關卡資料相同；名稱和說明都有文字', () => {
    expect(KNIGHT_LEVEL_IDS).toHaveLength(14);
    for (const id of KNIGHT_LEVEL_IDS) {
      const map = parseMap(KNIGHT_LEVELS[id].map);
      expect(map.width).toBe(KNIGHT_LAYOUTS[id].width);
      expect(map.height).toBe(KNIGHT_LAYOUTS[id].height);
      expect(TEXT.knights.names[id]).toBeTruthy();
      expect(TEXT.knights.briefings[id].length).toBeGreaterThan(0);
    }
  });

  it('腳本引用的生成群、物件、對話和台詞都存在；腳本目標都有觸發器完成，也有文字', () => {
    for (const id of KNIGHT_LEVEL_IDS) {
      const script = KNIGHT_LAYOUTS[id].script!;
      const groups = new Set([...(script.spawns ?? []).map((s) => s.id), ...KNIGHT_LAYOUTS[id].enemies.map((e) => e.id)]);
      const objects = new Set((script.objects ?? []).map((o) => o.id));
      const talks = new Set((script.talks ?? []).map((t) => t.id));
      const triggers = new Set((script.triggers ?? []).map((t) => t.id));
      const conditions = (c: Condition): Condition[] => (c.on === 'any' || c.on === 'all' ? c.of.flatMap(conditions) : [c]);
      const done = new Set<string>();
      for (const t of script.triggers ?? []) {
        for (const c of conditions(t.when)) {
          if (c.on === 'defeated') expect(groups.has(c.group), `${id} ${c.group}`).toBe(true);
          if (c.on === 'interact') expect(objects.has(c.object), `${id} ${c.object}`).toBe(true);
          if (c.on === 'talked') expect(talks.has(c.talk), `${id} ${c.talk}`).toBe(true);
          if (c.on === 'fired') expect(triggers.has(c.trigger), `${id} ${c.trigger}`).toBe(true);
        }
        for (const a of t.do as readonly Action[]) {
          if (a.do === 'spawn') expect(groups.has(a.group), `${id} ${a.group}`).toBe(true);
          if (a.do === 'talk') expect(talks.has(a.talk), `${id} ${a.talk}`).toBe(true);
          if (a.do === 'say') expect(SCRIPT_TEXT.lines[a.line], `${id} ${a.line}`).toBeTruthy();
          if (a.do === 'objective') done.add(a.id);
        }
      }
      for (const t of script.talks ?? []) for (const l of t.lines) expect(SCRIPT_TEXT.lines[l.line], `${id} ${l.line}`).toBeTruthy();
      for (const o of KNIGHT_LAYOUTS[id].objectives) {
        if (o.type === 'script') {
          expect(done.has(o.id), `${id} ${o.id}`).toBe(true);
          expect(SCRIPT_TEXT.objectives[o.id], `${id} ${o.id}`).toBeTruthy();
        }
        // 目標文字不能直接露出代號
        expect(objectiveText(o)).not.toMatch(/[a-z]{4,}/);
      }
    }
  });

  // 每一場分開跑：全部放在同一個測試裡，在比較慢的電腦（GitHub Actions）上會超過時間限制
  it.each(KNIGHT_LEVEL_IDS)('%s：用預設的測試陣容和大一點的陣容打 40 秒不會出錯', (id) => {
    for (const lineup of [newLineup(), bigLineup()]) {
      const { bands } = knightBands(lineup, chainOf(id), id);
      let created;
      try {
        created = createSetupBattle(KNIGHT_LEVELS[id], bands, 7);
      } catch (e) {
        throw new Error(`${id}：${(e as Error).message}`);
      }
      play(created.battle, 40);
      expect(created.battle.everyone.some((u) => u.team === 'player' && u.status === 'active'), id).toBe(true);
    }
  });

  it('要救的騎士身邊沒有開場就站好的敵人：圍著他的怪陸續出現', () => {
    const close: Partial<Record<KnightLevelId, readonly string[]>> = {
      youth1: ['closeA', 'closeB'],
      sun3: ['pickers'],
      bro2: ['ringA', 'ringB', 'ringC'],
      wit1: ['shoreA', 'shoreB'],
    };
    for (const [id, groups] of Object.entries(close) as [KnightLevelId, readonly string[]][]) {
      expect(KNIGHT_LAYOUTS[id].enemies, id).toHaveLength(0);
      const { battle } = createSetupBattle(KNIGHT_LEVELS[id], setups(newLineup()), 3);
      play(battle, 0.5);
      expect(battle.units.filter((u) => u.team === 'enemy'), id).toHaveLength(0);
      play(battle, 10);
      const times = (KNIGHT_LAYOUTS[id].script!.triggers ?? [])
        .filter((t) => t.when.on === 'time' && t.do.some((a) => a.do === 'spawn' && groups.includes(a.group)))
        .map((t) => (t.when as { seconds: number }).seconds);
      // 每一群各自在不同的時間出現
      expect(new Set(times).size, id).toBe(groups.length);
      expect(battle.everyone.filter((u) => u.team === 'enemy').length, id).toBeGreaterThan(0);
    }
  });

  it('開場就和我方一起的騎士：自己一組，玩家可以指揮', () => {
    const { battle } = createSetupBattle(KNIGHT_LEVELS.youth1, setups(newLineup()), 3);
    play(battle, 0.2);
    const youth = battle.units.find((u) => u.label === 'youth')!;
    expect(youth.team).toBe('player');
    expect(youth.captain).toBe(true);
    expect(youth.band).toBe(2);
  });

  it('日盛騎士倒在路邊：帶著 30% 生命上場', () => {
    const { battle } = createSetupBattle(KNIGHT_LEVELS.sun3, setups(newLineup()), 3);
    play(battle, 0.2);
    const sun = battle.units.find((u) => u.label === 'sun')!;
    expect(sun.hp).toBe(Math.round(HEROES.sun.def.maxHp * 0.3));
  });

  it('墳裡的屍體是敵方的大劍士，借日盛騎士的外觀；獵人騎士還沒恢復理智時是敵人', () => {
    const grave = createSetupBattle(KNIGHT_LEVELS.sun1, setups(newLineup()), 3);
    const corpses = grave.battle.everyone.filter((u) => u.label === 'sunDead');
    expect(corpses.length).toBe(13);
    for (const c of corpses) {
      expect(c.team).toBe('enemy');
      expect(c.def.kind).toBe('greatsword');
      expect(grave.looks.get(c.id)).toBe('sun');
      // 畫面用腐爛的屍體模型（SPEC §10.4）
      expect(grave.skins.get(c.id)).toBe('sunCorpse');
    }
    const hunt = createSetupBattle(KNIGHT_LEVELS.tri1, setups(newLineup()), 3);
    const hunter = hunt.battle.everyone.find((u) => u.label === 'hunter')!;
    expect(hunter.team).toBe('enemy');
    expect(hunter.def.maxHp).toBe(Math.round(HEROES.hunter.def.maxHp * 1.5));
    expect(hunt.looks.get(hunter.id)).toBe('hunter');
    // 敵方的騎士不是我方的人，不列在加入的名單裡
    expect(hunt.recruits.has(hunter.id)).toBe(false);
  });

  it('馬克國王用自己的模型（SPEC §10.4），數值仍是大劍士', () => {
    const { battle, skins } = createSetupBattle(KNIGHT_LEVELS.tri3, setups(newLineup()), 3);
    const mark = battle.everyone.find((u) => u.label === 'mark')!;
    expect(mark.def.kind).toBe('greatsword');
    expect(skins.get(mark.id)).toBe('mark');
  });

  it('獵人騎士被打到剩一半生命時說完話就結束（他逃走）', () => {
    const { battle } = createSetupBattle(KNIGHT_LEVELS.tri1, setups(newLineup()), 3);
    play(battle, 1);
    expect(battle.outcome).toBeNull();
    const hunter = battle.units.find((u) => u.label === 'hunter') as UnitState;
    hunter.hp = Math.floor(hunter.def.maxHp * 0.4);
    play(battle, 3);
    expect(battle.outcome).toBe('victory');
  });

  it('林中騎士第 2 步只讓第 1 組上場，同行者也不上場；這一串的騎士已經在陣容裡時不重複上場', () => {
    const big = bigLineup();
    const limited = knightBands(big, chainOf('youth2'), 'youth2');
    expect(KNIGHT_BAND_LIMIT.youth2).toBe(1);
    expect(limited.bands).toHaveLength(1);
    expect(limited.bands.some((b) => b.solo)).toBe(false);
    const sun = knightBands(big, chainOf('sun1'), 'sun1');
    expect(sun.sidelined).toEqual(['sun']);
    expect(sun.bands.some((b) => b.captain.soldier?.hero === 'sun')).toBe(false);
    const tri = knightBands(big, chainOf('tri3'), 'tri3');
    expect([...tri.sidelined].sort()).toEqual(['hunter', 'sail']);
  });
});

describe('保護目標（SPEC §25）', () => {
  const person = (label: string): UnitState => ({ team: 'player', label, pos: { x: 0, y: 0 } }) as unknown as UnitState;
  const world = (active: UnitState[]) => ({ active, squads: [], isAlive: () => true, emit: () => {} });

  it('要保護的人出現前不算失敗；倒下一個就失敗；不擋住勝利', () => {
    const o = new Objectives([{ type: 'script', id: 'x' }, { type: 'protect', labels: ['youth'] }]);
    o.update(world([]));
    expect(o.failed([])).toBe(false);
    o.update(world([person('youth')]));
    expect(o.failed([])).toBe(false);
    o.markScript('x');
    o.update(world([person('youth')]));
    expect(o.complete).toBe(true);
    o.update(world([]));
    expect(o.failed([])).toBe(true);
  });

  it('有填 need 時，活著的人少於 need 才失敗', () => {
    const o = new Objectives([{ type: 'protect', labels: ['folk'], need: 2 }]);
    o.update(world([person('folk'), person('folk'), person('folk')]));
    o.update(world([person('folk'), person('folk')]));
    expect(o.failed([])).toBe(false);
    o.update(world([person('folk')]));
    expect(o.failed([])).toBe(true);
  });
});
