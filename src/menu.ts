type Props<K extends keyof HTMLElementTagNameMap> = {
  [P in Exclude<keyof HTMLElementTagNameMap[K], 'style' | 'sandbox'>]?: HTMLElementTagNameMap[K][P] | null;
} & {
  [name: `aria-${string}` | `data-${string}`]: string | null;
  class?: string;
  style?: string;
  sandbox?: string;
};
export type Kid = Node | string | null | undefined | false;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const { class: cls, ...rest } = props,
    n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const [k, v] of Object.entries(rest))
    k in n && k !== 'popover' ? Object.assign(n, { [k]: v }) : v !== null && n.setAttribute(k, String(v));
  n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return n;
}
const PATHS = {
  menu: 'M4 6h16M4 12h16M4 18h16',
  plus: 'M12 5v14M5 12h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  down: 'm6 9 6 6 6-6',
  back: 'M20 5H9.2a2 2 0 0 0-1.5.7L2.6 11.3a1 1 0 0 0 0 1.4l5.1 5.6a2 2 0 0 0 1.5.7H20a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zM17 9.5l-5 5M12 9.5l5 5',
  enter: 'M20 5v6a4 4 0 0 1-4 4H5M9 11l-4 4 4 4',
  updown: 'm8 10 4-4 4 4M8 14l4 4 4-4',
  arrows:
    'M12 3v18M3 12h18M9.500 5.500 12 3l2.500 2.500M9.500 18.500 12 21l2.500-2.500M5.500 9.500 3 12l2.500 2.500M18.500 9.500 21 12l-2.500 2.500',
  top: 'M5 4h14M12 20V8M7 13l5-5 5 5',
  bottom: 'M5 20h14M12 4v12M7 11l5 5 5-5',
  up: 'M12 20V5M6 11l6-6 6 6',
  downward: 'M12 4v15M6 13l6 6 6-6',
  left: 'M20 12H5M11 6l-6 6 6 6',
  right: 'M4 12h15M13 6l6 6-6 6',
  lineup: 'M4 4h16v16H4zM8 14l4-4 4 4',
  linedown: 'M4 4h16v16H4zM8 10l4 4 4-4',
  forward:
    'M4 5h10.800a2 2 0 0 1 1.500.7l5.100 5.600a1 1 0 0 1 0 1.400l-5.100 5.600a2 2 0 0 1-1.500.7H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 9.500l5 5M12 9.500l-5 5',
  pin: 'M12 21v-7M7 14h10l-2-4V4H9v6z',
};
export type Icon = keyof typeof PATHS;
export const icon = (name: Icon) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `icon i-${name}`);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name]);
  s.append(p);
  return s;
};

// A tap outside something open only closes it: nothing under the finger gets the tap.
const REST = ['pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu'];
const swallow = (e: Event) => {
  if (e.type === 'click' && !(e as MouseEvent).detail) return letGo(); // from the keyboard
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.type === 'click') letGo();
};
const letGo = () => REST.forEach((t) => removeEventListener(t, swallow, true));
addEventListener('pointerdown', letGo, true);
export function onlyCloses(e: Event, close: () => void) {
  swallow(e);
  REST.forEach((t) => addEventListener(t, swallow, true));
  close();
}

// held: opened by a finger that is still down, whose release must not count as a tap outside and close it.
export interface MenuItem {
  label: string;
  run?: () => unknown;
  on?: boolean;
  danger?: boolean;
  items?: MenuItems; // a menu of its own, in the place of this one
}
export type MenuItems = (MenuItem | Node | '-' | false | null | undefined | '' | 0)[]; // - is a line between groups
export type At = Element | { x: number; y: number };
export interface MenuOptions {
  held?: boolean;
}
export function openMenu(at: At, items: MenuItems, { held }: MenuOptions = {}) {
  const box = el('div', { class: 'menu', role: 'menu', popover: held ? 'manual' : 'auto' });
  const outside = (e: Event) => {
    if (e instanceof KeyboardEvent) {
      if (held && e.key === 'Escape') box.hidePopover();
    } else if (!box.contains(e.target as Node)) onlyCloses(e, () => box.hidePopover());
  };
  const fill = (list: MenuItems) =>
    box.replaceChildren(
      ...list
        .filter((i) => !!i)
        .map((i) => {
          if (i === '-') return el('hr');
          if (i instanceof Node) return i;
          const b = el(
            'button',
            { type: 'button', role: 'menuitem', class: i.danger ? 'danger' : '' },
            el('span', {}, i.label),
            i.on ? '✓' : i.items ? '›' : null,
          );
          b.onclick = () => {
            if (i.items) {
              fill(i.items);
              place();
            } else {
              box.hidePopover();
              i.run?.();
            }
          };
          return b;
        }),
    );
  const place = () => {
    const r = at instanceof Element ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
    const w = box.offsetWidth,
      h = box.offsetHeight;
    const below = r.bottom + h + 12 < innerHeight;
    box.style.left = `${Math.max(8, Math.min(at instanceof Element && r.left > innerWidth / 2 ? r.right - w : r.left, innerWidth - w - 8))}px`;
    box.style.top = `${Math.max(8, below ? r.bottom + 4 : Math.min(r.top - h - 4, innerHeight - h - 8))}px`;
  };
  fill(items);
  box.addEventListener('mousedown', (e) => e.preventDefault()); // the sheet keeps its focus, and the phone its keypad
  // Everything outside an open dialog is out of reach, so its menus go inside it.
  (document.querySelector('dialog[open]') || document.body).append(box);
  box.addEventListener('toggle', (e) => {
    if (e.newState === 'closed') {
      box.remove();
      for (const t of ['pointerdown', 'keydown']) removeEventListener(t, outside, true);
    }
  });
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, outside, true);
  box.addEventListener('keydown', (e) => {
    const b = [...box.querySelectorAll('button')],
      k = b.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') b[(k + 1) % b.length]?.focus();
    else if (e.key === 'ArrowUp') b.at(k - 1 < 0 ? -1 : k - 1)?.focus();
    else return;
    e.preventDefault();
  });
  box.showPopover();
  place();
  return box;
}

let timer: number | undefined;
export function toast(msg: string, action?: { label: string; run: () => unknown }) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { class: 'toast', role: 'status' }, msg);
  if (action)
    t.append(
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            t.remove();
            action.run();
          },
        },
        action.label,
      ),
    );
  document.body.append(t);
  clearTimeout(timer);
  timer = window.setTimeout(() => t.remove(), action ? 6000 : 1800);
}
export async function copy(text: string, html?: string) {
  try {
    if (navigator.clipboard && html && window.ClipboardItem)
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) }),
      ]);
    else if (navigator.clipboard) await navigator.clipboard.writeText(text);
    else {
      // plain http, e.g. over home wifi
      const put = (e: ClipboardEvent) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.clipboardData?.setData('text/plain', text);
        if (html) e.clipboardData?.setData('text/html', html);
      };
      document.addEventListener('copy', put, { capture: true, once: true });
      const ok = document.execCommand('copy');
      document.removeEventListener('copy', put, { capture: true });
      if (!ok) throw new Error('copy refused');
    }
    toast('Copied');
  } catch {
    toast("Couldn't reach the clipboard");
  }
}
