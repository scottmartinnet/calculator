// Copying, sharing, exporting and printing.
import type { EditorState } from '@codemirror/state';
import { sheetState, answers, expandLinks, coloured, context, look } from '../editor.ts';
import { bare, rangeTotal, sheetTotal, lastTotal } from '../engine.ts';
import { richTable, FONTS, SIZES, paperRows, paperSection, webPage, paperCSS, type PaperLook, type Row, type Total } from '../export.ts';
import { toImage } from '../image.ts';
import { copy, el, toast, type MenuItems } from '../menu.ts';
import { dialog } from './dialogs.ts';
import { ui } from './sheets.ts';
import { app, KINDS, totalKind, $, touch } from './state.ts';
import * as store from '../store.ts';
import { settings, type Settings } from '../store.ts';

// A sheet's lines and answers, whether or not it is the one on screen.
export const stateOf = (id: string) => {
  if (id === app.current) return app.view.state;
  const s = store.getSheet(id)!;
  return sheetState({ text: s.text, meta: s.meta, locked: true, native: true, ui });
};
const rows = (state: EditorState): Row[] => {
  const { results } = state.field(answers);
  return state.doc
    .toString()
    .split('\n')
    .map((l, i) => ({ line: expandLinks(state, l), answer: results[i]?.text ?? '', kind: results[i]?.kind }));
};
export const asText = (state = app.view.state, only?: number[]) => {
  const rs = rows(state).filter((r, i) => !only || only.includes(i + 1)),
    w = Math.min(60, Math.max(0, ...rs.map((r) => r.line.length)));
  return rs.map((r) => (r.answer ? `${r.line.padEnd(w)}   ${r.answer}` : r.line)).join('\n');
};
// With answers the clipboard also gets them in colour, as two columns.
export const copyLines = (state = app.view.state, only?: number[]) => {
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
export const copyItems = (only: number[]): MenuItems => {
  const { results } = app.view.state.field(answers),
    have = only.map((n) => results[n - 1]).filter((r) => r.text !== undefined);
  return [
    { label: 'Lines and answers', run: () => copyLines(app.view.state, only) },
    have.length > 0 && { label: 'Answers only', run: () => copy(have.map((r) => r.text).join('\n')) },
    have.length > 0 && { label: 'Numbers only', run: () => copy(have.map((r) => bare(r, settings.region)).join('\n')) },
    { label: 'As an image…', run: () => paper('image', [app.view.state], only) },
  ];
};
const csv = (state: EditorState) =>
  rows(state)
    .map((r) =>
      [r.line, r.answer]
        .map((c) => `"${(/^[=+\-@\t]/.test(c) && !/^-?[$€£¥]?[\d.,]+%?$/.test(c) ? "'" : '') + c.replace(/"/g, '""')}"`)
        .join(','),
    )
    .join('\r\n');
const fileName = (state: EditorState) =>
  rows(state)
    .find((r) => r.line.trim())
    ?.line.replace(/[^\p{L}\p{N} -]/gu, '')
    .trim()
    .slice(0, 40) || 'Sheet';
export function download(name: string, type: string, body: BlobPart) {
  const a = el('a', { href: URL.createObjectURL(new Blob([body], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// Printing, a web page and an image ask what to include and how it looks, and remember it.
type Kind = 'print' | 'page' | 'image';
const PAPER: Record<Kind, [title: string, button: string]> = {
  print: ['Print or save as PDF', 'Print'],
  page: ['Save as a web page', 'Save'],
  image: ['Copy as an image', 'Copy'],
};
type Choice = 'printFont' | 'printSize';
type Check = 'printColours' | 'printNotes' | 'printNumbers' | 'printTotal';
function paper(kind: Kind, states: EditorState[], only?: number[]) {
  const save = <K extends Choice | Check>(k: K, v: Settings[K]) => {
    store.setSetting(k, v);
    preview();
  };
  const looks = kind !== 'print' && el('div', { class: 'preview' }); // printing has the browser's own preview
  let turn = 0,
    picture = '';
  const preview = async () => {
    if (!looks) return;
    if (kind === 'page') {
      const f = el('iframe', { title: 'Preview', sandbox: '' });
      f.srcdoc = asPage(states, only);
      return looks.replaceChildren(f);
    }
    const mine = ++turn,
      png = await asImage(states[0], only).catch(() => null);
    if (mine !== turn || !d.isConnected) return;
    URL.revokeObjectURL(picture);
    looks.replaceChildren(png ? el('img', { alt: 'Preview', src: (picture = URL.createObjectURL(png)) }) : 'Too long for an image');
  };
  const check = (label: string, k: Check) => {
    const box = el('input', { type: 'checkbox', checked: settings[k], onchange: () => save(k, box.checked) });
    return el('label', {}, label, box);
  };
  const choice = <K extends Choice>(label: string, k: K, from: Record<Settings[K], [name: string, ...unknown[]]>) => {
    const names = Object.entries(from) as [Settings[K], [name: string, ...unknown[]]][],
      list = el(
        'select',
        { onchange: () => save(k, list.value as Settings[K]) },
        ...names.map(([v, [t]]) => el('option', { value: v, selected: settings[k] === v }, t)),
      );
    return el('label', {}, label, list);
  };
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
const paperLook = (): PaperLook => ({
  font: settings.printFont,
  size: settings.printSize,
  align: settings.align,
  colours: settings.printColours,
  numbers: settings.printNumbers,
  notes: settings.printNotes,
});
const paperName = (states: EditorState[]) => (states.length > 1 ? `${states.length} sheets` : fileName(states[0]));
function totalOf(state: EditorState, only?: number[]): Total {
  const word = totalKind(),
    opts = { rates: context.rates, format: look() };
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
}
const linesOf = (state: EditorState, only?: number[]) => paperRows(state, rows(state), paperLook(), only);
const asImage = (state: EditorState, only?: number[]) => toImage(linesOf(state, only), { ...paperLook(), total: totalOf(state, only) });
const asSections = (states: EditorState[], only?: number[]) =>
  states.map((state) => paperSection(linesOf(state, only), { ...paperLook(), total: totalOf(state, only) }));
const asPage = (states: EditorState[], only?: number[]) => webPage(paperName(states), asSections(states, only), paperLook());
function toPaper(kind: Kind, states: EditorState[], only?: number[]) {
  if (kind === 'image') return copyImage(states[0], asImage(states[0], only));
  if (kind === 'page') return download(`${paperName(states)}.html`, 'text/html', asPage(states, only));
  const how = paperLook();
  $('print').className = `paper${how.colours ? ' colours' : ''}`;
  $('print').replaceChildren(el('style', {}, `@media print { ${paperCSS(how)} }`), ...asSections(states, only));
  window.print();
}
async function copyImage(state: EditorState, png: Promise<Blob>) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('Copied as an image');
  } catch {
    download(`${fileName(state)}.png`, 'image/png', await png);
    toast('Saved as an image');
  } // no picture clipboard here
}

// Sharing and exporting: get gives the sheets when they are needed. Several go into one file, one after another.
export const sendItems = (get: () => EditorState[], single = false): MenuItems => {
  const texts = () =>
      get()
        .map((s) => asText(s))
        .join('\n\n'),
    name = () => {
      const all = get();
      return all.length > 1 ? `${all.length} sheets` : fileName(all[0]);
    };
  return [
    'share' in navigator && touch && { label: 'Share', run: () => navigator.share({ text: texts() }).catch(() => {}) },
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
