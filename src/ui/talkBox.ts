import { el } from './dom';
import { TEXT } from './text';

/** 對話框要顯示的一句 */
export interface TalkShow {
  /** 說話的人的名稱；旁白是 null */
  readonly name: string | null;
  readonly portrait: string | null;
  readonly text: string;
}

/**
 * 對話框（SPEC §22.10）：畫面上下的黑邊、下方的台詞框，以及蓋住整個畫面的點擊層。
 * 對話中玩家不能操作：點一下或按空白鍵、Enter 換下一句，Esc 跳過整段。
 */
export class TalkBox {
  private readonly root = el('div', 'talk');
  private readonly portrait = el('img', 'talk-portrait');
  private readonly name = el('div', 'talk-name');
  private readonly text = el('div', 'talk-text');
  private shown: TalkShow | null = null;

  constructor(
    overlay: HTMLElement,
    private readonly onNext: (skip: boolean) => void,
  ) {
    const box = el('div', 'talk-box', this.portrait, el('div', 'talk-body', this.name, this.text, el('div', 'talk-hint', TEXT.talk.hint)));
    this.root.append(el('div', 'talk-bar talk-bar-top'), el('div', 'talk-bar talk-bar-bottom'), box);
    this.root.hidden = true;
    this.portrait.alt = '';
    this.root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.button === 0) this.onNext(false);
    });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.root.hidden) return;
        // 對話中所有按鍵都不交給遊戲
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (e.code === 'Escape') this.onNext(true);
        else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') this.onNext(false);
      },
      true,
    );
    overlay.append(this.root);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  /** null 時關閉 */
  show(line: TalkShow | null): void {
    if (line === this.shown || (line && this.shown && line.text === this.shown.text && line.name === this.shown.name)) return;
    this.shown = line;
    this.root.hidden = line === null;
    if (!line) return;
    this.name.textContent = line.name ?? TEXT.talk.narrator;
    this.name.classList.toggle('narrator', line.name === null);
    this.text.textContent = line.text;
    this.portrait.hidden = line.portrait === null;
    if (line.portrait) this.portrait.src = line.portrait;
  }
}
