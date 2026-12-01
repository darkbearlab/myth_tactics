import { describe, expect, it } from 'vitest';
import type { Store } from '../src/app/save';
import { CampaignSave } from '../src/app/save';
import { newCampaign } from '../src/roster/roster';

function memory(initial: string | null = null): Store & { value: string | null } {
  const store = {
    value: initial,
    getItem: () => store.value,
    setItem: (_key: string, value: string) => {
      store.value = value;
    },
  };
  return store;
}

describe('戰役存檔', () => {
  it('沒有存檔時從頭開始，也不會先寫入', () => {
    const store = memory();
    const save = new CampaignSave(store, 5);
    expect(save.status).toBe('new');
    expect(save.campaign).toEqual(newCampaign());
    expect(store.value).toBeNull();
  });

  it('更新後重新讀取，進度不變', () => {
    const store = memory();
    const next = { ...newCampaign(), levelIndex: 2, nextId: 5, soldiers: [{ id: 3, kind: 'archer', battles: 2, merits: 1, level: 1 } as const] };
    new CampaignSave(store, 5).update(next);
    const again = new CampaignSave(store, 5);
    expect(again.status).toBe('ok');
    expect(again.campaign).toEqual(next);
  });

  it('內容有問題時不讀取，也不會自動覆寫', () => {
    for (const bad of ['{壞掉', '{"version":2}', 'null']) {
      const store = memory(bad);
      const save = new CampaignSave(store, 5);
      expect(save.status).toBe('broken');
      expect(save.campaign).toEqual(newCampaign());
      expect(store.value).toBe(bad);
    }
  });

  it('舊版規則的存檔不會讀取，也不會自動覆寫；更新進度後才取代', () => {
    const old = '{"version":1,"levelIndex":2,"soldiers":[],"nextId":30}';
    const store = memory(old);
    const save = new CampaignSave(store, 5);
    expect(save.status).toBe('outdated');
    expect(save.campaign).toEqual(newCampaign());
    expect(store.value).toBe(old);
    save.update(newCampaign());
    expect(save.status).toBe('ok');
    expect(new CampaignSave(store, 5).status).toBe('ok');
  });

  it('瀏覽器不能存檔時，這次遊玩仍會保留進度', () => {
    const blocked: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    for (const store of [null, blocked]) {
      const save = new CampaignSave(store, 5);
      expect(save.status).toBe('unavailable');
      save.update({ ...newCampaign(), levelIndex: 1 });
      expect(save.campaign.levelIndex).toBe(1);
      expect(save.status).toBe('unavailable');
    }
  });
});
