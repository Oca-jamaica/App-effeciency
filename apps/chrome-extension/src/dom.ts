/** A tiny helper for building the interface without a framework. */

export type Child = Node | string | number | null | undefined | false | Child[];
type Handler = (e: Event) => void;
export interface Props {
  class?: string;
  style?: Partial<CSSStyleDeclaration> | Record<string, string>;
  [attr: string]: unknown;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as Handler);
    else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v);
    else if (k === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

/** Replaces an element's contents. */
export function mount(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  append(el, children);
}

/** True while the person is typing in a field inside `root` (so a background refresh can wait). */
export function isEditing(root: Element): boolean {
  const a = document.activeElement;
  return !!a && root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
}

export function chips<T extends string | number>(options: readonly { value: T; label: string }[], selected: T | readonly T[] | null, onPick: (v: T) => void, label?: string): HTMLElement {
  const isOn = (v: T) => (Array.isArray(selected) ? (selected as readonly T[]).includes(v) : selected === v);
  return h(
    'div',
    { class: 'chips', role: 'group', 'aria-label': label },
    options.map((o) => h('button', { type: 'button', class: `chip${isOn(o.value) ? ' on' : ''}`, 'aria-pressed': String(isOn(o.value)), onClick: () => onPick(o.value) }, o.label)),
  );
}

export function checkbox(checked: boolean, label: string, onToggle: () => void): HTMLElement {
  return h(
    'button',
    { type: 'button', role: 'checkbox', 'aria-checked': String(checked), 'aria-label': label, class: `check${checked ? ' on' : ''}`, onClick: (e: Event) => { e.stopPropagation(); onToggle(); } },
    checked ? svg('M3.5 8.5l3 3 6-7') : null,
  );
}

export function svg(path: string, size = 12): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 16 16');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '2.2');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  s.appendChild(p);
  return s;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
export type ToastAction = { label: string; run: () => void };
/** A short message at the bottom of the screen, with an optional action (Undo, Add a note…). */
export function toast(message: string, action?: ToastAction | (() => void)): void {
  document.querySelector('.toast')?.remove();
  if (toastTimer) clearTimeout(toastTimer);
  const act = typeof action === 'function' ? { label: 'Undo', run: action } : action;
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, message), act ? h('button', { type: 'button', onClick: () => { el.remove(); act.run(); } }, act.label) : null);
  document.body.appendChild(el);
  toastTimer = setTimeout(() => el.remove(), act ? 6000 : 2800);
}
