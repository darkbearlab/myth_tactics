import { describe, expect, it } from 'vitest';
import type { TagId } from '../src/sim/data/tags';
import { TAG_DEFS } from '../src/sim/data/tags';
import { isOutputTag } from '../src/ui/tagIcons';

describe('單位卡的標籤圖示（SPEC §7.8）', () => {
  it('只有直接改變傷害或命中的標籤有圖示', () => {
    const shown = (Object.keys(TAG_DEFS) as TagId[]).filter(isOutputTag).sort();
    expect(shown).toEqual(['antiLarge', 'bloodRage', 'brace', 'breach', 'duelist', 'holy', 'steadyAim', 'sunrise']);
  });
});
