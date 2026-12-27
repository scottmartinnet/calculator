// Copying, sharing, exporting and printing.
import { sheetState, answers, expandLinks, coloured, context, look } from '../editor.js';
import { bare, rangeTotal, sheetTotal, lastTotal } from '../engine.js';
import { richTable, FONTS, SIZES, paperRows, paperSection, webPage, paperCSS } from '../export.js';
import { toImage } from '../image.js';
import { copy, el, toast } from '../menu.js';
import { dialog } from './dialogs.js';
import { ui } from './sheets.js';
import { app, KINDS, $, touch } from './state.js';
import * as store from '../store.js';
import { settings } from '../store.js';

// A sheet's lines and answers, whether or not it is the one on screen.
export const stateOf = (id) => {
  if (id === app.current) return app.view.state;
  const s = store.getSheet(id);
  return sheetState({ text: s.text, meta: s.meta, locked: true, native: true, ui });
};
const rows = (state) => {
  const { results } = state.field(answers);
  return state.doc
    .toString()
    .split('\n')
    .map((l, i) => ({ line: expandLinks(state, l), answer: results[i]?.text ?? '', kind: results[i]?.kind }));
};
export const asText = (state = app.view.state, only) => {
  const rs = rows(state).filter((r, i) => !only || only.includes(i + 1)),
    w = Math.min(60, Math.max(0, ...rs.map((r) => r.line.length)));
  return rs.map((r) => (r.answer ? `${r.line.padEnd(w)}   ${r.answer}` : r.line)).join('\n');
};
// With answers the clipboard also gets them in colour, as two columns.
export const copyLines = (state = app.view.state, only) => {
  const all = rows(state);
  copy(
    asText(state, only),
    richTable(
      coloured(state)
        .map((l, i) => ({ ...l, ...all[i], no: i + 1 }))
        .filter((l) => !only || only.includes(l.no)),
    ),
  );
};
export const copyItems = (only) => {
  const { results } = app.view.state.field(answers),
    have = only.map((n) => results[n - 1]).filter((r) => r.text !== undefined);
  return [
    { label: 'Lines and answers', run: () => copyLines(app.view.state, only) },
    have.length > 0 && { label: 'Answers only', run: () => copy(have.map((r) => r.text).join('\n')) },
    have.length > 0 && { label: 'Numbers only', run: () => copy(have.map((r) => bare(r, settings.region)).join('\n')) },
    { label: 'As an image…', run: () => paper('image', [app.view.state], only) },
  ];
};
const csv = (state) =>
  rows(state)
    .map((r) =>
      [r.line, r.answer]
        .map((c) => `"${(/^[=+\-@\t]/.test(c) && !/^-?[$€£¥]?[\d.,]+%?$/.test(c) ? "'" : '') + c.replace(/"/g, '""')}"`)
        .join(','),
    )
    .join('\r\n');
const fileName = (state) =>
  rows(state)
    .find((r) => r.line.trim())
    ?.line.replace(/[^\p{L}\p{N} -]/gu, '')
    .trim()
    .slice(0, 40) || 'Sheet';
export function download(name, type, body) {
  const a = el('a', { href: URL.createObjectURL(new Blob([body], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// Printing, a web page and an image ask what to include and how it looks, and remember it.
const PAPER = { print: ['Print or save as PDF', 'Print'], page: ['Save as a web page', 'Save'], image: ['Copy as an image', 'Copy'] };
function paper(kind, states, only) {
  const save = (k) => (e) => {
    store.setSetting(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value);
    preview();
  };
  const looks = kind !== 'print' && el('div', { class: 'preview' }); // printing has the browser's own preview
  let turn = 0,
    picture;
  const preview = async () => {
    if (!looks) return;
    if (kind === 'page') {
      const f = el('iframe', { title: 'Preview', sandbox: '' });
      f.srcdoc = asPaper(kind, states, only);
      return looks.replaceChildren(f);
    }
    const mine = ++turn,
      png = await asPaper(kind, states, only).catch(() => null);
    if (mine !== turn || !d.isConnected) return;
    URL.revokeObjectURL(picture);
    looks.replaceChildren(png ? el('img', { alt: 'Preview', src: (picture = URL.createObjectURL(png)) }) : 'Too long for an image');
  };
  const check = (label, k) => el('label', {}, label, el('input', { type: 'checkbox', checked: settings[k], onchange: save(k) }));
  const choice = (label, k, from) =>
    el(
      'label',
      {},
      label,
      el(
        'select',
        { onchange: save(k) },
        ...Object.entries(from).map(([v, [t]]) => el('option', { value: v, selected: settings[k] === v }, t)),
      ),
    );
  const [title, verb] = PAPER[kind];
  const d = dialog(
    el('h2', {}, title),
    el(
      'div',
      { class: 'form' },
      choice('Font', 'printFont', FONTS),
      choice('Size', 'printSize', SIZES),
      check('Colors', 'printColours'),
      check('Notes and # marks', 'printNotes'),
      check('Line numbers', 'printNumbers'),
      check('Total', 'printTotal'),
    ),
    looks,
    el(
      'div',
      { class: 'buttons' },
      el('button', { type: 'button', onclick: () => d.close() }, 'Cancel'),
      el(
        'button',
        {
          type: 'button',
          class: 'primary',
          autofocus: true,
          onclick: () => {
            d.close();
            toPaper(kind, states, only);
          },
        },
        verb,
      ),
    ),
  );
  d.addEventListener('close', () => URL.revokeObjectURL(picture));
  preview();
}
// What goes out: an image, a web page's text, or sections for the printer.
const paperLook = () => ({
  font: settings.printFont,
  size: settings.printSize,
  align: settings.align,
  colours: settings.printColours,
  numbers: settings.printNumbers,
  notes: settings.printNotes,
});
const paperName = (states) => (states.length > 1 ? `${states.length} sheets` : fileName(states[0]));
function asPaper(kind, states, only) {
  const how = paperLook();
  const word = settings.total in KINDS ? settings.total : 'total',
    opts = { rates: context.rates, format: look() };
  const totalOf = (state) => {
    const { results } = state.field(answers),
      sum =
        settings.printTotal &&
        (only
          ? rangeTotal(
              results,
              only.map((n) => n - 1),
              word,
              opts,
            )
          : sheetTotal(results, word, opts)),
      last = settings.printTotal && !only && !sum && lastTotal(results, word, opts);
    return sum ? [KINDS[word], sum] : last ? [`${KINDS[word]} of last ${last.lines} lines`, last.text] : null;
  };
  const lines = (state) => paperRows(state, rows(state), how, only);
  if (kind === 'image') return toImage(lines(states[0]), { ...how, total: totalOf(states[0]) });
  const sections = states.map((state) => paperSection(lines(state), { ...how, total: totalOf(state) }));
  return kind === 'page' ? webPage(paperName(states), sections, how) : sections;
}
function toPaper(kind, states, only) {
  const how = paperLook(),
    made = asPaper(kind, states, only);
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
  } catch {
    download(`${fileName(state)}.png`, 'image/png', await png);
    toast('Saved as an image');
  } // no picture clipboard here
}

// Sharing and exporting: get gives the sheets when they are needed. Several go into one file, one after another.
export const sendItems = (get, single) => {
  const texts = () =>
      get()
        .map((s) => asText(s))
        .join('\n\n'),
    name = () => {
      const all = get();
      return all.length > 1 ? `${all.length} sheets` : fileName(all[0]);
    };
  return [
    navigator.share && touch && { label: 'Share', run: () => navigator.share({ text: texts() }).catch(() => {}) },
    {
      label: 'Export',
      items: [
        { label: 'Text file', run: () => download(`${name()}.txt`, 'text/plain', texts()) },
        { label: 'Spreadsheet (CSV)', run: () => download(`${name()}.csv`, 'text/csv', '\ufeff' + get().map(csv).join('\r\n\r\n')) },
        { label: 'Web page (HTML)…', run: () => paper('page', get()) },
        single && { label: 'Copy as an image…', run: () => paper('image', get()) },
        { label: 'Print or save as PDF…', run: () => paper('print', get()) },
      ],
    },
  ];
};
