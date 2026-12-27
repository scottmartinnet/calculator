import './style.css';
import { redo } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { context, recase, chosen, recalc } from './editor.ts';
import { createKeypad } from './keypad.ts';
import { openMenu, icon } from './menu.ts';
import { showAbout, showHelp, showReference } from './ui/help.ts';
import { searchSheets, trash, drawList } from './ui/list.ts';
import { loadGlobals, keepRatesFresh } from './ui/rates.ts';
import { showSettings, apply } from './ui/settings.ts';
import { copyLines, copyItems, sendItems } from './ui/share.ts';
import { create, neighbours, open, openFirst, createWithHeading, showTitle, showTyping, settle, save, leave } from './ui/sheets.ts';
import { touch, $, app, MOD } from './ui/state.ts';
import * as store from './store.ts';
import { settings, DEFINITIONS } from './store.ts';

document.documentElement.classList.toggle('touch', touch);

context.settings = settings;
context.rates = store.getRates()?.rates;
loadGlobals();

$('more').onclick = () =>
  openMenu($('more'), [
    touch
      ? { label: 'Redo', run: () => redo(app.view) }
      : { label: settings.keypad ? 'Hide keypad' : 'Show keypad', run: () => showKeypad(!settings.keypad) },
    {
      label: 'Find in sheet',
      run: () => {
        openSearchPanel(app.view);
      },
    },
    { label: 'Copy with answers', run: () => copyLines() },
    !app.view.state.readOnly &&
      /\p{L}/u.test(app.view.state.sliceDoc(app.view.state.selection.main.from, app.view.state.selection.main.to)) && {
        label: 'Capitals',
        items: (
          [
            ['upper', 'ALL CAPITALS'],
            ['lower', 'no capitals'],
            ['title', 'First Letters'],
          ] as const
        ).map(([k, label]) => ({ label, run: () => recase(app.view, k) })),
      },
    chosen(app.view.state).length > 0 && {
      label: `Copy ${chosen(app.view.state).length} selected ${chosen(app.view.state).length === 1 ? 'line' : 'lines'}`,
      items: copyItems(chosen(app.view.state)),
    },
    ...sendItems(() => [app.view.state], true),
    '-',
    { label: 'Settings', run: showSettings },
    { label: 'How it works', run: showHelp },
    { label: 'Reference', run: showReference },
    { label: 'About', run: showAbout },
  ]);
// Keys for the whole window. Browsers keep ⌘N and Ctrl+N to themselves unless this is installed as an app.
const mac = MOD === '⌘';
addEventListener(
  'keydown',
  (e) => {
    const mod = mac ? e.metaKey : e.ctrlKey,
      k = e.key.toLowerCase();
    if (!mod || document.querySelector('dialog[open]')) return;
    const run =
      (k === 'enter' && e.shiftKey) || (k === 'n' && !e.shiftKey && !e.altKey)
        ? () => create()
        : k === 'f' && e.shiftKey
          ? searchSheets
          : e.altKey && (k === 'arrowup' || k === 'arrowdown')
            ? () => {
                const s = neighbours()[k === 'arrowup' ? 0 : 1];
                if (s) open(s.id);
              }
            : k === 'backspace' && (mac ? e.ctrlKey : e.shiftKey) && app.current !== DEFINITIONS && !store.getSheet(app.current)?.trashed
              ? () => trash(app.current)
              : null;
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  },
  true,
);
for (const [id, name] of [
  ['toggle', 'menu'],
  ['new2', 'plus'],
  ['more', 'more'],
] as const)
  $(id).append(icon(name));
if (!touch) for (const b of document.querySelectorAll<HTMLButtonElement>('header button')) b.title = b.ariaLabel ?? '';

// On a computer the keypad is there when asked for, and the choice is remembered.
function showKeypad(on: boolean) {
  store.setSetting('keypad', on);
  if (on && !app.pad) {
    app.pad = createKeypad(app.view, { desk: true, onHide: () => showKeypad(false) });
    $('pad').append(app.pad.root);
  }
  document.documentElement.classList.toggle('desk-pad', on);
  app.pad?.refresh();
  app.view.focus();
  app.view.dispatch({ effects: EditorView.scrollIntoView(app.view.state.selection.main.head) });
  requestAnimationFrame(settle);
}

// Swiping sideways below the last line changes between the letters and the number pad.
function swipeKeyboards() {
  let from: { clientX: number; clientY: number } | null = null;
  const area = app.view.scrollDOM,
    edge = 24; // the screen's edges belong to the phone's own back gesture
  area.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0],
        end = app.view.documentTop + app.view.lineBlockAt(app.view.state.doc.length).bottom;
      from =
        e.touches.length === 1 && app.view.hasFocus && t.clientY > end && t.clientX > edge && t.clientX < innerWidth - edge
          ? { clientX: t.clientX, clientY: t.clientY }
          : null;
    },
    { passive: true },
  );
  area.addEventListener('touchcancel', () => {
    from = null;
  });
  area.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0],
      dx = from ? Math.abs(t.clientX - from.clientX) : 0,
      dy = from ? Math.abs(t.clientY - from.clientY) : 0;
    if (dx > 50 && dx > 2 * dy) {
      e.preventDefault();
      navigator.vibrate?.(20);
      app.pad?.setNative(!app.pad.isNative());
    }
    from = null;
  });
}

/* ---------- start ---------- */
apply();
const old = localStorage.getItem('calc.sheet'); // the single sheet from the first version
if (old) {
  const text = JSON.parse(old);
  if (text.trim()) store.newSheet({ text });
  localStorage.removeItem('calc.sheet');
}
store.backupToday();
// A tab opened for one sheet, and any tab that is reloaded, stays on its own sheet.
const linkedTo = /^#sheet=(.+)$/.exec(location.hash)?.[1];
if (linkedTo) history.replaceState(null, '', location.pathname + location.search);
const last = [linkedTo, sessionStorage.getItem('calc.tab'), store.lastOpen()].find(
  (id) => id && (id === DEFINITIONS || store.getSheet(id)),
);
if (last) open(last, !touch);
else openFirst();
// After long enough away, a new sheet if that is wanted: an empty one that is there already will do.
function comeBack() {
  const away = Date.now() - store.leftAt();
  if (!settings.opening || away < settings.opening * 6e4 || document.querySelector('dialog[open]')) return;
  const blank = store.allSheets().find((s) => !s.trashed && !s.archived && !s.text.trim());
  if (blank) open(blank.id, !touch);
  else if (settings.heading) createWithHeading();
  else open(store.newSheet().id, !touch);
}
if (touch) {
  app.pad = createKeypad(app.view);
  $('pad').append(app.pad.root);
  app.pad.refresh();
  swipeKeyboards();
} else if (settings.keypad) showKeypad(true);
if (!linkedTo) comeBack();
if (touch && !app.view.state.readOnly) {
  // Ready to type from the start, with the keypad already there instead of sliding in.
  document.documentElement.classList.add('still');
  app.resume = app.current;
  showTyping();
  takeFocusAgain();
  setTimeout(() => document.documentElement.classList.remove('still'), 300);
}
app.view.scrollDOM.addEventListener('scroll', showTitle, { passive: true });

addEventListener('pagehide', () => {
  save();
  leave();
  if (!document.hidden) store.setLeft();
});
// Android brings the phone's own keyboard up over the keypad for a sheet that still has the focus on coming back.
// So the sheet lets go of it on leaving, and takes it again once the app is in front.
function letGoOfFocus() {
  if (!touch || app.pad?.isNative() || document.activeElement !== app.view.contentDOM) return;
  app.resume = app.current;
  app.view.contentDOM.blur();
}
function takeFocusAgain() {
  if (document.hidden || !document.hasFocus() || !app.resume) return;
  setTimeout(() => {
    if (document.hidden || !app.resume) return;
    const wanted = app.resume === app.current && !app.view.state.readOnly && document.activeElement === document.body;
    app.resume = null;
    if (wanted) app.view.focus();
    showTyping();
  }, 150);
}
addEventListener('focus', takeFocusAgain);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    save();
    leave();
    store.setLeft();
    letGoOfFocus();
  } else {
    store.backupToday();
    const was = app.current;
    comeBack();
    if (touch && (app.resume || app.current !== was)) app.resume = app.current;
    takeFocusAgain();
  }
});
addEventListener('storage', (e) => {
  if (!e.key?.startsWith('calc.')) return;
  if (e.key === `calc.sheet.${app.current}` && !app.dirty) {
    if (e.newValue) open(app.current, false);
    else {
      app.current = '';
      openFirst();
    }
  } else if (e.key === `calc.sheet.${DEFINITIONS}`) {
    loadGlobals();
    app.view.dispatch({ effects: recalc.of(null) });
  }
  drawList();
});
setInterval(() => {
  if (!document.hidden) app.view.dispatch({ effects: recalc.of(null) });
}, 60000);
keepRatesFresh();

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
