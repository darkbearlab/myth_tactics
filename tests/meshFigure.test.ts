import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { existsSync } from 'node:fs';
import { isModelId, MESH_PARTS, MODEL_TO_FIGURE, modelFor, modelIds, modelUrl, ownWeapon, partMasks } from '../src/view/figures/meshFigure';
import { loadMeshFigures, saveMeshFigures } from '../src/app/save';
import type { Store } from '../src/app/save';

const bit = (i: number): number => 1 << i;
const idx = (name: string): number => MESH_PARTS.findIndex((p) => p.name === name);

describe('模型人物（樣品，SPEC §10.4）', () => {
  it('模型座標換到人物座標：模型的前方（+Z）是人物的前方（+x），模型的右手（-X）是人物的右側（+z）', () => {
    const f = new Vector3(0, 0, 1).applyQuaternion(MODEL_TO_FIGURE);
    expect(f.x).toBeCloseTo(1);
    expect(f.z).toBeCloseTo(0);
    const r = new Vector3(-1, 0, 0).applyQuaternion(MODEL_TO_FIGURE);
    expect(r.z).toBeCloseTo(1);
    expect(r.x).toBeCloseTo(0);
  });

  it('部位的父子關係和模型的規格相同（父部位都在前面）', () => {
    expect(MESH_PARTS.map((p) => p.name)).toEqual(['torso', 'head', 'upperarm_R', 'forearm_R', 'upperarm_L', 'forearm_L', 'thigh_R', 'shin_R', 'thigh_L', 'shin_L']);
    MESH_PARTS.forEach((p, i) => expect(p.parent).toBeLessThan(i));
  });

  it('完整的人：全部部位都顯示，沒有斷面蓋', () => {
    expect(partMasks(() => true)).toEqual({ parts: 0x3ff, caps: 0 });
  });

  it('斷頭：身體少了頭、顯示脖子的斷面；飛出去的頭只有頭和它那一側的斷面', () => {
    const head = idx('head');
    const body = partMasks((p) => p !== head);
    expect(body.parts).toBe(0x3ff & ~bit(head));
    expect(body.caps).toBe(bit(head));
    const piece = partMasks((p) => p === head);
    expect(piece.parts).toBe(bit(head));
    expect(piece.caps).toBe(bit(head));
  });

  it('斷右手（上臂連前臂）：只有肩膀的切口顯示，手肘的切口兩側都在同一塊，不顯示', () => {
    const arm = new Set([idx('upperarm_R'), idx('forearm_R')]);
    const body = partMasks((p) => !arm.has(p));
    expect(body.caps).toBe(bit(idx('upperarm_R')));
    const piece = partMasks((p) => arm.has(p));
    expect(piece.parts).toBe(bit(idx('upperarm_R')) | bit(idx('forearm_R')));
    expect(piece.caps).toBe(bit(idx('upperarm_R')));
  });

  it('炸碎：每一段各自一塊，每個切口都顯示', () => {
    for (let i = 0; i < MESH_PARTS.length; i++) {
      const m = partMasks((p) => p === i);
      expect(m.parts).toBe(bit(i));
      // 自己和父部位之間、自己和每個子部位之間的切口
      let caps = MESH_PARTS[i]!.parent >= 0 ? bit(i) : 0;
      MESH_PARTS.forEach((c, j) => {
        if (c.parent === i) caps |= bit(j);
      });
      expect(m.caps).toBe(caps);
    }
  });

  it('設定沒有存過是開啟（設計師在 2026-12-11 要求改成預設），存了再讀回來一樣', () => {
    let value: string | null = null;
    const store: Store = { getItem: () => value, setItem: (_k, v) => { value = v; } };
    expect(loadMeshFigures(store)).toBe(true);
    saveMeshFigures(store, true);
    expect(loadMeshFigures(store)).toBe(true);
    saveMeshFigures(store, false);
    expect(loadMeshFigures(store)).toBe(false);
  });
});

describe('模型人物：誰用哪個模型（設計師在 2026-12-11 要求全部接上）', () => {
  it('每個兵種、怪物和巨人用自己的模型，長柄手用長戟兵，英雄用自己的模型', () => {
    for (const k of ['guard', 'militia', 'archer', 'skirmisher', 'sapper', 'grenadier', 'greatsword', 'giant', 'grunt', 'hulk', 'runner', 'pouncer'] as const) expect(modelFor(k, null)).toBe(k);
    expect(modelFor('polearm', null)).toBe('halberdier');
    expect(modelFor('polearm', 'elder')).toBe('elder');
    expect(modelFor('guard', 'pure')).toBe('pure');
    expect(modelFor('herbalist', null)).toBe('herbalist');
    expect(modelFor('maiden', null)).toBe('maiden');
  });

  it('劇情指定的模型優先：馬克國王、日盛騎士的屍體（借日盛騎士的外觀）', () => {
    expect(modelFor('greatsword', null, 'mark')).toBe('mark');
    expect(modelFor('greatsword', 'sun', 'sunCorpse')).toBe('sunCorpse');
    expect(isModelId('mark')).toBe(true);
    expect(isModelId('sunCorpse')).toBe(true);
    expect(isModelId('nobody')).toBe(false);
  });

  it('每個模型的檔案都在 public', () => {
    for (const id of modelIds()) expect(existsSync(`public/${modelUrl(id)}`), id).toBe(true);
  });

  it('只有長柄手用模型自己的長戟，其他人的武器仍是方塊', () => {
    expect(ownWeapon('polearm', 'halberdier')).toBe(true);
    expect(ownWeapon('guard', 'guard')).toBe(false);
    expect(ownWeapon('polearm', 'elder')).toBe(false);
  });
});
