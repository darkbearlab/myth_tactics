/** 選取和編隊。這是操作狀態，不會存進 sim（SPEC §5.2）。 */
export class Selection {
  private selected = new Set<number>();
  private readonly saved = new Map<number, readonly number[]>();

  /** 由小到大排列 */
  get ids(): number[] {
    return [...this.selected].sort((a, b) => a - b);
  }

  get size(): number {
    return this.selected.size;
  }

  has(id: number): boolean {
    return this.selected.has(id);
  }

  /** 點選：沒有按 Shift 時只選這一個；按住 Shift 時加選或取消 */
  click(id: number | null, shift: boolean): void {
    if (id === null) {
      if (!shift) this.selected.clear();
    } else if (!shift) this.selected = new Set([id]);
    else if (!this.selected.delete(id)) this.selected.add(id);
  }

  /** 框選：沒有按 Shift 時取代目前的選取；按住 Shift 時全部加選 */
  box(ids: readonly number[], shift: boolean): void {
    this.selected = new Set(shift ? [...this.selected, ...ids] : ids);
  }

  /** 移除不符合條件的單位，例如已經陣亡的人；編隊會保留，選取時再過濾 */
  retain(keep: (id: number) => boolean): void {
    for (const id of this.selected) if (!keep(id)) this.selected.delete(id);
  }

  clear(): void {
    this.selected.clear();
  }

  /** 儲存編隊；沒有選取任何人時不儲存，回傳 false */
  saveGroup(slot: number): boolean {
    if (this.selected.size === 0) return false;
    this.saved.set(slot, this.ids);
    return true;
  }

  /** 編隊成員，可能包含已經陣亡的人；沒有存過時是空的 */
  group(slot: number): readonly number[] {
    return this.saved.get(slot) ?? [];
  }

  /** 選取編隊；沒有存過時維持目前的選取，回傳 false */
  recallGroup(slot: number): boolean {
    const ids = this.saved.get(slot);
    if (!ids) return false;
    this.selected = new Set(ids);
    return true;
  }

  /** 重新開始或換場景時，單位編號會代表不同的人，所以全部清掉 */
  reset(): void {
    this.selected.clear();
    this.saved.clear();
  }
}
