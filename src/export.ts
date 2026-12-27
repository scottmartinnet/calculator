import type { EditorState } from '@codemirror/state';
import { coloured, type Coloured, type Piece } from './editor.ts';
import type { Result } from './engine.ts';
import { el } from './menu.ts';
import type { Settings } from './store.ts';

// A sheet on paper: the same lines and answers for printing, a web page and an image.
export const FONTS: Record<Settings['printFont'], [name: string, family: string]> = {
  sans: ['Sans', 'ui-sans-serif, system-ui, sans-serif'],
  serif: ['Serif', 'ui-serif, Georgia, serif'],
  mono: ['Monospace', 'ui-monospace, Menlo, Consolas, monospace'],
};
export const SIZES: Record<Settings['printSize'], [name: string, points: number]> = {
  small: ['Small', 10],
  medium: ['Medium', 12],
  large: ['Large', 15],
};
export const INK: Record<string, string | undefined> = {
  name: '#1f5fa8',
  unit: '#8a5a12',
  op: '#9a4a3c',
  tag: '#1f6f52',
  comment: '#6d7571',
  label: '#6d7571',
  hash: '#6d7571',
};
export const SHADE = { yellow: '#fff1b8', green: '#d6f0d9', blue: '#d9e8fb', pink: '#fadce4' };

// How it is to look.
export interface PaperLook {
  font: Settings['printFont'];
  size: Settings['printSize'];
  align: Settings['align'];
  colours: boolean;
  numbers: boolean;
  notes: boolean;
}
export type Total = [label: string, sum: string] | null;
// A line and its answer, as text.
export interface Row {
  line: string;
  answer: string;
  kind?: Result['kind'];
}
export interface PaperRow extends Coloured {
  no?: number;
  kind?: Result['kind'] | 'sum';
  answer: string;
}
// only: the numbers of the lines to include, or every line.
export function paperRows(state: EditorState, rows: Row[], want: PaperLook, only?: number[]) {
  const lines = coloured(state),
    out: PaperRow[] = [];
  rows.forEach((r, i) => {
    if (only && !only.includes(i + 1)) return;
    let parts = lines[i].parts;
    if (!want.notes && r.line.trim()) {
      parts = parts.filter(([, c]) => c !== 'comment' && c !== 'hash');
      if (r.kind === 'heading' && parts.length) parts[0] = [parts[0][0].trimStart(), parts[0][1]];
      if (!parts.some(([t]) => t.trim())) return;
    }
    out.push({
      no: i + 1,
      kind: r.kind,
      hl: lines[i].hl,
      answer: r.answer,
      parts: want.colours ? parts : [[parts.map(([t]) => t).join('')]],
    });
  });
  return out;
}
export const paperCSS = ({
  font,
  size,
  align,
}: PaperLook) => `.paper { margin: 0; font: ${SIZES[size][1]}pt/1.7 ${FONTS[font][1]}; font-variant-numeric: tabular-nums; color: #1f2422; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.paper div { display: flex; justify-content: space-between; gap: 2em; break-inside: avoid; } .paper span span { display: inline; } .paper div > span { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; text-align: ${align}; }
.paper i { min-width: 1.6em; font-size: ${SIZES[size][1] * 0.8}pt; line-height: 2.1; font-weight: 400; font-style: normal; color: #777; text-align: right; } .paper b { font-weight: 500; white-space: nowrap; }
.paper .p-heading { margin-top: .6em; align-items: baseline; } .paper .p-heading > span { font-size: 1.2em; font-weight: 700; } .paper .p-total b { font-weight: 700; border-top: 1px solid #999; } .paper .p-divider > span { height: 0; margin: .85em 0; border-top: 1px solid #ccc; overflow: hidden; } .paper .p-sum { margin-top: .6em; border-top: 1px solid #999; font-weight: 700; } .paper .p-sum b { font-weight: 700; }
${Object.entries(INK)
  .map(([k, c]) => `.paper .t-${k} { color: ${c}; }`)
  .join(' ')} ${Object.entries(SHADE)
  .map(([k, c]) => `.paper .hl-${k} { background: ${c}; }`)
  .join(' ')} .paper.colours b { color: #1f6f52; }
`;
export const paperSection = (rows: PaperRow[], { numbers, total }: PaperLook & { total: Total }) =>
  el(
    'section',
    {},
    ...rows.map((r) =>
      el(
        'div',
        { class: `p-${r.kind}${r.hl ? ` hl-${r.hl}` : ''}` },
        numbers && el('i', {}, String(r.no)),
        el('span', {}, ...(r.parts.some(([t]) => t) ? r.parts.map(([t, c]) => (c ? el('span', { class: `t-${c}` }, t) : t)) : ['\u00a0'])),
        el('b', {}, r.answer),
      ),
    ),
    total ? el('div', { class: 'p-sum' }, el('span', {}, total[0]), el('b', {}, total[1])) : null,
  );

// For the clipboard, where only styles written on each piece survive. With answers, lines and answers are two columns.
const ink = ({ hl, kind, parts }: Coloured & Pick<PaperRow, 'kind'>) => {
  const s = el(
    'span',
    {},
    ...(parts.some(([t]) => t) ? parts.map(([t, c]) => (c && INK[c] ? el('span', { style: `color:${INK[c]}` }, t) : t)) : ['\u00a0']),
  );
  s.setAttribute('style', `white-space:pre-wrap${hl ? `;background:${SHADE[hl]}` : ''}${kind === 'heading' ? ';font-weight:bold' : ''}`);
  return s;
};
export const richLines = (lines: Coloured[]) =>
  lines.length === 1 ? ink(lines[0]).outerHTML : lines.map((l) => el('div', {}, ink(l)).outerHTML).join('');
export const richTable = (lines: PaperRow[]) =>
  el(
    'table',
    { style: 'border-collapse:collapse' },
    el(
      'tbody',
      {},
      ...lines.map((l) =>
        el(
          'tr',
          {},
          el('td', { style: 'padding:2px 24px 2px 0' }, ink(l)),
          el('td', { style: `padding:2px 0;text-align:right;color:#1f6f52${l.kind === 'total' ? ';font-weight:bold' : ''}` }, l.answer),
        ),
      ),
    ),
  ).outerHTML;

export function webPage(title: string, sections: HTMLElement[], look: PaperLook) {
  const head = el('head', {}, el('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }), el('title', {}, title));
  const css = `${paperCSS(look)}body.paper { max-width: 46em; margin: 0 auto; padding: 2em 1.2em; } section + section { margin-top: 3em; }`;
  const body = el('body', { class: `paper${look.colours ? ' colours' : ''}` }, ...sections);
  return `<!doctype html>\n<html lang="en">\n${head.outerHTML.replace('<head>', '<head><meta charset="utf-8">').replace('</head>', () => `<style>\n${css}\n</style></head>`)}\n${body.outerHTML}\n</html>\n`;
}
