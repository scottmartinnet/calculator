import { separators } from './numbers.js';
import {
  undo,
  deleteCharBackward,
  deleteCharForward,
  cursorCharLeft,
  cursorCharRight,
  cursorLineUp,
  cursorLineDown,
  cursorDocStart,
  cursorDocEnd,
} from '@codemirror/commands';
import { deleteBracketPair } from '@codemirror/autocomplete';
import { el, icon, openMenu } from './menu.js';
import { answers, typeText, move, newLine, convertAbove, phraseAbove, useNativeKeyboard } from './editor.js';
import { settings, setSetting } from './store.js';
import { CODES } from './units.js';

const HOLD = 380;
const SPACED = { '÷': ' ÷ ', '×': ' × ', '−': ' − ', '+': ' + ', '=': ' = ' };
// A short pulse per key: 20 ms, chosen by feel on a real phone; also Android's own fallback key click.
const buzz = () => navigator.vibrate?.(20);
const quiet = (b) => {
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  return b;
};
const button = (props, ...kids) => el('button', { type: 'button', ...props }, ...kids);
const month = (k) => new Date(2000, new Date().getMonth() + k, 1).toLocaleString('en-US', { month: 'short' });

// The row above the digits, chosen with the key at the top right. An entry is [text, ...what holding it offers].
const SETS = {
  variables: { name: 'Variables', sign: 'x', keys: (names) => [['='], ...names.map((n) => [n])] },
  dates: {
    name: 'Dates & time',
    sign: '◷',
    keys: () => {
      const y = new Date().getFullYear();
      return [
        ['today', 'tomorrow', 'yesterday', 'now'],
        ['to ', 'from ', 'until '],
        [`${month(0)} `, `${month(1)} `, `${month(2)} `, String(y), String(y + 1)],
        ['days', 'hours', 'minutes'],
        ['weeks', 'workdays'],
        ['months'],
        ['years'],
        ['am', ':'],
        ['pm', ':'],
        ['ago'],
      ];
    },
  },
  percent: {
    name: 'Percentages',
    sign: '%',
    keys: () => [
      ['% of ', '% off ', '% on '],
      ['is what % of ', 'is what % off ', 'is what % on '],
      ['to '],
      ['as %'],
      ['of what', 'off what', 'on what'],
    ],
  },
  currency: {
    name: 'Currencies',
    sign: '$',
    keys: () => {
      const pins = settings.pins.filter((c) => CODES.includes(c)),
        first = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'INR', 'MXN'],
        rest = [...new Set([...first, ...CODES])].filter((c) => !pins.includes(c)).map((c) => [c]);
      return [...pins.map((c) => [c]), ['$', '£', '¥', '₹'], ['€'], ...rest.slice(0, 3), ['in '], ...rest.slice(3)];
    },
  },
  general: {
    name: 'General',
    sign: '√',
    keys: () => [['('], [')'], ['='], ['$', '€', '£'], ['^', '^2', '^3'], ['√'], ['in '], ['total', 'average', 'prev']],
  },
};

// On a computer (desk) there are no letters to switch to, and hiding it is a choice that stays.
export function createKeypad(view, { desk = false, onHide } = {}) {
  let native = false,
    row = '';
  const before = () => {
    const { head } = view.state.selection.main;
    return view.state.sliceDoc(view.state.doc.lineAt(head).from, head);
  };
  // Operators and words bring their own spaces, without doubling one that is already there.
  function put(t) {
    const so = before();
    if (phraseAbove(view, t)) return;
    if (t === '√') t = 'sqrt(';
    // An operator at the start of a line goes in bare: typeText links the answer above.
    if (SPACED[t]) t = so.trim() ? SPACED[t] : t;
    else if (/^\p{L}/u.test(t) && t.length > 1 && so && !/[\s($€£]$/.test(so)) t = ` ${t}`;
    typeText(view, so.endsWith(' ') ? t.replace(/^ /, '') : t);
  }
  const type = (t) => {
    put(t);
    if (/^(#|\/\/) $/.test(t)) setNative(true);
  };
  const clearLine = () => {
    const l = view.state.doc.lineAt(view.state.selection.main.head);
    view.dispatch({ changes: { from: l.from, to: l.to }, userEvent: 'delete' });
  };
  const clearSheet = () => view.dispatch({ changes: { from: 0, to: view.state.doc.length }, userEvent: 'delete' });

  /* ---------- one press: tap, or hold and slide to an option ---------- */
  // more: [{ label, run }]; hold: takes over the gesture; repeat: tap again while held
  function press(b, { tap, more, hold, repeat }) {
    let timer,
      mode = '',
      popup,
      picked = -1,
      x0 = 0,
      y0 = 0,
      grip;
    const highlight = (k) => {
      picked = k;
      [...popup.children].forEach((c, i) => c.classList.toggle('on', i === k));
    };
    const open = () => {
      mode = 'popup';
      popup = el('div', { class: 'more' }, ...more.map((m) => el('span', {}, m.label)));
      root.append(popup);
      const r = b.getBoundingClientRect(),
        w = popup.offsetWidth;
      popup.style.left = `${Math.max(4, Math.min(repeat ? r.left - w - 4 : r.left - 5, innerWidth - w - 4))}px`;
      popup.style.top = `${repeat ? r.top + (r.height - popup.offsetHeight) / 2 : r.top - popup.offsetHeight - 4}px`;
      highlight(repeat ? -1 : 0);
    };
    const finish = () => {
      clearTimeout(timer);
      b.classList.remove('down');
      popup?.remove();
      popup = null;
      mode = '';
      root.classList.remove('tracking');
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (e.button) return;
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      b.classList.add('down');
      mode = 'down';
      x0 = e.clientX;
      y0 = e.clientY;
      if (repeat) {
        tap();
        const again = () => {
          if (picked < 0) tap();
          timer = setTimeout(again, 70);
        };
        timer = setTimeout(() => {
          open();
          again();
        }, HOLD);
        return;
      }
      if (more || hold)
        timer = setTimeout(() => {
          if (hold) {
            mode = 'hold';
            grip = hold();
          } else open();
        }, HOLD);
    });
    b.addEventListener('pointermove', (e) => {
      if (mode === 'hold') grip(e.clientX - x0, e.clientY - y0);
      if (mode !== 'popup') return;
      const boxes = [...popup.children].map((c) => c.getBoundingClientRect()),
        key = b.getBoundingClientRect();
      if (repeat) return highlight(boxes.findIndex((r) => e.clientX >= r.left && e.clientX < r.right + 4));
      if (e.clientY > key.bottom + 24) return highlight(-1); // slide down to change your mind
      const k = boxes.findIndex((r) => e.clientX < r.right);
      highlight(k < 0 ? boxes.length - 1 : k);
    });
    b.addEventListener('pointerup', () => {
      const was = mode,
        k = picked;
      finish();
      picked = -1;
      if (was === 'popup') {
        if (k >= 0) more[k].run();
      } else if (was === 'down' && !repeat) tap();
    });
    b.addEventListener('pointercancel', () => {
      finish();
      picked = -1;
    });
    b.addEventListener('click', (e) => {
      if (e.detail === 0) tap();
    }); // keyboards and screen readers
    if (more || hold) b.classList.add('has-more');
    return b;
  }
  const options = (list) => (list.length ? list.map((t) => ({ label: t.trim(), run: () => type(t) })) : undefined);

  const pin = (code) => {
    const on = settings.pins.includes(code);
    return [
      {
        label: on ? 'Unpin' : 'Pin',
        run: () => {
          setSetting('pins', on ? settings.pins.filter((c) => c !== code) : [...settings.pins, code]);
          refresh();
        },
      },
    ];
  };

  // Holding 2 turns the pad into a trackpad for the cursor.
  const trackpad = () => {
    let col = 0,
      line = 0;
    root.classList.add('tracking');
    const step = (want, have, back, on) => {
      for (; have < want; have++) on(view);
      for (; have > want; have--) back(view);
      return have;
    };
    return (dx, dy) => {
      col = step(Math.round(dx / 10), col, cursorCharLeft, cursorCharRight);
      line = step(Math.round(dy / 28), line, cursorLineUp, cursorLineDown);
    };
  };

  /* ---------- keys ---------- */
  const other = { label: ',', run: () => type(other.label) };
  const keys = el('div', { class: 'keys' }),
    key = (label, cls, name, how) => press(button({ class: `key ${cls}`, 'aria-label': name }, label), how);
  const digit = (d, extra = {}) => key(d, 'digit', d, { tap: () => type(d), ...extra });
  const op = (t, more = []) => key(t, 'fn', t, { tap: () => type(t), more: options(more) });
  const point = key('.', 'digit', 'Decimal point', { tap: () => type(point.textContent), more: [other, ...options([':', '# ', '// '])] });
  const divide = op('÷', ['/', ' mod ']);
  const slash = key('/', 'fn', 'Slash', { tap: () => type('/') });
  const chooser = button({ class: 'key fn chooser' }, el('span'), icon('updown'));
  chooser.addEventListener('pointerdown', (e) => e.preventDefault());
  chooser.onclick = () =>
    openMenu(
      chooser,
      Object.entries(SETS).map(([id, s]) => ({
        label: `${s.sign}\u2002 ${s.name}`,
        on: settings.keyset === id,
        run: () => {
          buzz();
          setSetting('keyset', id);
          row = '';
          refresh();
        },
      })),
    );
  keys.append(
    digit('7'),
    digit('8'),
    digit('9', { more: [{ label: icon('arrows'), run: () => root.classList.add('cursor') }] }),
    divide,
    slash,
    chooser,
    digit('4'),
    digit('5'),
    digit('6'),
    op('×', ['^', '^2']),
    key(icon('back'), 'fn back', 'Delete', {
      tap: () => deleteBracketPair(view) || deleteCharBackward(view),
      repeat: true,
      more: [
        { label: 'clear sheet', run: clearSheet },
        { label: 'clear line', run: clearLine },
      ],
    }),
    digit('1'),
    digit('2', { hold: trackpad }),
    digit('3'),
    op('−', ['(', ')']),
    key('%', 'digit', 'Percent', { tap: () => type('%'), more: options(['% of ', '% off ', '% on ']) }),
    digit('0', { more: options(['k', 'M', 'B']) }),
    point,
    op('+'),
    key(icon('enter'), 'enter', 'New line', {
      tap: () => newLine(view),
      more: [
        {
          label: 'total',
          run: () => {
            newLine(view);
            typeText(view, 'total');
          },
        },
      ],
    }),
  );

  /* ---------- cursor pad, from holding 9 ---------- */
  const arrow = (name, label, run, cls = '') => {
    const b = quiet(button({ class: `key ${cls}`, 'aria-label': label }, icon(name)));
    let t;
    const stop = () => {
      clearTimeout(t);
      b.classList.remove('down');
    };
    b.addEventListener('pointerdown', () => {
      b.classList.add('down');
      run(view);
      const again = () => {
        run(view);
        t = setTimeout(again, 70);
      };
      t = setTimeout(again, HOLD);
    });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, stop);
    b.addEventListener('click', (e) => {
      if (e.detail === 0) run(view);
    });
    return b;
  };
  const back = quiet(button({ class: 'key', onclick: () => root.classList.remove('cursor') }, '123'));
  const cursor = el(
    'div',
    { class: 'cursorpad' },
    arrow('top', 'Start of sheet', cursorDocStart),
    back,
    arrow('bottom', 'End of sheet', cursorDocEnd),
    el('i'),
    arrow('up', 'Up', cursorLineUp),
    el('i'),
    arrow('left', 'Left', cursorCharLeft),
    arrow('downward', 'Down', cursorLineDown),
    arrow('right', 'Right', cursorCharRight),
    arrow('lineup', 'Move line up', move(-1), 'fn'),
    arrow('forward', 'Delete forwards', deleteCharForward, 'fn'),
    arrow('linedown', 'Move line down', move(1), 'fn'),
  );

  /* ---------- bottom bar and frame ---------- */
  const swap = el('div', { class: 'swap', role: 'group', 'aria-label': 'Keyboard' });
  function setNative(on) {
    if (desk) return;
    native = on;
    root.classList.toggle('native', on);
    root.classList.remove('cursor');
    [...swap.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === (on ? 0 : 1))));
    useNativeKeyboard(view, on);
    if (view.hasFocus) {
      view.contentDOM.blur();
      view.focus();
    } // Android re-reads inputmode on focus
  }
  swap.append(
    quiet(button({ onclick: () => setNative(true) }, 'abc')),
    quiet(button({ 'aria-pressed': 'true', onclick: () => setNative(false) }, '123')),
  );
  const bar = el(
    'div',
    { class: 'padbar' },
    quiet(button({ class: 'plain', 'aria-label': 'Hide keypad', onclick: () => (desk ? onHide() : view.contentDOM.blur()) }, icon('down'))),
    desk ? '' : swap,
    quiet(button({ class: 'plain', 'aria-label': 'Undo', onclick: () => undo(view) }, icon('undo'))),
  );
  const suggest = el('div', { class: 'suggest' });
  const root = el('section', { class: 'keypad', 'aria-label': 'Keypad' }, suggest, keys, cursor, bar);
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.keys button, .cursorpad button, .padbar button')) buzz();
  });
  root.addEventListener('mousedown', (e) => e.preventDefault()); // keep the sheet focused
  if (desk) {
    root.addEventListener(
      'pointerdown',
      () => {
        if (!view.hasFocus) view.focus();
      },
      true,
    );
    suggest.addEventListener(
      'wheel',
      (e) => {
        if (!e.deltaX && e.deltaY) {
          e.preventDefault();
          suggest.scrollLeft += e.deltaY;
        }
      },
      { passive: false },
    ); // a mouse can't swipe
  }
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  suggest.addEventListener(
    'touchmove',
    (e) => {
      if (root.querySelector('.more')) e.preventDefault();
    },
    { passive: false },
  ); // sliding to an option must not scroll the row

  function refresh() {
    root.hidden = desk && view.state.readOnly;
    const dot = separators(settings.region).point;
    if (point.textContent !== dot) {
      point.textContent = dot;
      other.label = dot === '.' ? ',' : '.';
    }
    const set = SETS[settings.keyset] || SETS.general,
      names = [...view.state.field(answers).names].reverse();
    const list = set.keys(names),
      now = set.name + JSON.stringify(list);
    if (now === row) return; // rebuilding would drop a key that is being pressed
    row = now;
    divide.hidden = set === SETS.dates;
    slash.hidden = !divide.hidden;
    chooser.firstChild.textContent = set.sign;
    chooser.setAttribute('aria-label', `Key row: ${set.name}`);
    suggest.replaceChildren(
      ...list.map(([t, ...more]) =>
        press(button({ class: SETS.variables === set && t !== '=' ? 'name' : '' }, t.trim()), {
          tap: () => {
            buzz();
            if (!(CODES.includes(t) && convertAbove(view, t))) type(t);
          },
          more: set === SETS.currency && CODES.includes(t) ? pin(t) : options(more),
        }),
      ),
      set === SETS.variables && !names.length ? el('span', {}, 'Names you define appear here') : '',
    );
    suggest.scrollLeft = 0;
  }
  return { root, refresh, setNative, isNative: () => native };
}
