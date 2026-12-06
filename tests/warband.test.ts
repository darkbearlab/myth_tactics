import { describe, expect, it } from 'vitest';
import { STAGES, START } from '../src/roster/data/campaign';
import { HEROES } from '../src/roster/data/heroes';
import type { WarResult, Warband } from '../src/roster/warband';
import { assign, buy, bonusMet, everyone, makeCaptain, market, newWarband, parseWarband, settle, toReserve } from '../src/roster/warband';
import { createSetupBattle } from '../src/app/levelBattle';
import { setups } from '../src/app/warbandFlow';
import { BAND_TRIAL, BAND_TRIAL_DARK } from '../src/sim/data/levels';
import { INTERLUDES } from '../src/ui/story';

/** 所有出戰的人都活著、有戰功、留在原本的組 */
function allWell(w: Warband): WarResult[] {
  return [
    ...w.bands.flatMap((b, i) => [b.captain, ...b.members].map((s) => ({ id: s.id, survived: true, merit: true, missing: false, band: i }))),
    ...w.companions.map((c, i) => ({ id: c.id, survived: true, merit: false, missing: false, band: w.bands.length + i })),
  ];
}

describe('戰役骨架（SPEC §18）', () => {
  it('開局的分組照資料建立，預備隊只有英雄隊長；隊長全部是英雄', () => {
    const w = newWarband();
    expect(w.bands.every((b) => b.captain.hero !== undefined)).toBe(true);
    expect(w.bands.map((b) => [b.captain.kind, ...b.members.map((m) => m.kind)])).toEqual(
      START.bands.map((b) => [HEROES[b.captain].kind, ...b.members]),
    );
    expect(w.companions.map((c) => c.hero)).toEqual(START.companions);
    expect(w.reserve.map((s) => s.hero)).toEqual(START.reserve);
    expect(w.purse).toEqual(START.purse);
    expect(new Set(everyone(w).map((s) => s.id)).size).toBe(everyone(w).length);
  });

  it('過場數量是場數加一（最後一段是尾聲）', () => {
    expect(INTERLUDES.length).toBe(STAGES.length + 1);
  });

  it('徵兵扣錢、進預備隊；賣完或買不起就不能買；民兵一定亂逃', () => {
    let w = newWarband();
    const offer = market(w).find((o) => o.kind === 'militia')!;
    const before = w.reserve.length;
    for (let i = 0; i < offer.stock; i++) w = buy(w, offer.id)!;
    expect(w.reserve).toHaveLength(before + offer.stock);
    expect(w.reserve.slice(before).every((s) => s.kind === 'militia' && s.rout === 'scatter')).toBe(true);
    expect(w.purse.gold).toBe(START.purse.gold - offer.price.gold * offer.stock);
    expect(buy(w, offer.id)).toBeNull();
    const poor = { ...newWarband(), purse: { gold: 0, renown: 0 } };
    expect(buy(poor, offer.id)).toBeNull();
  });

  it('分配：預備隊 → 某組、設為新隊長、移回預備隊；解散隊長時隊員一起回預備隊', () => {
    let w = buy(newWarband(), 'camp-militia')!;
    const heroes = w.reserve.length - 1;
    const id = w.reserve.at(-1)!.id;
    w = assign(w, id, 1);
    expect(w.bands[1]!.members.map((s) => s.id)).toContain(id);
    expect(w.reserve).toHaveLength(heroes);
    // 英雄不能當隊員
    expect(assign(w, w.reserve[0]!.id, 0)).toBe(w);
    // 小兵不能當隊長（設計師在 2026-12-06 決定）
    expect(makeCaptain(w, id)).toBe(w);
    const hero = w.reserve.find((s) => s.hero)!.id;
    w = makeCaptain(w, hero);
    expect(w.bands).toHaveLength(3);
    expect(w.bands[2]!.captain.id).toBe(hero);
    const first = w.bands[0]!;
    w = toReserve(w, first.captain.id);
    expect(w.bands).toHaveLength(2);
    expect(w.reserve.filter((s) => !s.hero).map((s) => s.id).sort()).toEqual([first.captain.id, ...first.members.map((s) => s.id)].filter((x) => x !== first.captain.id || !first.captain.hero).sort());
    // 隊長都是英雄，不能分到別組當隊員（原本測「小兵隊長分到別組」，小兵不能當隊長後改成這樣）
    expect(assign(w, w.bands[0]!.captain.id, 1)).toBe(w);
  });

  it('結算：陣亡移除、隊長陣亡的組解散回預備隊、投靠的人留在新組，並給獎勵', () => {
    const w = newWarband();
    const results = allWell(w).map((r) => ({ ...r }));
    const band0 = w.bands[0]!;
    const band1 = w.bands[1]!;
    const dead = band0.members[0]!.id;
    const joiner = band1.members[0]!.id;
    const fixed = results.map((r) => {
      if (r.id === dead) return { ...r, survived: false, merit: false };
      if (r.id === band1.captain.id) return { ...r, survived: false, merit: false };
      if (r.id === joiner) return { ...r, band: 0 };
      return r;
    });
    const next = settle(w, fixed);
    expect(next.stage).toBe(1);
    expect(next.bands).toHaveLength(1);
    const ids = next.bands[0]!.members.map((s) => s.id);
    expect(ids).toContain(joiner);
    expect(ids).not.toContain(dead);
    // 草藥婦活著，所以陣亡的人被搶救回預備隊（SPEC §19.4）
    expect(next.reserve.map((s) => s.id).sort()).toEqual([...w.reserve.map((s) => s.id), dead, ...band1.members.slice(1).map((s) => s.id)].sort());
    // 只有上場的人多一場；開局就在預備隊的英雄沒上場
    const benched = new Set(w.reserve.map((s) => s.id));
    expect(everyone(next).every((s) => s.battles === (benched.has(s.id) ? 0 : 1))).toBe(true);
    // 隊長陣亡，沒有額外目標
    expect(bonusMet(w, fixed)).toBe(false);
    expect(next.purse.gold).toBe(w.purse.gold + STAGES[0]!.reward.gold);
    expect(next.bought).toEqual({});
  });

  it('所有隊長生還時拿到額外目標獎勵；失蹤的人移除', () => {
    const w = newWarband();
    const lost = w.bands[0]!.members[1]!.id;
    const results = allWell(w).map((r) => (r.id === lost ? { ...r, missing: true } : r));
    const next = settle(w, results);
    const s = STAGES[0]!;
    expect(next.purse).toEqual({ gold: w.purse.gold + s.reward.gold + s.bonus.reward.gold, renown: w.purse.renown + s.reward.renown + s.bonus.reward.renown });
    expect(everyone(next).some((x) => x.id === lost)).toBe(false);
  });

  it('存檔來回一致；內容有錯就不讀', () => {
    const w = settle(buy(newWarband(), 'camp-militia')!, allWell(newWarband()));
    expect(parseWarband(JSON.parse(JSON.stringify(w)))).toEqual(w);
    expect(parseWarband({ ...w, version: 99 })).toBeNull();
    expect(parseWarband({ ...w, nextId: 2 })).toBeNull();
    const dup = { ...w, reserve: [...w.reserve, w.bands[0]!.captain] };
    expect(parseWarband(JSON.parse(JSON.stringify(dup)))).toBeNull();
  });

  it('英雄全部設成隊長、組數很多時也排得下（兩張地圖）', () => {
    let w = newWarband();
    for (const s of [...w.reserve]) w = makeCaptain(w, s.id);
    expect(w.bands.length + w.companions.length).toBeGreaterThan(8);
    for (const level of [BAND_TRIAL, BAND_TRIAL_DARK]) expect(() => createSetupBattle(level, setups(w), 1)).not.toThrow();
  });

  it('上場時名冊的士兵對得上單位，預備隊不上場，隊長帶技能', () => {
    const w = buy(newWarband(), 'camp-militia')!;
    const { battle, soldiers } = createSetupBattle(BAND_TRIAL, setups(w), 1);
    const mine = battle.everyone.filter((u) => u.team === 'player');
    expect(mine).toHaveLength(everyone(w).length - w.reserve.length);
    const fielded = new Set([...soldiers.values()].map((s) => s.id));
    expect(fielded.has(w.reserve[0]!.id)).toBe(false);
    for (const [i, b] of w.bands.entries()) {
      const unit = mine.find((u) => soldiers.get(u.id)?.id === b.captain.id)!;
      expect(unit.captain).toBe(true);
      expect(unit.band).toBe(i + 1);
    }
  });
});
