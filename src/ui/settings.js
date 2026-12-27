// Settings, and backups.
import { showLineNumbers, recalc } from '../editor.js';
import { el, toast, openMenu } from '../menu.js';
import { REGIONS } from '../numbers.js';
import { dialog, confirmThen } from './dialogs.js';
import { drawList } from './list.js';
import { loadGlobals } from './rates.js';
import { download } from './share.js';
import { save, open } from './sheets.js';
import { app, $, touch, several } from './state.js';
import * as store from '../store.js';
import { settings, DEFINITIONS } from '../store.js';

// The phone's own bar at the top, in the page's colors.
const BARS = { light: '#fbfbf9', dark: '#17191a' };
export function apply() {
  document.documentElement.dataset.theme = settings.theme;
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => {
    m.content = BARS[settings.theme] ?? Object.values(BARS)[i];
  });
  document.documentElement.style.setProperty('--size', `${settings.size}px`);
  document.documentElement.style.setProperty('--align', settings.align);
  document.documentElement.style.setProperty('--answers', settings.answerAlign);
  document.documentElement.classList.toggle('no-sidebar', !settings.sidebar);
}
let openTab = 'Appearance';
export function showSettings() {
  const set = (k, v) => {
    save();
    store.setSetting(k, v);
    apply();
    loadGlobals();
    if (k === 'sort') drawList();
    if (k === 'region') open(app.current, false);
    if (k === 'numbers') showLineNumbers(app.view, v);
    app.view.requestMeasure();
    app.view.dispatch({ effects: recalc.of(null) });
  };
  const choice = (label, k, opts) =>
    el(
      'label',
      {},
      label,
      el(
        'select',
        { onchange: (e) => set(k, typeof settings[k] === 'number' ? +e.target.value : e.target.value) },
        ...opts.map(([v, t]) => el('option', { value: v, selected: String(settings[k]) === String(v) }, t)),
      ),
    );
  const check = (label, k, on = true, off = false) =>
    el(
      'label',
      {},
      label,
      el('input', { type: 'checkbox', checked: settings[k] !== off, onchange: (e) => set(k, e.target.checked ? on : off) }),
    );
  const file = el('input', {
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
    onchange: async () => {
      try {
        const n = store.restore(await file.files[0].text());
        loadGlobals();
        drawList();
        d.close();
        toast(`Restored ${n} ${n === 1 ? 'sheet' : 'sheets'}`);
        if (n) {
          app.dirty = false;
          open(app.current);
        }
      } catch {
        toast("That file isn't a backup from this app");
      }
    },
  });
  const SIDES = [
      ['left', 'Left'],
      ['center', 'Center'],
      ['right', 'Right'],
    ],
    tabs = el('div', { class: 'tabs', role: 'tablist', tabIndex: -1 });
  const show = (name) => {
    openTab = name;
    for (const t of tabs.children) {
      const on = t.textContent === name;
      t.ariaSelected = String(on);
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).inert = !on;
      if (on) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };
  const group = (name, ...kids) => {
    const id = `tab-${tabs.children.length}`;
    tabs.append(el('button', { type: 'button', role: 'tab', 'aria-controls': id, onclick: () => show(name) }, name));
    return el('div', { id, role: 'tabpanel', 'aria-label': name }, ...kids);
  };
  tabs.onkeydown = (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key],
      all = [...tabs.children];
    if (k) {
      const t = all[(all.indexOf(document.activeElement) + k + all.length) % all.length];
      show(t.textContent);
      t.focus();
    }
  };
  const { point } = REGIONS[settings.region];
  const panels = el(
    'div',
    { class: 'form panels' },
    group(
      'Appearance',
      choice('Theme', 'theme', [
        ['auto', 'Match device'],
        ['light', 'Light'],
        ['dark', 'Dark'],
      ]),
      choice('Text size', 'size', [
        [16, 'Small'],
        [18, 'Medium'],
        [21, 'Large'],
        [25, 'Extra large'],
      ]),
      choice('Line alignment', 'align', SIDES),
      choice('Answer alignment', 'answerAlign', SIDES),
      check('Line numbers', 'numbers'),
      check('Running total', 'total', 'total', 'hidden'),
    ),
    group(
      'Numbers',
      choice(
        'Number format',
        'region',
        Object.entries(REGIONS).map(([k, r]) => [k, r.name]),
      ),
      choice('Decimal places', 'dp', [
        ['auto', 'Automatic'],
        [0, '0'],
        [1, '1'],
        [2, '2'],
        [3, '3'],
        [4, '4'],
      ]),
      check('Thousands separators in answers', 'grouping'),
      check('Separate thousands while typing', 'commas'),
      choice(`Shorten large numbers (3${point}3M)`, 'shorten', [
        ['exact', 'When exact'],
        ['always', 'Always'],
        ['never', 'Never'],
      ]),
    ),
    group(
      'Money',
      choice('$ means', 'dollar', [
        ['USD', 'US dollars'],
        ['CAD', 'Canadian dollars'],
        ['AUD', 'Australian dollars'],
        ['NZD', 'New Zealand dollars'],
        ['HKD', 'Hong Kong dollars'],
        ['SGD', 'Singapore dollars'],
        ['MXN', 'Mexican pesos'],
      ]),
      choice('¥ means', 'yen', [
        ['JPY', 'Japanese yen'],
        ['CNY', 'Chinese yuan'],
      ]),
      check('Round to cents', 'cents'),
      check(`Show ${point}00 on whole amounts`, 'zeros'),
      check('Codes instead of symbols (USD)', 'codes'),
    ),
    group(
      'Dates & units',
      choice('Time between dates', 'spans', [
        ['auto', 'Years, months, weeks, days'],
        ['years', 'Years, months, days'],
        ['months', 'Months, days'],
        ['weeks', 'Weeks, days'],
        ['days', 'Days'],
      ]),
      check('Day before month (4/7 is 4 July)', 'dayFirst'),
      check('Workdays skip US federal holidays', 'holidaysOff'),
      el(
        'label',
        {},
        'Hours in a workday',
        el('input', {
          type: 'number',
          class: 'small',
          min: 0.5,
          max: 24,
          step: 0.5,
          value: settings.dayHours,
          onchange: (e) => {
            const n = Math.min(24, Math.max(0.5, +e.target.value || 8));
            e.target.value = n;
            set('dayHours', n);
          },
        }),
      ),
      choice('Measurement system', 'system', [
        ['us', 'US'],
        ['imperial', 'Imperial'],
        ['metric', 'Metric'],
      ]),
      check('Convert answers to that system', 'localUnits'),
      check('Feet with inches, pounds with ounces', 'compound'),
    ),
    group(
      'Typing',
      check('Spaces around + and =', 'spaces'),
      check('× when you type *', 'times'),
      check('Close brackets and quotes', 'brackets'),
      check('A sign on a new line uses the answer above', 'carry'),
      check('A divider line (---) ends names above it', 'dividers'),
      choice('Renaming a value changes the lines below', 'renaming', [
        ['ask', 'Ask'],
        ['always', 'Always'],
        ['never', 'Never'],
      ]),
      choice(touch ? 'Tapping an answer' : 'Clicking an answer', 'answerClick', [
        ['link', 'Uses it on a later line'],
        ['text', 'Uses it as plain text'],
        ['copy', 'Copies it'],
      ]),
      choice('Copying an answer copies', 'copyAs', [
        ['answer', 'The answer'],
        ['line', 'Line and answer'],
        ['number', 'Number only'],
      ]),
      choice('Speak answers as you type', 'speak', [
        ['off', 'No'],
        ...('speechSynthesis' in window ? [['aloud', 'Out loud']] : []),
        ['reader', 'To a screen reader'],
      ]),
    ),
    group(
      'Sheets',
      choice('Sort by', 'sort', [
        ['modified', 'Last changed'],
        ['created', 'Date created'],
        ['title', 'Title'],
      ]),
      choice('Coming back opens', 'opening', [
        [0, 'The last sheet'],
        [10, 'A new one after 10 minutes'],
        [60, 'A new one after an hour'],
        [720, 'A new one after 12 hours'],
      ]),
      check('New sheets start with a heading', 'heading'),
    ),
  );
  const d = dialog(
    el('h2', {}, 'Settings'),
    tabs,
    panels,
    el(
      'div',
      { class: 'buttons' },
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            save();
            download(`calculator-backup-${new Date().toLocaleDateString('sv')}.json`, 'application/json', store.backup());
          },
        },
        'Back up',
      ),
      el(
        'button',
        {
          type: 'button',
          onclick: (e) => {
            save();
            restoreMenu(e.currentTarget, file, d);
          },
        },
        'Restore',
      ),
      file,
      el('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done'),
    ),
  );
  d.classList.add('settings');
  show(openTab);
  tabs.querySelector('[aria-selected=true]').focus();
}
function restoreMenu(at, file, d) {
  const days = store.dailyBackups();
  if (!days.length) return file.click();
  const name = (day) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  openMenu(at, [
    { label: 'From a file…', run: () => file.click() },
    '-',
    ...days.map((b) => ({
      label: `${name(b.day)} · ${several(JSON.parse(b.json).sheets.filter((s) => s.id !== DEFINITIONS && !s.trashed).length)}`,
      run: () =>
        confirmThen(`Put these sheets back as they were on ${name(b.day)}?`, 'Restore', () => {
          const n = store.restoreDay(b.json);
          app.dirty = false;
          loadGlobals();
          drawList();
          d.close();
          open(app.current);
          toast(`Restored ${n} ${n === 1 ? 'sheet' : 'sheets'} from ${name(b.day)}`);
        }),
    })),
  ]);
}
