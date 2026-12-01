export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...content: (string | Node)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...content);
  return e;
}

/** 按下後放開焦點，避免之後按空白鍵時又觸發同一個按鈕 */
export function button(id: string, text: string, onClick: (e: MouseEvent) => void, className = ''): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.dataset.id = id;
  b.addEventListener('click', (e) => {
    b.blur();
    onClick(e);
  });
  return b;
}

export function definitions(className: string, rows: readonly (readonly string[])[]): HTMLDListElement {
  const list = el('dl', className);
  for (const [term = '', text = ''] of rows) list.append(el('dt', '', term), el('dd', '', text));
  return list;
}
