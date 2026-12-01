import { button, el } from './dom';

export interface DialogAction {
  readonly id: string;
  readonly text: string;
  readonly primary?: boolean;
  readonly run: () => void;
}

/** 選單、說明和結算使用的視窗；開啟時會擋住後面的戰場 */
export class Dialog {
  private readonly backdrop = el('div', 'backdrop');
  private readonly box = el('section', 'dialog');

  constructor(root: HTMLElement) {
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-modal', 'true');
    this.backdrop.hidden = true;
    this.backdrop.append(this.box);
    root.append(this.backdrop);
  }

  get isOpen(): boolean {
    return !this.backdrop.hidden;
  }

  show(title: string, body: readonly (string | Node)[], actions: readonly DialogAction[], wide = false): void {
    const heading = el('h1', '', title);
    heading.id = 'dialog-title';
    this.box.setAttribute('aria-labelledby', heading.id);
    this.box.classList.toggle('wide', wide);
    const content = body.map((b) => (typeof b === 'string' ? el('p', '', b) : b));
    const bar = el('div', 'dialog-actions', ...actions.map((a) => button(a.id, a.text, a.run, a.primary ? 'primary' : '')));
    this.box.replaceChildren(heading, ...content, ...(actions.length > 0 ? [bar] : []));
    this.box.scrollTop = 0;
    this.backdrop.hidden = false;
  }

  close(): void {
    this.backdrop.hidden = true;
  }
}
