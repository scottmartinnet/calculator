import './style.css';
import { EditorView } from '@codemirror/view';
import { undo, redo, deleteLine } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import { calculate, sheetTotal, lastTotal, rangeTotal, bare, shortens } from './engine.js';
import { context, look, rules, recalc, answers, sheetState, setLine, insertAnswer, insertPlain, recase, chosen, picks, coloured, subtotal, move, expandLinks, linkedRow, refreshed, duplicateLine, showLineNumbers } from './editor.js';
import { metaField, renameIn, renameTag, tagsIn, tagName } from './lines.js';
import { unitList, fullName } from './units.js';
import { EXAMPLES } from './reference.js';
import { el, icon, openMenu, toast, copy } from './menu.js';
import { REGIONS, rewrite } from './numbers.js';
import { toImage } from './image.js';
import { FONTS, SIZES, paperRows, paperCSS, paperSection, webPage, richLines, richTable } from './export.js';
import { createKeypad } from './keypad.js';
import * as store from './store.js';

const { settings, DEFINITIONS } = store;
const $ = (id) => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('keypad');
const narrow = matchMedia('(max-width: 760px)');
document.documentElement.classList.toggle('touch', touch);

context.settings = settings;
context.rates = store.getRates()?.rates;

// Rates on a past day are fetched once, the first time a line asks for them.
const past = Object.fromEntries(Object.entries(store.getPastRates()).filter(([, r]) => !r || r.AED)), asked = new Set();
let askSoon = 0;
context.past = (day) => {
  if (day in past) return past[day];
  asked.add(day);
  clearTimeout(askSoon);
  askSoon = setTimeout(fetchPast, 600);          // let the date be typed in full
};
// The European Central Bank's rates where it has them, and a blend of other central banks for everything else.
async function ratesFor(day) {
  const [ecb, all] = await Promise.all([`v1/${day || 'latest'}?base=USD`, `v2/rates?base=USD${day ? `&date=${day}` : ''}`].map(async (path) => {
    const r = await fetch(`https://api.frankfurter.dev/${path}`);
    if (!r.ok && r.status !== 404) throw new Error(r.status);
    return r.ok ? r.json() : null;
  }));
  return ecb || all?.length ? { ...Object.fromEntries((all || []).map((x) => [x.quote, x.rate])), ...ecb?.rates } : null;
}
async function fetchPast() {
  if (!navigator.onLine) return;
  const text = [...asked];
  asked.clear();
  let got = false;
  for (const day of text.slice(-5)) {
    try {
      past[day] = await ratesFor(day);        // null: nothing published for that day
      got = true;
    } catch (e) { console.warn('Past exchange rates unavailable', e); }
  }
  if (!got) return;
  store.setPastRates(past);
  loadGlobals();
  view.dispatch({ effects: recalc.of(null) });
}
const loadGlobals = () => { const { vars, units } = calculate(store.getSheet(DEFINITIONS)?.text || '', { ...rules(), keepNames: true }); Object.assign(context, { globals: { ...vars }, units }); };
loadGlobals();

let current = null, saving = 0, view, pad, query = '';

/* ---------- opening and saving ---------- */
const ui = {
  copy: (r, line) => copy(settings.copyAs === 'line' ? withAnswer(line, r) : settings.copyAs === 'number' ? bare(r, settings.region) : r.text), touch,
  renamed: (a, b, n, sheets, back) => toast(`Renamed ${a} to ${b} in ${places(n, sheets)}`, { label: 'Undo', run: () => { back(); view.focus(); } }),
  askRename: (a, b, n, run, sheets) => toast(`Rename ${a} to ${b} in ${places(n, sheets)}${sheets ? '' : ' below'}?`, { label: 'Rename', run: () => { run(); view.focus(); } }),
  shared: () => current === DEFINITIONS,
  elsewhere,
  inColour: richLines,
  menu: answerMenu,
  slider: (at, bar) => { openMenu(at, [bar], { held: true }).addEventListener('beforetoggle', (e) => { if (e.newState === 'closed' && document.activeElement === bar) view.focus(); }); bar.focus(); },
  update(u) {
    const extras = u.startState.field(metaField, false) !== u.state.field(metaField);
    if (u.docChanged || extras) { clearTimeout(saving); saving = setTimeout(() => save(true), 250); dirty = true; }
    if (u.docChanged || u.selectionSet || u.focusChanged || u.startState.field(answers, false) !== u.state.field(answers) || u.startState.field(picks, false) !== u.state.field(picks)) { showTotal(); if (u.docChanged) showTitle(); pad?.refresh(); }
    if (settings.speak !== 'off' && u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete'))) speakSoon();
    if (u.focusChanged) document.documentElement.classList.toggle('typing', u.view.hasFocus);
  },
};
const places = (n, sheets) => (sheets ? `${sheets} other ${sheets === 1 ? 'sheet' : 'sheets'}` : `${n} ${n === 1 ? 'place' : 'places'}`);
// Renaming on the Definitions sheet: the other sheets that use the name.
function elsewhere(pairs) {
  const found = store.allSheets().map((s) => ({ id: s.id, was: s.text, now: renameIn(s.text, pairs, settings.dividers) })).filter((s) => s.now !== s.was);
  const uses = (s) => { const a = s.was.split('\n'), b = s.now.split('\n'); return a.reduce((k, l, i) => k + (l !== b[i]), 0); };
  const put = (from, to) => { for (const s of found) if (store.getSheet(s.id)?.text === s[from]) store.saveSheet(s.id, { text: s[to] }); drawList(); };
  return { count: found.reduce((n, s) => n + uses(s), 0), sheets: found.length, run: () => put('was', 'now'), undo: () => put('now', 'was') };
}
const withAnswer = (line, r) => `${expandLinks(view.state, line).trim()} = ${r.text}`;
let dirty = false;
function save(redraw) {
  clearTimeout(saving);
  if (!dirty || !current) return;
  dirty = false;
  store.saveSheet(current, { text: view.state.doc.toString(), meta: view.state.field(metaField) }, true);
  if (current === DEFINITIONS) loadGlobals();
  if (redraw) drawList();
}
// Coming back to a sheet returns to the same spot, with its undo history if it was open since the page loaded.
const kept = new Map();
function leave() {
  if (!view || !current) return;
  const top = view.scrollDOM.scrollTop, line = view.lineBlockAtHeight(Math.max(0, top - view.documentPadding.top)), text = view.coordsAtPos(line.from);
  store.setPlace(current, { at: view.state.selection.main.head, top: line.from, past: text ? Math.round(view.scrollDOM.getBoundingClientRect().top - text.top) : 0 });
  kept.delete(current);
  kept.set(current, view.state);
  if (kept.size > 20) kept.delete(kept.keys().next().value);
}
function open(id, focus = true) {
  save();
  leave();
  const s = store.getSheet(id) || (id === DEFINITIONS ? store.saveSheet(id, {}) : null);
  if (!s) return openFirst();
  current = id;
  store.setLastOpen(id);
  try { sessionStorage.setItem('calc.tab', id); } catch { /* nowhere to keep it */ }
  const locked = !!(s.archived || s.trashed);
  const native = !touch || pad?.isNative(), old = kept.get(id), bare = (m) => JSON.stringify((m || []).filter(Boolean));
  const same = old && old.doc.toString() === s.text && old.readOnly === locked && bare(old.field(metaField)) === bare(s.meta);
  const state = same ? old : sheetState({ text: s.text, meta: s.meta, locked, native, ui });
  if (view) view.setState(state); else view = new EditorView({ state, parent: $('editor') });
  if (same) view.dispatch({ effects: refreshed(native) });
  $('locked').hidden = !locked;
  if (locked) $('locked').replaceChildren(s.trashed ? 'This sheet is in the trash.' : 'This sheet is archived.', el('button', { type: 'button', onclick: () => { store.saveSheet(id, { archived: false, trashed: false }); open(id); } }, 'Restore'));
  $('hint').hidden = id !== DEFINITIONS;
  closeDrawer();
  drawList();
  showTotal();
  pad?.refresh();
  const place = store.getPlace(id), end = view.state.doc.length, at = Math.min(place?.at ?? end, end);
  view.dispatch({ selection: { anchor: at }, effects: place ? EditorView.scrollIntoView(Math.min(place.top, end), { y: 'start', yMargin: -place.past }) : EditorView.scrollIntoView(at) });
  if (focus && !locked) view.focus();
  showTitle();
  requestAnimationFrame(showTitle);
}
// The sheet's title is its first line. Once that has scrolled away the bar at the top shows it, where the list of sheets doesn't.
function showTitle() {
  const s = { text: view.state.doc.toString() }, name = current === DEFINITIONS ? 'Definitions' : s.text.trim() ? store.titleOf(s) : '', { doc } = view.state;
  let n = 1;
  while (n < doc.lines && !doc.line(n).text.trim()) n++;
  const listed = !narrow.matches && settings.sidebar, gone = view.scrollDOM.scrollTop > view.lineBlockAt(doc.line(n).from).bottom;
  $('sheet-title').textContent = current === DEFINITIONS || (!listed && gone) ? name : '';
  document.title = name ? `${name} – Calc` : 'Calc';
}
const visible = () => store.allSheets().filter((s) => !s.trashed && !s.archived).sort((a, b) => b.modified - a.modified);
function openFirst() { const s = visible()[0] || store.newSheet(); open(s.id, !touch); }
function create(props) {
  const s = store.getSheet(current);
  if (s && !s.text.trim() && !props && !view.state.doc.length && current !== DEFINITIONS && !s.archived && !s.trashed) { closeDrawer(); return view.focus(); }
  if (settings.heading && !props) return createWithHeading();
  open(store.newSheet(props || { folder: s?.folder }).id);
}
function createWithHeading() {
  if (view.state.doc.length || current === DEFINITIONS || view.state.readOnly) open(store.newSheet({ folder: store.getSheet(current)?.folder }).id);
  else { closeDrawer(); view.focus(); }
  pad?.setNative(true);
  view.dispatch({ changes: { from: 0, insert: '# ' }, selection: { anchor: 2 }, userEvent: 'input' });
}
const duplicate = (id) => { save(); const c = store.getSheet(id); open(store.newSheet({ text: c.text, meta: c.meta, folder: c.folder }).id); };
// Holding or right-clicking a New button.
function newMenu(e) {
  e.preventDefault();
  openMenu(e.currentTarget, [{ label: 'New sheet with a heading', run: createWithHeading }, current !== DEFINITIONS && view.state.doc.length > 0 && { label: 'Duplicate this sheet', run: () => duplicate(current) }], { held: true });
}

// Holding or right-clicking the button that opens the list: the sheets either side of this one, in the list's order.
function neighbours() {
  save();
  const live = visible().sort(listOrder), folders = store.getFolders(), at = (s) => folders.indexOf(s.folder);
  const order = live.sort((a, b) => at(a) - at(b)), i = order.findIndex((s) => s.id === current);
  return i < 0 ? [undefined, order[0]] : [order[i - 1], order[i + 1]];
}
function nearbyMenu(e) {
  e.preventDefault();
  const [before, after] = neighbours();
  const go = (word, s) => { if (!s) return null; const t = store.titleOf(s); return { label: `${word}: ${t.length > 30 ? t.slice(0, 29).trim() + '…' : t}`, run: () => open(s.id) }; };
  const items = [go('Previous', before), go('Next', after)].filter(Boolean);
  if (items.length) openMenu($('toggle'), items, { held: true });
}

/* ---------- list of sheets ---------- */
const ORDERS = { modified: (a, b) => b.modified - a.modified, created: (a, b) => b.created - a.created, title: (a, b) => store.titleOf(a).localeCompare(store.titleOf(b), undefined, { numeric: true }) };
const listOrder = (a, b) => (b.pinned || 0) - (a.pinned || 0) || (ORDERS[settings.sort] || ORDERS.modified)(a, b) || b.modified - a.modified;
const when = (t) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return d.toLocaleString(undefined, today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); };
const lineCount = (s) => { const n = s.text.split('\n').filter((l) => l.trim()).length; return `${n} ${n === 1 ? 'line' : 'lines'}`; };
const openGroups = new Set(['']);
// Several sheets chosen at once: with ⌘ or Shift and a click, or from a sheet's menu.
const picked = new Set();
let picking = false, pickFrom = null;
const shownIds = () => [...$('list').querySelectorAll('li')].filter((l) => l.offsetParent).map((l) => l.dataset.id);
function pickRow(id, e) {
  const add = MOD === '⌘' ? e.metaKey : e.ctrlKey, binned = (x) => !!store.getSheet(x)?.trashed, start = pickFrom || (current !== DEFINITIONS && current), from = start && binned(start) === binned(id) ? start : null;
  if (!add && !e.shiftKey && !picking) { endPicking(false); return open(id); }
  for (const x of picked) if (binned(x) !== binned(id)) picked.delete(x);          // the trash and the rest are chosen separately
  if (!picked.size && !picking && from) picked.add(from);
  if (e.shiftKey && from) {
    const ids = shownIds(), [a, b] = [ids.indexOf(from), ids.indexOf(id)].sort((x, y) => x - y);
    if (a >= 0) { if (!add && !picking) picked.clear(); ids.slice(a, b + 1).filter((x) => binned(x) === binned(id)).forEach((x) => picked.add(x)); }
  } else { if (picked.has(id)) picked.delete(id); else picked.add(id); pickFrom = id; }
  drawList();
  $('list').querySelector(`li[data-id="${id}"] .open`)?.focus();
}
function endPicking(redraw = true) { picked.clear(); picking = false; pickFrom = null; if (redraw) drawList(); }
const several = (n) => `${n} ${n === 1 ? 'sheet' : 'sheets'}`;
// Changes some sheets together, with one Undo for all of them.
function changeSheets(ids, patch, said) {
  save();
  const at = current, was = ids.map((id) => { const s = store.getSheet(id); return [id, Object.fromEntries(Object.keys(patch).map((k) => [k, s[k]]))]; });
  for (const id of ids) store.saveSheet(id, patch);
  endPicking(false);
  if (ids.includes(current) && (patch.trashed || patch.archived)) { leave(); current = null; openFirst(); }
  else if (ids.includes(current) && ('trashed' in patch || 'archived' in patch)) open(current);
  drawList();
  toast(said, { label: 'Undo', run: () => { for (const [id, old] of was) store.saveSheet(id, old); if (ids.includes(at)) open(at); else drawList(); } });
}
function pickedMenu() {
  const all = [...picked].map((id) => store.getSheet(id)).filter(Boolean), live = all.filter((s) => !s.trashed), n = live.length, ids = live.map((s) => s.id);
  if (!n) return all.length ? [
    { label: `Restore ${several(all.length)}`, run: () => changeSheets(all.map((s) => s.id), { trashed: false }, `Restored ${several(all.length)}`) },
    { label: `Delete ${several(all.length)} for good…`, danger: true, run: () => confirmThen(`Delete ${several(all.length)} for good?`, 'Delete', () => { all.forEach((s) => store.removeSheet(s.id)); if (all.some((s) => s.id === current)) { current = null; dirty = false; openFirst(); } endPicking(); }) },
  ] : [];
  const to = (f) => changeSheets(ids, { folder: f }, `Moved ${several(n)} to ${f || 'Sheets'}`), order = shownIds(), states = () => [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(stateOf), archived = live.every((s) => s.archived);
  return [
    el('p', { class: 'fact' }, several(n)),
    { label: 'Copy with answers', run: () => copy(states().map((s) => asText(s)).join('\n\n')) },
    ...sendItems(states),
    { label: 'Move to', items: [{ label: 'Sheets', run: () => to(undefined) }, ...store.getFolders().map((f) => ({ label: f, run: () => to(f) })), '-', { label: 'New folder…', run: () => newFolder(to) }] },
    { label: archived ? 'Unarchive' : 'Archive', run: () => changeSheets(ids, { archived: !archived }, `${archived ? 'Unarchived' : 'Archived'} ${several(n)}`) },
    '-', { label: 'Move to trash', danger: true, run: () => changeSheets(ids, { trashed: true }, `Moved ${several(n)} to trash`) },
  ];
}
function drawList() {
  const all = store.allSheets().sort(listOrder), q = query.trim().toLowerCase();
  for (const id of picked) if (!all.some((s) => s.id === id)) picked.delete(id);
  const menuFor = (s) => (picked.has(s.id) && picked.size > 1 ? pickedMenu() : sheetMenu(s));
  const more = picked.size > 1 || picking ? el('button', { type: 'button', class: 'plain', 'aria-label': 'Options for the chosen sheets', disabled: !picked.size, onclick: (e) => openMenu(e.currentTarget, pickedMenu()) }, icon('more')) : null;
  $('picked').hidden = !more;
  if (more) $('picked').replaceChildren(el('span', {}, picked.size ? `${picked.size} selected` : 'Choose sheets'), more, el('button', { type: 'button', onclick: () => { endPicking(); } }, 'Done'));
  const item = (s) => {
    const li = el('li', { 'data-id': s.id, class: `${s.id === current ? 'on' : ''}${picked.has(s.id) ? ' picked' : ''}`, draggable: !touch && !s.trashed && !s.archived }, el('button', { type: 'button', class: 'open', 'aria-pressed': picking || picked.size ? String(picked.has(s.id)) : null, onclick: (e) => pickRow(s.id, e) }, el('span', { class: 'title' }, store.titleOf(s)), el('span', { class: 'when' }, s.pinned ? icon('pin') : null, `${when(s.modified)} · ${lineCount(s)}`)));
    const more = el('button', { type: 'button', class: 'plain more-btn', 'aria-label': `Options for ${store.titleOf(s)}`, onclick: () => openMenu(more, menuFor(s)) }, icon('more'));
    li.append(more);
    li.oncontextmenu = (e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, menuFor(s), { held: true }); };
    li.ondragstart = (e) => e.dataTransfer.setData('text/calc-sheet', picked.has(s.id) ? [...picked].join(' ') : s.id);
    return li;
  };
  if (q) {
    const hits = all.filter((s) => !s.trashed && expandText(s).toLowerCase().includes(q));
    return $('list').replaceChildren(el('ul', {}, ...hits.map(item)), hits.length ? '' : el('p', { class: 'empty' }, 'No sheets match'));
  }
  const group = (name, sheets, opts = {}) => {
    const key = opts.key ?? name, isOpen = openGroups.has(key) || sheets.some((s) => s.id === current);
    const head = el('summary', {}, el('span', {}, name, el('small', {}, String(sheets.length))), opts.menu ? (() => { const b = el('button', { type: 'button', class: 'plain more-btn', 'aria-label': `Options for ${name}`, onclick: (e) => { e.preventDefault(); openMenu(b, opts.menu); } }, icon('more')); return b; })() : null);
    const d = el('details', { open: isOpen }, head, el('ul', {}, ...sheets.map(item)));
    d.ontoggle = () => (d.open ? openGroups.add(key) : openGroups.delete(key));
    if (opts.drop !== undefined) {
      d.ondragover = (e) => { if (e.dataTransfer.types.includes('text/calc-sheet')) { e.preventDefault(); d.classList.add('drop'); } };
      d.ondragleave = () => d.classList.remove('drop');
      d.ondrop = (e) => { e.preventDefault(); const ids = e.dataTransfer.getData('text/calc-sheet').split(' ').filter((id) => store.getSheet(id)); openGroups.add(key); if (ids.length > 1) changeSheets(ids, { folder: opts.drop || undefined }, `Moved ${several(ids.length)} to ${name}`); else { store.saveSheet(ids[0], { folder: opts.drop || undefined }); drawList(); } };
    }
    return d;
  };
  const live = all.filter((s) => !s.trashed && !s.archived), folders = store.getFolders(), archived = all.filter((s) => s.archived && !s.trashed), trashed = all.filter((s) => s.trashed);
  const loose = live.filter((s) => !folders.includes(s.folder));
  $('list').replaceChildren(
    folders.length ? group('Sheets', loose, { key: '', drop: '' }) : el('ul', {}, ...loose.map(item)),
    ...folders.map((f) => group(f, live.filter((s) => s.folder === f), { key: `f:${f}`, drop: f, menu: [
      { label: 'New sheet here', run: () => create({ folder: f }) },
      { label: 'Rename folder', run: () => ask('Rename folder', f, (n) => { if (n === f) return; store.setFolders([...new Set(folders.map((x) => (x === f ? n : x)))].sort()); live.concat(archived, trashed).filter((s) => s.folder === f).forEach((s) => store.saveSheet(s.id, { folder: n })); openGroups.add(`f:${n}`); drawList(); }) },
      { label: 'Remove folder', run: () => { store.setFolders(folders.filter((x) => x !== f)); all.filter((s) => s.folder === f).forEach((s) => store.saveSheet(s.id, { folder: undefined })); drawList(); toast('Folder removed; its sheets are kept'); } },
    ] })),
    archived.length ? group('Archive', archived, { key: 'archive' }) : '',
    trashed.length ? group('Trash', trashed, { key: 'trash', menu: [{ label: 'Empty trash…', danger: true, run: () => confirmThen(`Delete ${trashed.length} ${trashed.length === 1 ? 'sheet' : 'sheets'} for good?`, 'Delete', () => { trashed.forEach((s) => store.removeSheet(s.id)); if (trashed.some((s) => s.id === current)) { current = null; dirty = false; openFirst(); } drawList(); }) }] }) : '',
  );
  $('definitions').classList.toggle('on', current === DEFINITIONS);
}
function trash(id) {
  save();
  store.saveSheet(id, { trashed: true });
  if (id === current) { leave(); current = null; openFirst(); }
  drawList();
  toast('Moved to trash', { label: 'Undo', run: () => { store.saveSheet(id, { trashed: false }); open(id); } });
}
function openTabFor(id) { save(); window.open(`${location.pathname}${location.search}#sheet=${id}`, '_blank', 'noopener'); }
function sheetMenu(s) {
  const set = (patch) => { save(); store.saveSheet(s.id, patch); if (s.id === current) { if (patch.trashed || patch.archived) { current = null; openFirst(); } else if ('trashed' in patch || 'archived' in patch) open(s.id); } drawList(); };
  if (s.trashed) return [{ label: 'Restore', run: () => set({ trashed: false }) }, { label: 'Delete for good…', danger: true, run: () => confirmThen(`Delete “${store.titleOf(s)}” for good?`, 'Delete', () => { store.removeSheet(s.id); if (s.id === current) { current = null; dirty = false; openFirst(); } drawList(); }) }];
  const folders = store.getFolders();
  return [
    { label: s.pinned ? 'Unpin' : 'Pin to top', run: () => set({ pinned: !s.pinned }) },
    { label: 'Duplicate', run: () => duplicate(s.id) },
    !touch && { label: 'Open in a new tab', run: () => openTabFor(s.id) },
    { label: 'Select several…', run: () => { picking = true; picked.add(s.id); pickFrom = s.id; drawList(); } },
    { label: 'Copy with answers', run: () => copyLines(stateOf(s.id)) },
    ...sendItems(() => [stateOf(s.id)], true),
    { label: 'Move to', items: [{ label: 'Sheets', on: !s.folder, run: () => set({ folder: undefined }) }, ...folders.map((f) => ({ label: f, on: s.folder === f, run: () => set({ folder: f }) })), '-', { label: 'New folder…', run: () => newFolder((f) => set({ folder: f })) }] },
    { label: s.archived ? 'Unarchive' : 'Archive', run: () => set({ archived: !s.archived }) },
    '-', { label: 'Move to trash', danger: true, run: () => trash(s.id) },
  ];
}
const newFolder = (then) => ask('New folder', '', (n) => { store.setFolders([...new Set([...store.getFolders(), n])].sort()); openGroups.add(`f:${n}`); then?.(n); drawList(); });

/* ---------- small dialogs ---------- */
function dialog(...kids) {
  const d = el('dialog', { onclose: () => d.remove() }, ...kids);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
function ask(title, value, done) {
  const input = el('input', { value, 'aria-label': title, required: true, maxLength: 60 });
  const d = dialog(el('form', { onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) { d.close(); done(v); } } }, el('h2', {}, title), input, el('div', { class: 'buttons' }, el('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), el('button', { class: 'primary' }, 'Save'))));
  input.select();
}
function confirmThen(question, verb, run) {
  const d = dialog(el('h2', {}, question), el('p', {}, "This can't be undone."), el('div', { class: 'buttons' }, el('button', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Cancel'), el('button', { type: 'button', class: 'primary danger', onclick: () => { d.close(); run(); } }, verb)));
}

/* ---------- an answer's menu ---------- */
function speak(text, slow) {
  const say = new SpeechSynthesisUtterance(rewrite(text, settings.region, 'us'));
  say.lang = 'en-US';
  if (slow) say.rate = 0.6;
  speechSynthesis.cancel();
  speechSynthesis.speak(say);
}
// After a pause in typing, the answer of the line being typed: out loud, or handed to a screen reader.
let speaking = 0, spoken = '';
function speakSoon() {
  clearTimeout(speaking);
  speaking = setTimeout(() => {
    const n = view.state.doc.lineAt(view.state.selection.main.head).number, { text } = view.state.field(answers).results[n - 1], key = `${current} ${n} ${text}`;
    if (text === undefined || key === spoken) return;
    spoken = key;
    if (settings.speak === 'reader') $('live').textContent = rewrite(text, settings.region, 'us'); else speak(text);
  }, 900);
}
function answerMenu(v, n, at, how) {
  const r = v.state.field(answers).results[n - 1], m = v.state.field(metaField)[n - 1] || {}, line = v.state.doc.line(n);
  const total = r.canTotal && v.state.field(answers).results[n]?.kind !== 'total' && { label: 'Make subtotal line', run: () => { subtotal(v, n); v.focus(); } };
  if (!line.text.trim()) return total && !v.state.readOnly && openMenu(at, [total], how);
  if (v.state.readOnly) return r.text !== undefined && openMenu(at, [{ label: 'Copy answer', run: () => copy(r.text) }], how);
  const numeric = r.value && ['num', 'pct'].includes(r.value.t), below = v.state.doc.lineAt(v.state.selection.main.head).number > n;
  const unit = r.value?.t === 'num' && r.value.u?.length && fullName(r.value.u, settings.dollar);
  const swatches = el('div', { class: 'swatches', role: 'group', 'aria-label': 'Highlight' });
  let box;
  for (const c of [undefined, 'yellow', 'green', 'blue', 'pink']) swatches.append(el('button', { type: 'button', class: `hl-${c || 'none'}`, 'aria-label': c ? `Highlight ${c}` : 'No highlight', 'aria-pressed': String(m.hl === c), onclick: () => { box.hidePopover(); setLine(v, n, { hl: c }); } }));
  const several = chosen(v.state), inIt = several.length > 1 && several.includes(n);
  const go = (run) => () => { v.dispatch({ selection: { anchor: line.from } }); run(v); v.focus(); };
  box = openMenu(at, [
    r.value?.t === 'date' && el('p', { class: 'fact' }, new Date(r.value.ms).toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' })),
    unit && el('p', { class: 'fact' }, unit),
    r.text !== undefined && { label: 'Copy answer', run: () => copy(r.text) },
    r.text !== undefined && numeric && { label: 'Copy number only', run: () => copy(bare(r, settings.region)) },
    r.text !== undefined && { label: 'Copy line and answer', run: () => copy(withAnswer(line.text, r)) },
    inIt && { label: `Copy ${several.length} lines`, items: copyItems(several) },
    r.text !== undefined && below && { label: 'Use on current line', run: () => insertAnswer(v, n) },
    r.text !== undefined && below && { label: 'Use as plain text', run: () => insertPlain(v, n) },
    r.text !== undefined && 'speechSynthesis' in window && { label: 'Speak answer', items: [{ label: 'Normally', run: () => speak(r.text) }, { label: 'Slowly', run: () => speak(r.text, true) }] },
    !v.state.readOnly && /⟦\d+⟧/.test(line.text) && { label: 'Unlink answers', run: () => v.dispatch({ changes: { from: line.from, to: line.to, insert: expandLinks(v.state, line.text) }, userEvent: 'input' }) },
    total,
    numeric && { label: 'Decimal places', items: [undefined, 0, 1, 2, 3, 4, 6].map((d) => ({ label: d === undefined ? 'Automatic' : String(d), on: m.dp === d, run: () => setLine(v, n, { dp: d }) })) },
    numeric && shortens(r.value, true) && { label: 'Shorten large number', on: shortens(r.value, m.short ?? look().short), run: () => setLine(v, n, { short: !shortens(r.value, m.short ?? look().short) }) },
    numeric && Math.abs(r.value.n) >= 1000 && { label: 'Thousands separators', on: m.commas ?? settings.grouping, run: () => { const on = !(m.commas ?? settings.grouping); setLine(v, n, { commas: on === settings.grouping ? undefined : on }); } },
    numeric && r.value.u?.[0]?.[0].cur && { label: 'Currency symbol', on: m.symbol !== false, run: () => setLine(v, n, { symbol: m.symbol === false ? undefined : false }) },
    ['dp', 'short', 'commas', 'symbol'].some((k) => m[k] !== undefined) && { label: 'Reset format', run: () => setLine(v, n, { dp: undefined, short: undefined, commas: undefined, symbol: undefined }) },
    '-', swatches, '-',
    ...tagsIn(line.text).map((t) => ({ label: `Rename #${t}…`, run: () => ask(`Rename #${t}`, t, (name) => retag(t, name)) })),
    { label: 'Duplicate line', run: () => { duplicateLine(v, n); v.focus(); } }, { label: 'Move line up', run: go(move(-1)) }, { label: 'Move line down', run: go(move(1)) }, { label: 'Delete line', danger: true, run: go(deleteLine) },
  ], how);
}

function retag(old, typed) {
  const now = tagName(typed), changes = now && now !== old ? renameTag(view.state.doc, old, now) : [];
  if (!now) return toast('A tag starts with a letter and has no symbols');
  if (!changes.length) return;
  view.dispatch({ changes, userEvent: 'rename' });
  toast(`Renamed #${old} to #${now} in ${places(changes.length)}`, { label: 'Undo', run: () => { undo(view); view.focus(); } });
}

/* ---------- running total ---------- */
const KINDS = { total: 'Total', average: 'Average', median: 'Median', count: 'Count' };
function showTotal() {
  if (!view) return;
  const { results } = view.state.field(answers), box = $('total'), rows = chosen(view.state), some = rows.length > 1;
  const kind = settings.total in KINDS ? settings.total : 'total';
  const opts = { rates: context.rates, format: look() };
  const text = some ? rangeTotal(results, rows.map((n) => n - 1), kind, opts) : settings.total !== 'hidden' ? sheetTotal(results, kind, opts) : null, last = !some && settings.total !== 'hidden' && text === null && lastTotal(results, kind, opts);
  box.hidden = text === null && !last;
  if (last) box.replaceChildren(el('span', {}, `${KINDS[kind]} of last ${last.lines} lines`), el('b', {}, last.text)); else if (text !== null) box.replaceChildren(el('span', {}, some ? `${KINDS[kind]} of selection` : KINDS[kind]), el('b', {}, text));
}
$('total').onclick = () => openMenu($('total'), [...Object.entries(KINDS).map(([k, l]) => ({ label: l, on: settings.total === k, run: () => { store.setSetting('total', k); showTotal(); } })), '-', { label: 'Copy', run: () => copy($('total').querySelector('b').textContent) }, 'speechSynthesis' in window && { label: 'Speak', run: () => speak($('total').querySelector('b').textContent) }, { label: 'Hide', run: () => { store.setSetting('total', 'hidden'); showTotal(); } }]);
$('total').onmousedown = (e) => e.preventDefault();

/* ---------- export ---------- */
// A sheet's lines and answers, whether or not it is the one on screen.
const stateOf = (id) => { if (id === current) return view.state; const s = store.getSheet(id); return sheetState({ text: s.text, meta: s.meta, locked: true, native: true, ui }); };
const rows = (state) => { const { results } = state.field(answers); return state.doc.toString().split('\n').map((l, i) => ({ line: expandLinks(state, l), answer: results[i]?.text ?? '', kind: results[i]?.kind })); };
const asText = (state = view.state, only) => { const rs = rows(state).filter((r, i) => !only || only.includes(i + 1)), w = Math.min(60, Math.max(0, ...rs.map((r) => r.line.length))); return rs.map((r) => (r.answer ? `${r.line.padEnd(w)}   ${r.answer}` : r.line)).join('\n'); };
// With answers the clipboard also gets them in colour, as two columns.
const copyLines = (state = view.state, only) => { const all = rows(state); copy(asText(state, only), richTable(coloured(state).map((l, i) => ({ ...l, ...all[i], no: i + 1 })).filter((l) => !only || only.includes(l.no)))); };
const copyItems = (only) => { const { results } = view.state.field(answers), have = only.map((n) => results[n - 1]).filter((r) => r.text !== undefined); return [
  { label: 'Lines and answers', run: () => copyLines(view.state, only) },
  have.length > 0 && { label: 'Answers only', run: () => copy(have.map((r) => r.text).join('\n')) },
  have.length > 0 && { label: 'Numbers only', run: () => copy(have.map((r) => bare(r, settings.region)).join('\n')) },
  { label: 'As an image…', run: () => paper('image', [view.state], only) },
]; };
const csv = (state) => rows(state).map((r) => [r.line, r.answer].map((c) => `"${(/^[=+\-@\t]/.test(c) && !/^-?[$€£¥]?[\d.,]+%?$/.test(c) ? "'" : '') + c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
const fileName = (state) => (rows(state).find((r) => r.line.trim())?.line.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 40) || 'Sheet');
function download(name, type, body) { const a = el('a', { href: URL.createObjectURL(new Blob([body], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
// Printing, a web page and an image ask what to include and how it looks, and remember it.
const PAPER = { print: ['Print or save as PDF', 'Print'], page: ['Save as a web page', 'Save'], image: ['Copy as an image', 'Copy'] };
function paper(kind, states, only) {
  const save = (k) => (e) => { store.setSetting(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value); preview(); };
  const looks = kind !== 'print' && el('div', { class: 'preview' });           // printing has the browser's own preview
  let turn = 0, picture;
  const preview = async () => {
    if (!looks) return;
    if (kind === 'page') { const f = el('iframe', { title: 'Preview', sandbox: '' }); f.srcdoc = asPaper(kind, states, only); return looks.replaceChildren(f); }
    const mine = ++turn, png = await asPaper(kind, states, only).catch(() => null);
    if (mine !== turn || !d.isConnected) return;
    URL.revokeObjectURL(picture);
    looks.replaceChildren(png ? el('img', { alt: 'Preview', src: picture = URL.createObjectURL(png) }) : 'Too long for an image');
  };
  const check = (label, k) => el('label', {}, label, el('input', { type: 'checkbox', checked: settings[k], onchange: save(k) }));
  const choice = (label, k, from) => el('label', {}, label, el('select', { onchange: save(k) }, ...Object.entries(from).map(([v, [t]]) => el('option', { value: v, selected: settings[k] === v }, t))));
  const [title, verb] = PAPER[kind];
  const d = dialog(el('h2', {}, title), el('div', { class: 'form' }, choice('Font', 'printFont', FONTS), choice('Size', 'printSize', SIZES), check('Colors', 'printColours'), check('Notes and # marks', 'printNotes'), check('Line numbers', 'printNumbers'), check('Total', 'printTotal')), looks,
    el('div', { class: 'buttons' }, el('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), el('button', { type: 'button', class: 'primary', autofocus: true, onclick: () => { d.close(); toPaper(kind, states, only); } }, verb)));
  d.addEventListener('close', () => URL.revokeObjectURL(picture));
  preview();
}
// What goes out: an image, a web page's text, or sections for the printer.
const paperLook = () => ({ font: settings.printFont, size: settings.printSize, align: settings.align, colours: settings.printColours, numbers: settings.printNumbers, notes: settings.printNotes });
const paperName = (states) => (states.length > 1 ? `${states.length} sheets` : fileName(states[0]));
function asPaper(kind, states, only) {
  const how = paperLook();
  const word = settings.total in KINDS ? settings.total : 'total', opts = { rates: context.rates, format: look() };
  const totalOf = (state) => { const { results } = state.field(answers), sum = settings.printTotal && (only ? rangeTotal(results, only.map((n) => n - 1), word, opts) : sheetTotal(results, word, opts)), last = settings.printTotal && !only && !sum && lastTotal(results, word, opts); return sum ? [KINDS[word], sum] : last ? [`${KINDS[word]} of last ${last.lines} lines`, last.text] : null; };
  const lines = (state) => paperRows(state, rows(state), how, only);
  if (kind === 'image') return toImage(lines(states[0]), { ...how, total: totalOf(states[0]) });
  const sections = states.map((state) => paperSection(lines(state), { ...how, total: totalOf(state) }));
  return kind === 'page' ? webPage(paperName(states), sections, how) : sections;
}
function toPaper(kind, states, only) {
  const how = paperLook(), made = asPaper(kind, states, only);
  if (kind === 'image') return copyImage(states[0], made);
  if (kind === 'page') return download(`${paperName(states)}.html`, 'text/html', made);
  $('print').className = `paper${how.colours ? ' colours' : ''}`;
  $('print').replaceChildren(el('style', {}, `@media print { ${paperCSS(how)} }`), ...made);
  window.print();
}
async function copyImage(state, png) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('Copied as an image');
  } catch { download(`${fileName(state)}.png`, 'image/png', await png); toast('Saved as an image'); }          // no picture clipboard here
}

// Sharing and exporting: get gives the sheets when they are needed. Several go into one file, one after another.
const sendItems = (get, single) => {
  const texts = () => get().map((s) => asText(s)).join('\n\n'), name = () => { const all = get(); return all.length > 1 ? `${all.length} sheets` : fileName(all[0]); };
  return [
    navigator.share && touch && { label: 'Share', run: () => navigator.share({ text: texts() }).catch(() => {}) },
    { label: 'Export', items: [
      { label: 'Text file', run: () => download(`${name()}.txt`, 'text/plain', texts()) },
      { label: 'Spreadsheet (CSV)', run: () => download(`${name()}.csv`, 'text/csv', '\ufeff' + get().map(csv).join('\r\n\r\n')) },
      { label: 'Web page (HTML)…', run: () => paper('page', get()) },
      single && { label: 'Copy as an image…', run: () => paper('image', get()) },
      { label: 'Print or save as PDF…', run: () => paper('print', get()) },
    ] },
  ];
};

/* ---------- main menu, settings, help ---------- */
const MOD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+', ALT = MOD === '⌘' ? '⌥' : 'Alt+';
$('more').onclick = () => openMenu($('more'), [
  touch ? { label: 'Redo', run: () => redo(view) } : { label: settings.keypad ? 'Hide keypad' : 'Show keypad', run: () => showKeypad(!settings.keypad) },
  { label: 'Find in sheet', run: () => { openSearchPanel(view); } },
  { label: 'Copy with answers', run: () => copyLines() },
  !view.state.readOnly && /\p{L}/u.test(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)) && { label: 'Capitals', items: [['upper', 'ALL CAPITALS'], ['lower', 'no capitals'], ['title', 'First Letters']].map(([k, label]) => ({ label, run: () => recase(view, k) })) },
  chosen(view.state).length > 0 && { label: `Copy ${chosen(view.state).length} selected ${chosen(view.state).length === 1 ? 'line' : 'lines'}`, items: copyItems(chosen(view.state)) },
  ...sendItems(() => [view.state], true),
  '-', { label: 'Settings', run: showSettings }, { label: 'How it works', run: showHelp }, { label: 'Reference', run: showReference },
]);
function apply() {
  document.documentElement.style.colorScheme = settings.theme === 'auto' ? '' : settings.theme;
  document.documentElement.style.setProperty('--size', `${settings.size}px`);
  document.documentElement.style.setProperty('--align', settings.align);
  document.documentElement.style.setProperty('--answers', settings.answerAlign);
  document.documentElement.classList.toggle('no-sidebar', !settings.sidebar);
}
let openTab = 'Appearance';
function showSettings() {
  const set = (k, v) => { save(); store.setSetting(k, v); apply(); loadGlobals(); if (k === 'sort') drawList(); if (k === 'region') open(current, false); if (k === 'numbers') showLineNumbers(view, v); view.requestMeasure(); view.dispatch({ effects: recalc.of(null) }); };
  const choice = (label, k, opts) => el('label', {}, label, el('select', { onchange: (e) => set(k, typeof settings[k] === 'number' ? +e.target.value : e.target.value) }, ...opts.map(([v, t]) => el('option', { value: v, selected: String(settings[k]) === String(v) }, t))));
  const check = (label, k, on = true, off = false) => el('label', {}, label, el('input', { type: 'checkbox', checked: settings[k] !== off, onchange: (e) => set(k, e.target.checked ? on : off) }));
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => { try { const n = store.restore(await file.files[0].text()); loadGlobals(); drawList(); d.close(); toast(`Restored ${n} ${n === 1 ? 'sheet' : 'sheets'}`); if (n) { dirty = false; open(current); } } catch { toast("That file isn't a backup from this app"); } } });
  const SIDES = [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], tabs = el('div', { class: 'tabs', role: 'tablist' });
  const show = (name) => { openTab = name; for (const t of tabs.children) { const on = t.textContent === name; t.ariaSelected = String(on); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).inert = !on; if (on) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } };
  const group = (name, ...kids) => {
    const id = `tab-${tabs.children.length}`;
    tabs.append(el('button', { type: 'button', role: 'tab', 'aria-controls': id, onclick: () => show(name) }, name));
    return el('div', { id, role: 'tabpanel', 'aria-label': name }, ...kids);
  };
  tabs.onkeydown = (e) => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key], all = [...tabs.children]; if (k) { const t = all[(all.indexOf(document.activeElement) + k + all.length) % all.length]; show(t.textContent); t.focus(); } };
  const { point } = REGIONS[settings.region];
  const panels = el('div', { class: 'form panels' },
    group('Appearance',
      choice('Theme', 'theme', [['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark']]),
      choice('Text size', 'size', [[16, 'Small'], [18, 'Medium'], [21, 'Large'], [25, 'Extra large']]),
      choice('Line alignment', 'align', SIDES), choice('Answer alignment', 'answerAlign', SIDES),
      check('Line numbers', 'numbers'), check('Running total', 'total', 'total', 'hidden')),
    group('Numbers',
      choice('Number format', 'region', Object.entries(REGIONS).map(([k, r]) => [k, r.name])),
      choice('Decimal places', 'dp', [['auto', 'Automatic'], [0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4']]),
      check('Thousands separators in answers', 'grouping'), check('Separate thousands while typing', 'commas'),
      choice(`Shorten large numbers (3${point}3M)`, 'shorten', [['exact', 'When exact'], ['always', 'Always'], ['never', 'Never']])),
    group('Money',
      choice('$ means', 'dollar', [['USD', 'US dollars'], ['CAD', 'Canadian dollars'], ['AUD', 'Australian dollars'], ['NZD', 'New Zealand dollars'], ['HKD', 'Hong Kong dollars'], ['SGD', 'Singapore dollars'], ['MXN', 'Mexican pesos']]), choice('¥ means', 'yen', [['JPY', 'Japanese yen'], ['CNY', 'Chinese yuan']]),
      check('Round to cents', 'cents'), check(`Show ${point}00 on whole amounts`, 'zeros'), check('Codes instead of symbols (USD)', 'codes')),
    group('Dates & units',
      choice('Time between dates', 'spans', [['auto', 'Years, months, weeks, days'], ['years', 'Years, months, days'], ['months', 'Months, days'], ['weeks', 'Weeks, days'], ['days', 'Days']]),
      check('Day before month (4/7 is 4 July)', 'dayFirst'), check('Workdays skip US federal holidays', 'holidaysOff'),
      el('label', {}, 'Hours in a workday', el('input', { type: 'number', class: 'small', min: 0.5, max: 24, step: 0.5, value: settings.dayHours, onchange: (e) => { const n = Math.min(24, Math.max(0.5, +e.target.value || 8)); e.target.value = n; set('dayHours', n); } })),
      choice('Measurement system', 'system', [['us', 'US'], ['imperial', 'Imperial'], ['metric', 'Metric']]),
      check('Convert answers to that system', 'localUnits'), check('Feet with inches, pounds with ounces', 'compound')),
    group('Typing',
      check('Spaces around + and =', 'spaces'), check('× when you type *', 'times'), check('Close brackets and quotes', 'brackets'), check('A sign on a new line uses the answer above', 'carry'), check('A divider line (---) ends names above it', 'dividers'),
      choice('Renaming a value changes the lines below', 'renaming', [['ask', 'Ask'], ['always', 'Always'], ['never', 'Never']]),
      choice(touch ? 'Tapping an answer' : 'Clicking an answer', 'answerClick', [['link', 'Uses it on a later line'], ['text', 'Uses it as plain text'], ['copy', 'Copies it']]),
      choice('Copying an answer copies', 'copyAs', [['answer', 'The answer'], ['line', 'Line and answer'], ['number', 'Number only']]),
      choice('Speak answers as you type', 'speak', [['off', 'No'], ...('speechSynthesis' in window ? [['aloud', 'Out loud']] : []), ['reader', 'To a screen reader']])),
    group('Sheets',
      choice('Sort by', 'sort', [['modified', 'Last changed'], ['created', 'Date created'], ['title', 'Title']]),
      choice('Coming back opens', 'opening', [[0, 'The last sheet'], [10, 'A new one after 10 minutes'], [60, 'A new one after an hour'], [720, 'A new one after 12 hours']]),
      check('New sheets start with a heading', 'heading')));
  const d = dialog(el('h2', {}, 'Settings'), tabs, panels,
    el('div', { class: 'buttons' }, el('button', { type: 'button', onclick: () => { save(); download(`calc-backup-${new Date().toLocaleDateString('sv')}.json`, 'application/json', store.backup()); } }, 'Back up'), el('button', { type: 'button', onclick: (e) => { save(); restoreMenu(e.currentTarget, file, d); } }, 'Restore'), file, el('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')));
  d.classList.add('settings');
  show(openTab);
}
function restoreMenu(at, file, d) {
  const days = store.dailyBackups();
  if (!days.length) return file.click();
  const name = (day) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  openMenu(at, [{ label: 'From a file…', run: () => file.click() }, '-', ...days.map((b) => ({ label: `${name(b.day)} · ${several(JSON.parse(b.json).sheets.filter((s) => s.id !== DEFINITIONS && !s.trashed).length)}`, run: () => confirmThen(`Put these sheets back as they were on ${name(b.day)}?`, 'Restore', () => { const n = store.restoreDay(b.json); dirty = false; loadGlobals(); drawList(); d.close(); open(current); toast(`Restored ${n} ${n === 1 ? 'sheet' : 'sheets'} from ${name(b.day)}`); }) }))]);
}
function showHelp() {
  const line = (a, b) => el('div', {}, el('dt', {}, a), el('dd', {}, b));
  const d = dialog(el('h2', {}, 'How it works'), el('dl', {},
    line('rent = $2,000', 'names a value for lines below'), line('+ 5%', 'at the start of a line, carries on from the answer above'), line('total', 'adds up the lines above'), line('line3 + 5', 'uses the answer of line 3'), line('trip cost =', 'with nothing after it, names the total of the lines above'), line('1 box = 12 kg', 'makes a new unit; or: widget = new unit'), line('$12 lunch #food', 'tags a line; then: total of #food'), line('# Trip', 'starts a new section'), line('// note', 'is ignored'), line('"room 12" $80', 'ignores what is in quotation marks; select text and type " to add them'),
    ...(touch ? [line('Tap an answer', 'uses it on a later line, or copies it'), line('Hold an answer', 'format, highlight, move'), line('Tap a linked answer', 'shows its line, or unlinks it'), line('Tap a name', 'shows its value'), line('Tap below the last line', 'adds a total'), line('Swipe below the last line', 'letters or number pad'), line('Hold +', 'starts a sheet from a heading, or copies this one'), line('Hold ☰', 'previous or next sheet'), line('Hold a currency', 'pins it to the front of the row'), line('Hold a dotted key', 'slide to a symbol and let go'), line('Top right key', 'changes the row above the digits'), line('Hold 2 and slide', 'moves the cursor'), line('Hold 9', 'arrow keys'), line('Hold delete', 'slide left to clear the line')]
      : [line('Click an answer', 'uses it on a later line, or copies it'), line('Drag an answer', 'puts it anywhere on a later line'), line('Right-click an answer', 'format, highlight, move'), line('Right-click a number', 'a slider to change it'), line('Right-click a linked answer', 'shows its line, or unlinks it'), line(`${ALT}drag a number`, 'changes it and everything below'), line('Tab', 'completes a name'), line(`${MOD}\\`, 'inserts the answer above'), line(`${MOD === '⌘' ? '⌘' : 'Ctrl+'}click a line`, 'selects several, for a total or to copy'), line(`${MOD === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'}V`, 'pastes answers as plain text'), line(`${ALT}↑ ${ALT}↓`, 'moves a line'), line(`${MOD}D`, 'duplicates a line'), line(`${MOD}Enter`, 'adds a total below'), line(`${MOD === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'}Enter`, 'new sheet'), line(`${MOD === '⌘' ? '⌥⌘' : 'Ctrl+Alt+'}↑ ↓`, 'previous or next sheet'), line(`${MOD === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'}F`, 'searches all sheets'), line(MOD === '⌘' ? '⌃⌘⌫' : 'Ctrl+Shift+Backspace', 'moves this sheet to the trash'), line(`${MOD}F`, 'finds in this sheet'), line(`${MOD === '⌘' ? '⌘' : 'Ctrl+'}click a sheet`, 'selects several; Shift+click for a run of them')])),
    el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')));
}

// Everything that can be typed, with a search. Tapping an example puts it on a new line of the sheet.
function showReference() {
  const list = el('div', { class: 'ref' }), box = el('input', { type: 'search', placeholder: 'Search units and calculations', 'aria-label': 'Search units and calculations' });
  const locked = view.state.readOnly, answer = (q) => calculate(q, rules()).results[0].text ?? '';
  const groups = [...EXAMPLES.map(([name, qs]) => ({ name, rows: qs.map((q) => ({ q: rewrite(q, 'us', settings.region), a: answer(q) })) })), ...unitList().map(({ kind, units }) => ({ name: kind, rows: units.map(([n, sym]) => ({ n, sym })) }))];
  const insert = (q) => { d.close(); const { doc, selection } = view.state, line = doc.lineAt(selection.main.head), empty = !line.text.trim(); view.dispatch({ changes: { from: empty ? line.from : line.to, to: line.to, insert: empty ? q : `\n${q}` }, selection: { anchor: (empty ? line.from : line.to + 1) + q.length }, userEvent: 'input', scrollIntoView: true }); view.focus(); };
  const row = (r) => (r.q ? el('button', { type: 'button', disabled: locked, onclick: () => insert(r.q) }, el('span', {}, r.q), el('b', {}, r.a)) : el('div', {}, el('span', {}, r.n), el('b', {}, r.sym)));
  const draw = () => {
    const words = box.value.trim().toLowerCase().split(/\s+/).filter(Boolean), hit = (r, g) => words.every((w) => `${g.name} ${r.q || `${r.n} ${r.sym}`}`.toLowerCase().includes(w));
    const found = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => hit(r, g)) })).filter((g) => g.rows.length);
    list.replaceChildren(...found.map((g) => el('details', { open: words.length > 0 }, el('summary', {}, el('span', {}, g.name)), ...g.rows.map(row))), found.length ? '' : el('p', { class: 'empty' }, 'Nothing matches'));
  };
  box.oninput = draw;
  draw();
  const d = dialog(el('h2', {}, 'Reference'), box, list, el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')));
  d.classList.add('tall');
}

/* ---------- a linked answer ---------- */
context.linkMenu = (v, pos, id, at, held) => {
  const n = linkedRow(v.state, id), line = n > 0 && v.state.doc.line(n), r = line && v.state.field(answers).results[n - 1], token = `⟦${id}⟧`;
  openMenu(at, [
    el('p', { class: 'fact' }, line ? `Line ${n}: ${expandLinks(v.state, line.text).trim()}` : 'The line this pointed to is gone'),
    line && { label: 'Go to that line', run: () => { v.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.to, { y: 'center' }) }); v.focus(); } },
    r?.text !== undefined && !v.state.readOnly && { label: 'Unlink', run: () => { if (v.state.sliceDoc(pos, pos + token.length) === token) v.dispatch({ changes: { from: pos, to: pos + token.length, insert: r.text }, userEvent: 'input' }); v.focus(); } },
  ], { held });
};

/* ---------- sidebar ---------- */
const side = $('side');
const fitSide = () => { if (narrow.matches) side.setAttribute('popover', 'auto'); else side.removeAttribute('popover'); };
const closeDrawer = () => { if (side.hasAttribute('popover') && side.matches(':popover-open')) side.hidePopover(); };
narrow.addEventListener('change', () => { fitSide(); showTitle(); });
fitSide();
$('toggle').onclick = () => { if (narrow.matches) { view.contentDOM.blur(); side.togglePopover(); } else { store.setSetting('sidebar', !settings.sidebar); apply(); showTitle(); } };
$('new').onclick = $('new2').onclick = () => create();
$('new').oncontextmenu = $('new2').oncontextmenu = newMenu;
$('toggle').oncontextmenu = nearbyMenu;
$('add-folder').onclick = () => newFolder();
$('definitions').onclick = () => open(DEFINITIONS);
$('search').oninput = (e) => { query = e.target.value; drawList(); };
$('search').onkeydown = (e) => {                 // Enter opens the first sheet found, Escape goes back to the sheet
  if (e.key !== 'Enter' && e.key !== 'Escape') return;
  e.preventDefault();
  const hit = e.key === 'Enter' && query.trim() && $('list').querySelector('.open');
  e.target.value = query = '';
  if (hit) hit.click(); else { closeDrawer(); drawList(); view.focus(); }
};
function searchSheets() {
  if (narrow.matches) { if (!side.matches(':popover-open')) side.showPopover(); } else if (!settings.sidebar) { store.setSetting('sidebar', true); apply(); }
  $('search').focus();
  $('search').select();
}
// In the list: Delete puts the chosen sheets in the trash, Escape lets go of them.
$('list').onkeydown = (e) => {
  if (e.key === 'Escape' && (picked.size || picking)) return endPicking();
  const li = e.target.closest('li');
  if ((e.key !== 'Delete' && e.key !== 'Backspace') || !li || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  const ids = (picked.has(li.dataset.id) ? [...picked] : [li.dataset.id]).filter((id) => !store.getSheet(id).trashed);
  if (ids.length) changeSheets(ids, { trashed: true }, `Moved ${several(ids.length)} to trash`);
};
// Keys for the whole window. Browsers keep ⌘N and Ctrl+N to themselves unless this is installed as an app.
const mac = MOD === '⌘';
addEventListener('keydown', (e) => {
  const mod = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
  if (!mod || document.querySelector('dialog[open]')) return;
  const run = (k === 'enter' && e.shiftKey) || (k === 'n' && !e.shiftKey && !e.altKey) ? () => create()
    : k === 'f' && e.shiftKey ? searchSheets
    : e.altKey && (k === 'arrowup' || k === 'arrowdown') ? () => { const s = neighbours()[k === 'arrowup' ? 0 : 1]; if (s) open(s.id); }
    : k === 'backspace' && (mac ? e.ctrlKey : e.shiftKey) && current !== DEFINITIONS && !store.getSheet(current)?.trashed ? () => trash(current) : null;
  if (!run) return;
  e.preventDefault();
  e.stopPropagation();
  run();
}, true);
const expandText = (s) => s.text.replace(/⟦\d+⟧/g, '');
for (const [id, name] of [['toggle', 'menu'], ['new2', 'plus'], ['more', 'more']]) $(id).append(icon(name));

// On a computer the keypad is there when asked for, and the choice is remembered.
function showKeypad(on) {
  store.setSetting('keypad', on);
  if (on && !pad) { pad = createKeypad(view, { desk: true, onHide: () => showKeypad(false) }); $('pad').append(pad.root); }
  document.documentElement.classList.toggle('desk-pad', on);
  pad?.refresh();
  view.focus();
  view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head) });
}

// Swiping sideways below the last line changes between the letters and the number pad.
function swipeKeyboards() {
  let from = null;
  const area = view.scrollDOM, edge = 24;               // the screen's edges belong to the phone's own back gesture
  area.addEventListener('touchstart', (e) => {
    const t = e.touches[0], end = view.documentTop + view.lineBlockAt(view.state.doc.length).bottom;
    from = e.touches.length === 1 && view.hasFocus && t.clientY > end && t.clientX > edge && t.clientX < innerWidth - edge ? { clientX: t.clientX, clientY: t.clientY } : null;
  }, { passive: true });
  area.addEventListener('touchcancel', () => { from = null; });
  area.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0], dx = from && Math.abs(t.clientX - from.clientX), dy = from && Math.abs(t.clientY - from.clientY);
    if (from && dx > 50 && dx > 2 * dy) { e.preventDefault(); navigator.vibrate?.(20); pad.setNative(!pad.isNative()); }
    from = null;
  });
}

/* ---------- start ---------- */
apply();
const old = localStorage.getItem('calc.sheet');           // the single sheet from the first version
if (old) { const text = JSON.parse(old); if (text.trim()) store.newSheet({ text }); localStorage.removeItem('calc.sheet'); }
store.backupToday();
// A tab opened for one sheet, and any tab that is reloaded, stays on its own sheet.
const linkedTo = /^#sheet=(.+)$/.exec(location.hash)?.[1];
if (linkedTo) history.replaceState(null, '', location.pathname + location.search);
const last = [linkedTo, sessionStorage.getItem('calc.tab'), store.lastOpen()].find((id) => id && (id === DEFINITIONS || store.getSheet(id)));
if (last) open(last, !touch); else openFirst();
// After long enough away, a new sheet if that is wanted: an empty one that is there already will do.
function comeBack() {
  const away = Date.now() - store.leftAt();
  if (!settings.opening || away < settings.opening * 6e4 || document.querySelector('dialog[open]')) return;
  const blank = store.allSheets().find((s) => !s.trashed && !s.archived && !s.text.trim());
  if (blank) open(blank.id, !touch); else if (settings.heading) createWithHeading(); else open(store.newSheet().id, !touch);
}
if (touch) { pad = createKeypad(view); $('pad').append(pad.root); pad.refresh(); swipeKeyboards(); } else if (settings.keypad) showKeypad(true);
if (!linkedTo) comeBack();
view.scrollDOM.addEventListener('scroll', showTitle, { passive: true });

addEventListener('pagehide', () => { save(); leave(); if (!document.hidden) store.setLeft(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); leave(); store.setLeft(); } else { store.backupToday(); comeBack(); } });
addEventListener('storage', (e) => {
  if (!e.key?.startsWith('calc.')) return;
  if (e.key === `calc.sheet.${current}` && !dirty) { if (e.newValue) open(current, false); else { current = null; openFirst(); } } else if (e.key === `calc.sheet.${DEFINITIONS}`) { loadGlobals(); view.dispatch({ effects: recalc.of(null) }); }
  drawList();
});
setInterval(() => { if (!document.hidden) view.dispatch({ effects: recalc.of(null) }); }, 60000);

// Rates come out once a working day; asking every six hours keeps a page that stays open current.
let nextTry = 0;
async function refreshRates() {
  if (document.hidden || !navigator.onLine || Date.now() < nextTry || (context.rates?.AED && Date.now() - (store.getRates()?.at ?? 0) < 6 * 36e5)) return;
  nextTry = Date.now() + 10 * 6e4;              // after a failure, wait ten minutes
  try {
    const rates = await ratesFor();
    if (!rates) throw new Error('none');
    store.setRates({ at: Date.now(), rates });
    context.rates = rates;
    loadGlobals();
    view.dispatch({ effects: recalc.of(null) });
  } catch (e) { console.warn('Exchange rates unavailable', e); }
}
refreshRates();
setInterval(refreshRates, 60000);
addEventListener('online', refreshRates);
document.addEventListener('visibilitychange', refreshRates);

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
