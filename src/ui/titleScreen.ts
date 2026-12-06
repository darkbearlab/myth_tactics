import { button, el } from './dom';

/** 入口選單的一個選項 */
export interface TitleItem {
  readonly id: string;
  readonly text: string;
  /** 選項下方的小字 */
  readonly note?: string;
  readonly primary?: boolean;
  readonly run: () => void;
}

export interface TitleGroup {
  readonly title: string;
  /** 群組上方的提示，例如存檔有問題 */
  readonly notes?: readonly { readonly text: string; readonly tone: 'warning' | 'highlight' | 'note' }[];
  readonly items: readonly TitleItem[];
}

/**
 * 入口選單（全螢幕）。選任何一項都會先關掉選單，再執行那一項；
 * 子頁面（設定、說明、封存……）用對話框顯示，返回時重新開啟選單。
 */
export class TitleScreen {
  private readonly root = el('div', 'title-screen');

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  show(title: string, subtitle: string, groups: readonly TitleGroup[], footer: string): void {
    const column = el('div', 'title-column');
    for (const g of groups) {
      const section = el('section', 'title-group', el('h2', '', g.title));
      for (const n of g.notes ?? []) section.append(el('p', n.tone, n.text));
      for (const item of g.items) {
        const b = button(`title-${item.id}`, item.text, () => {
          this.hide();
          item.run();
        }, item.primary ? 'primary' : '');
        section.append(item.note ? el('div', 'title-item', b, el('span', 'note', item.note)) : el('div', 'title-item', b));
      }
      column.append(section);
    }
    this.root.replaceChildren(
      el('header', 'title-head', el('h1', '', title), el('p', 'title-sub', subtitle)),
      column,
      el('footer', 'title-foot', footer),
    );
    this.root.hidden = false;
    this.root.querySelector<HTMLButtonElement>('button.primary')?.focus();
  }

  hide(): void {
    this.root.hidden = true;
  }
}
