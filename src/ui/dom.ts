/** Minimal DOM helpers — enough structure to build panels without a framework. */

type Child = Node | string | number | null | undefined | false;

export interface ElProps {
  class?: string;
  text?: string;
  html?: string;
  title?: string;
  id?: string;
  value?: string;
  type?: string;
  disabled?: boolean;
  checked?: boolean;
  style?: Partial<CSSStyleDeclaration>;
  data?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (ev: Event) => void>>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.html !== undefined) node.innerHTML = props.html;
  if (props.title) node.title = props.title;
  if (props.id) node.id = props.id;

  if (props.value !== undefined && 'value' in node) (node as HTMLInputElement).value = props.value;
  if (props.type && 'type' in node) (node as HTMLInputElement).type = props.type;
  if (props.disabled !== undefined && 'disabled' in node) (node as HTMLButtonElement).disabled = props.disabled;
  if (props.checked !== undefined && 'checked' in node) (node as HTMLInputElement).checked = props.checked;

  if (props.style) Object.assign(node.style, props.style);
  if (props.data) for (const [k, v] of Object.entries(props.data)) node.dataset[k] = v;
  if (props.on) {
    for (const [evt, fn] of Object.entries(props.on)) {
      if (fn) node.addEventListener(evt, fn as EventListener);
    }
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
  }

  return node;
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function qs<T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(sel);
  if (!found) throw new Error(`missing element: ${sel}`);
  return found;
}

/** A labelled progress bar used for hp, xp, and wave progress. */
export function bar(fraction: number, color: string, label?: string): HTMLElement {
  const f = Math.max(0, Math.min(1, fraction));
  return el(
    'div',
    { class: 'bar' },
    el('div', { class: 'bar-fill', style: { width: `${f * 100}%`, background: color } }),
    label ? el('span', { class: 'bar-label', text: label }) : null,
  );
}

/** Fires `fn` at most once per animation frame. */
export function rafThrottle(fn: () => void): () => void {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}
