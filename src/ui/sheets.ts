// Opening, saving and making sheets.
import type { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { answers, picks, expandLinks, sheetState, refreshed, type Ui } from '../editor.ts';
import { bare, type Result } from '../engine.ts';
import { richLines } from '../export.ts';
import { metaField, renameIn, type Meta } from '../lines.ts';
import { copy, toast, openMenu, el } from '../menu.ts';
import { answerMenu, speakSoon } from './answer.ts';
import { drawList, closeDrawer, listOrder } from './list.ts';
import { loadGlobals } from './rates.ts';
import { touch, places, app, $, narrow, onBack } from './state.ts';
import { showTotal } from './total.ts';
import * as store from '../store.ts';
import { settings, DEFINITIONS, type Sheet } from '../store.ts';

let saving = 0,
  stopWaiting: (() => void) | null = null; // for the back button, while the keypad is up
export const ui: Ui = {
  copy: (r, line) =>
    copy(
      settings.copyAs === 'line' ? withAnswer(line, r) : settings.copyAs === 'number' ? (bare(r, settings.region) ?? '') : (r.text ?? ''),
    ),
  touch,
  renamed: (a, b, n, sheets, back) =>
    toast(`Renamed ${a} to ${b} in ${places(n, sheets)}`, {
      label: 'Undo',
      run: () => {
        back();
        app.view.focus();
      },
    }),
  askRename: (a, b, n, run, sheets) =>
    toast(`Rename ${a} to ${b} in ${places(n, sheets)}${sheets ? '' : ' below'}?`, {
      label: 'Rename',
      run: () => {
        run();
        app.view.focus();
      },
    }),
  shared: () => app.current === DEFINITIONS,
  elsewhere,
  inColour: richLines,
  menu: answerMenu,
  slider: (at, bar) => {
    openMenu(at, [bar], { held: true }).addEventListener('beforetoggle', (e) => {
      if (e.newState === 'closed' && document.activeElement === bar) app.view.focus();
    });
    bar.focus();
  },
  update(u) {
    const extras = u.startState.field(metaField, false) !== u.state.field(metaField);
    if (u.docChanged || extras) {
      clearTimeout(saving);
      saving = window.setTimeout(() => save(true), 250);
      app.dirty = true;
    }
    if (
      u.docChanged ||
      u.selectionSet ||
      u.focusChanged ||
      u.startState.field(answers, false) !== u.state.field(answers) ||
      u.startState.field(picks, false) !== u.state.field(picks)
    ) {
      showTotal();
      if (u.docChanged) showTitle();
      app.pad?.refresh();
    }
    if (settings.speak !== 'off' && u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete')))
      speakSoon();
    if (u.focusChanged) showTyping();
  },
};
// The keypad is up while the sheet has the focus, and stays up when only the whole window has lost it.
export function showTyping() {
  const typing = !!app.resume || (touch ? document.activeElement === app.view.contentDOM : app.view.hasFocus);
  document.documentElement.classList.toggle('typing', typing);
  stopWaiting?.();
  stopWaiting = touch && typing ? onBack(() => app.view.contentDOM.blur()) : null;
}
// Renaming on the Definitions sheet: the other sheets that use the name.
function elsewhere(pairs: [old: string, now: string][]) {
  const found = store
    .allSheets()
    .map((s) => ({ id: s.id, was: s.text, now: renameIn(s.text, pairs, settings.dividers) }))
    .filter((s) => s.now !== s.was);
  const uses = (s: { was: string; now: string }) => {
    const a = s.was.split('\n'),
      b = s.now.split('\n');
    return a.reduce((k, l, i) => k + +(l !== b[i]), 0);
  };
  const put = (from: 'was' | 'now', to: 'was' | 'now') => {
    for (const s of found) if (store.getSheet(s.id)?.text === s[from]) store.saveSheet(s.id, { text: s[to] });
    drawList();
  };
  return {
    count: found.reduce((n, s) => n + uses(s), 0),
    sheets: found.length,
    run: () => put('was', 'now'),
    undo: () => put('now', 'was'),
  };
}
export const withAnswer = (line: string, r: Result) => `${expandLinks(app.view.state, line).trim()} = ${r.text}`;

export function save(redraw = false) {
  clearTimeout(saving);
  if (!app.dirty || !app.current) return;
  app.dirty = false;
  store.saveSheet(app.current, { text: app.view.state.doc.toString(), meta: app.view.state.field(metaField) }, true);
  if (app.current === DEFINITIONS) loadGlobals();
  if (redraw) drawList();
}
// Coming back to a sheet returns to the same spot, with its undo history if it was open since the page loaded.
const kept = new Map<string, EditorState>();
export function leave() {
  if (!app.view || !app.current) return;
  const top = app.view.scrollDOM.scrollTop,
    line = app.view.lineBlockAtHeight(Math.max(0, top - app.view.documentPadding.top)),
    text = app.view.coordsAtPos(line.from);
  store.setPlace(app.current, {
    at: app.view.state.selection.main.head,
    top: line.from,
    past: text ? Math.round(app.view.scrollDOM.getBoundingClientRect().top - text.top) : 0,
  });
  kept.delete(app.current);
  kept.set(app.current, app.view.state);
  if (kept.size > 20) kept.delete(kept.keys().next().value!);
}
export function open(id: string, focus = true) {
  save();
  leave();
  const s = store.getSheet(id) || (id === DEFINITIONS ? store.saveSheet(id, {}) : null);
  if (!s) return openFirst();
  app.current = id;
  store.setLastOpen(id);
  try {
    sessionStorage.setItem('calc.tab', id);
  } catch {
    /* nowhere to keep it */
  }
  const locked = !!(s.archived || s.trashed);
  const native = !touch || !!app.pad?.isNative(),
    old = kept.get(id),
    bare = (m?: Meta) => JSON.stringify((m || []).filter(Boolean));
  const same = old && old.doc.toString() === s.text && old.readOnly === locked && bare(old.field(metaField)) === bare(s.meta);
  const state = same ? old : sheetState({ text: s.text, meta: s.meta, locked, native, ui });
  if (app.view) app.view.setState(state);
  else app.view = new EditorView({ state, parent: $('editor') });
  if (same) app.view.dispatch({ effects: refreshed(native) });
  $('locked').hidden = !locked;
  if (locked)
    $('locked').replaceChildren(
      s.trashed ? 'This sheet is in the trash.' : 'This sheet is archived.',
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            store.saveSheet(id, { archived: false, trashed: false });
            open(id);
          },
        },
        'Restore',
      ),
    );
  $('hint').hidden = id !== DEFINITIONS;
  closeDrawer();
  drawList();
  showTotal();
  app.pad?.refresh();
  const place = store.getPlace(id),
    end = app.view.state.doc.length,
    at = Math.min(place?.at ?? end, end);
  app.view.dispatch({
    selection: { anchor: at },
    effects: place
      ? EditorView.scrollIntoView(Math.min(place.top, end), { y: 'start', yMargin: -place.past })
      : EditorView.scrollIntoView(at),
  });
  if (focus && !locked) app.view.focus();
  showTitle();
  requestAnimationFrame(() => {
    settle();
    showTitle();
  });
}
// A sheet that fits on the screen is shown from its top.
export function settle() {
  const { view } = app;
  if (view.lineBlockAt(view.state.doc.length).bottom + view.documentPadding.top <= view.scrollDOM.clientHeight)
    view.scrollDOM.scrollTop = 0;
}
// The sheet's title is its first line. Once that has scrolled away the bar at the top shows it, where the list of sheets doesn't.
export function showTitle() {
  const s = { text: app.view.state.doc.toString() },
    name = app.current === DEFINITIONS ? 'Definitions' : s.text.trim() ? store.titleOf(s) : '',
    { doc } = app.view.state;
  let n = 1;
  while (n < doc.lines && !doc.line(n).text.trim()) n++;
  const listed = !narrow.matches && settings.sidebar,
    gone = app.view.scrollDOM.scrollTop > app.view.lineBlockAt(doc.line(n).from).bottom;
  $('sheet-title').textContent = app.current === DEFINITIONS || (!listed && gone) ? name : '';
  $('sheet-title')
    .closest('main')!
    .classList.toggle('scrolled', app.view.scrollDOM.scrollTop > 4);
  document.title = name ? `${name} – Calculator` : 'Calculator';
}
const visible = () =>
  store
    .allSheets()
    .filter((s) => !s.trashed && !s.archived)
    .sort((a, b) => b.modified - a.modified);
export function openFirst() {
  const s = visible()[0] || store.newSheet();
  open(s.id, !touch);
}
export function create(props?: Partial<Sheet>) {
  const s = store.getSheet(app.current);
  if (s && !s.text.trim() && !props && !app.view.state.doc.length && app.current !== DEFINITIONS && !s.archived && !s.trashed) {
    closeDrawer();
    return app.view.focus();
  }
  if (settings.heading && !props) return createWithHeading();
  open(store.newSheet(props || { folder: s?.folder }).id);
}
export function createWithHeading() {
  if (app.view.state.doc.length || app.current === DEFINITIONS || app.view.state.readOnly)
    open(store.newSheet({ folder: store.getSheet(app.current)?.folder }).id);
  else {
    closeDrawer();
    app.view.focus();
  }
  app.pad?.setNative(true);
  app.view.dispatch({ changes: { from: 0, insert: '# ' }, selection: { anchor: 2 }, userEvent: 'input' });
}
export const duplicate = (id: string) => {
  save();
  const c = store.getSheet(id);
  if (!c) return;
  open(store.newSheet({ text: c.text, meta: c.meta, folder: c.folder }).id);
};
// Holding or right-clicking a New button.
export function newMenu(e: MouseEvent) {
  e.preventDefault();
  openMenu(
    e.currentTarget as HTMLElement,
    [
      { label: 'New sheet with a heading', run: createWithHeading },
      app.current !== DEFINITIONS && app.view.state.doc.length > 0 && { label: 'Duplicate this sheet', run: () => duplicate(app.current) },
    ],
    { held: true },
  );
}

// Holding or right-clicking the button that opens the list: the sheets either side of this one, in the list's order.
export function neighbours() {
  save();
  const live = visible().sort(listOrder),
    folders = store.getFolders(),
    at = (s: Sheet) => folders.indexOf(s.folder ?? '');
  const order = live.sort((a, b) => at(a) - at(b)),
    i = order.findIndex((s) => s.id === app.current);
  return i < 0 ? [undefined, order[0]] : [order[i - 1], order[i + 1]];
}
export function nearbyMenu(e: MouseEvent) {
  e.preventDefault();
  const [before, after] = neighbours();
  const go = (word: string, s?: Sheet) => {
    if (!s) return null;
    const t = store.titleOf(s);
    return { label: `${word}: ${t.length > 30 ? t.slice(0, 29).trim() + '…' : t}`, run: () => open(s.id) };
  };
  const items = [go('Previous', before), go('Next', after)].filter(Boolean);
  if (items.length) openMenu($('toggle'), items, { held: true });
}
