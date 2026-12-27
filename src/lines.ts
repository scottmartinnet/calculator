// Per-line extras (link id, answer format, highlight) kept in step with the text, plus small text rules.
import { NAMED as NAMES, type Format } from './engine.ts';
import { separators, numberPattern, toUS, fromUS, type Region } from './numbers.ts';
import { StateField, StateEffect, Facet, type ChangeSet, type EditorState, type Text, type TransactionSpec } from '@codemirror/state';
import { invertedEffects } from '@codemirror/commands';

export type Highlight = 'yellow' | 'green' | 'blue' | 'pink';
export interface LineMeta extends Pick<Format, 'dp' | 'short' | 'commas' | 'symbol'> {
  id?: number; // for links to its answer
  hl?: Highlight;
}
export type Meta = (LineMeta | null)[]; // by row

export const setMeta = StateEffect.define<Meta>();
export const initialMeta = Facet.define<Meta, Meta>({ combine: (v) => v[0] || [] });
const fit = (m: Meta, n: number): Meta => Array.from({ length: n }, (_, i) => m[i] || null);

export function mapMeta(oldDoc: Text, changes: ChangeSet, newDoc: Text, meta: Meta) {
  const out: Meta = Array(newDoc.lines).fill(null);
  meta.forEach((m, i) => {
    if (!m || i >= oldDoc.lines) return;
    const line = oldDoc.line(i + 1);
    let gone = false;
    changes.iterChangedRanges((from, to) => {
      if (from <= line.from && to >= line.to && (from < line.from || to > line.to)) gone = true;
    });
    if (gone) return;
    const at = newDoc.lineAt(changes.mapPos(line.from, 1)).number - 1;
    out[at] ||= m;
  });
  return out;
}
export const metaField = StateField.define<Meta>({
  create: (state) => fit(state.facet(initialMeta), state.doc.lines),
  update(meta, tr) {
    const set = tr.effects.filter((e) => e.is(setMeta)).at(-1);
    if (set) return fit(set.value, tr.newDoc.lines);
    return tr.docChanged && (tr.startState.doc.lines !== tr.newDoc.lines || meta.some(Boolean))
      ? mapMeta(tr.startState.doc, tr.changes, tr.newDoc, meta)
      : meta;
  },
});
// Undo restores the extras too.
export const metaUndo = invertedEffects.of((tr) => {
  const before = tr.startState.field(metaField),
    after = tr.state.field(metaField);
  return before !== after && JSON.stringify(before) !== JSON.stringify(after) ? [setMeta.of(before)] : [];
});

export function moveLines(state: EditorState, dir: number): TransactionSpec | null {
  const a = state.doc.lineAt(state.selection.main.from).number,
    b = state.doc.lineAt(state.selection.main.to).number;
  const top = dir < 0 ? a - 1 : a,
    bottom = dir < 0 ? b : b + 1;
  if (top < 1 || bottom > state.doc.lines) return null;
  const pick = <T>(arr: T[]) => (dir < 0 ? [...arr.slice(1), arr[0]] : [...arr.slice(-1), ...arr.slice(0, -1)]);
  const lines: string[] = [];
  for (let n = top; n <= bottom; n++) lines.push(state.doc.line(n).text);
  const meta = [...state.field(metaField)];
  meta.splice(top - 1, lines.length, ...pick(meta.slice(top - 1, bottom)));
  const shift = dir < 0 ? -(lines[0].length + 1) : lines[lines.length - 1].length + 1;
  const { anchor, head } = state.selection.main;
  return {
    changes: { from: state.doc.line(top).from, to: state.doc.line(bottom).to, insert: pick(lines).join('\n') },
    selection: { anchor: anchor + shift, head: head + shift },
    effects: setMeta.of(meta),
    scrollIntoView: true,
    userEvent: 'move.line',
  };
}

// Copies the lines from a to b under themselves. The copies keep their format and highlight, but links stay with the originals.
export function duplicateLines(state: EditorState, a: number, b: number): TransactionSpec {
  const text = state.sliceDoc(state.doc.line(a).from, state.doc.line(b).to),
    end = state.doc.line(b).to,
    meta = [...state.field(metaField)];
  meta.splice(
    b,
    0,
    ...meta.slice(a - 1, b).map((m) => {
      const { id, ...rest } = m || {};
      return Object.keys(rest).length ? rest : null;
    }),
  );
  return {
    changes: { from: end, insert: `\n${text}` },
    selection: { anchor: end + 1 + text.length },
    effects: setMeta.of(meta),
    scrollIntoView: true,
    userEvent: 'input.copyline',
  };
}

const TAG = /(?<![\p{L}\p{N}_#])#(\p{L}[\p{L}\p{N}_-]*)/gu,
  note = (l: string) => /(^|\s)\/\/.*$/.exec(l)?.index ?? l.length;
export const tagsIn = (line: string) => [...new Set([...line.slice(0, note(line)).matchAll(TAG)].map((m) => m[1]))];
// What a typed tag name becomes: no #, and dashes for spaces. Empty if it can't be one.
export const tagName = (s: string) =>
  /^\p{L}[\p{L}\p{N}_-]*$/u.exec(
    s
      .trim()
      .replace(/^#+\s*/, '')
      .replace(/\s+/g, '-'),
  )?.[0] || '';
export function renameTag(doc: Text, old: string, now: string) {
  const out: { from: number; to: number; insert: string }[] = [];
  for (let n = 1; n <= doc.lines; n++) {
    const l = doc.line(n);
    for (const m of l.text.slice(0, note(l.text)).matchAll(TAG))
      if (m[1].toLowerCase() === old.toLowerCase())
        out.push({ from: l.from + m.index + 1, to: l.from + m.index + 1 + m[1].length, insert: now });
  }
  return out;
}

const group = (s: string, g = ',') => s.replace(/\B(?=(\d{3})+$)/g, g);
// Thousands separators while typing. Returns the replacement for the number at the caret, or null.
export function regroup(text: string, caret: number, before: string, region?: Region) {
  const { group: g, point } = separators(region),
    esc = g === '.' ? '\\.' : g,
    part = new RegExp(`[\\d${esc}]`),
    all = new RegExp(esc, 'g');
  let from = caret,
    to = caret;
  while (from && part.test(text[from - 1])) from--;
  while (to < text.length && part.test(text[to])) to++;
  const tok = text.slice(from, to),
    digits = tok.replace(all, '');
  if (!digits || digits[0] === '0' || text[from - 1] === point || /[\p{L}_.:#⟦]/u.test(text[from - 1] || '')) return null;
  if (g === ',' && /\b(max|min|sum|average|avg|median|mean)\s*\([^)]*$/i.test(text.slice(0, from))) return null;
  if (tok.includes(g)) {
    const old = new RegExp(`^[\\d${esc}]+`).exec(before.slice(from))?.[0] || '';
    if (!new RegExp(`^\\d{1,3}(${esc}\\d{3})+$`).test(old)) return null;
  } else if (digits.length < 5) return null;
  const insert = group(digits, g);
  if (insert === tok) return null;
  let left = text.slice(caret, to).replace(all, '').length,
    at = insert.length;
  while (left) if (insert[--at] !== g) left--;
  if (insert[at - 1] === g) at--;
  return { from, to, insert, caret: from + at };
}

export function numberAt(text: string, pos: number, region?: Region) {
  for (const m of text.matchAll(numberPattern(region)))
    if (pos >= m.index && pos <= m.index + m[0].length && !/⟦$/.test(text.slice(0, m.index)))
      return { from: m.index, to: m.index + m[0].length, text: m[0] };
  return null;
}
// The number after dragging by k steps; a step suits the number's size and keeps its decimals.
export function scrubbed(text: string, k: number, region?: Region) {
  text = toUS(text, region);
  const plain = text.replace(/,/g, ''),
    n = Number(plain),
    dp = (plain.split('.')[1] || '').length;
  const step = dp ? 10 ** -dp : 10 ** Math.max(0, Math.floor(Math.log10(n || 1)) - 1);
  const [i, f] = Math.max(0, n + k * step)
    .toFixed(dp)
    .split('.');
  return fromUS((text.includes(',') || i.length > 4 ? group(i) : i) + (f ? '.' + f : ''), region);
}

/* ---------- tidying as you type ---------- */
const PLAIN_TEXT = /(^|\s)\/\/|^\s*#{1,6}\s|https?:/,
  quoted = (s: string) => (s.match(/"/g) || []).length % 2 > 0;
// What typing ch between before and after should do instead: { back, insert }, or null to type it as it is.
export function tidyTyped(before: string, after: string, ch: string, { spaces = true, times = true } = {}) {
  if (PLAIN_TEXT.test(before) || quoted(before)) return null;
  const end = /^\s/.test(after) ? '' : ' ',
    ready = /[\d)%\p{L}⟧²³]$/u.test(before);
  if (ch === '*') {
    const again = /\s?[×*]\s?$/.exec(before),
      sign = times ? '×' : '*';
    if (again) return times ? { back: again[0].length, insert: '^' } : null;
    return { back: 0, insert: !spaces ? sign : ready ? ` ${sign}${end}` : /\S\s$/.test(before) ? `${sign}${end}` : sign };
  }
  if (!spaces) return null;
  if (ch === '+') return ready && !/\de$/i.test(before) ? { back: 0, insert: ` +${end}` } : null;
  // A dash also joins dates, times and words, so here only after something that is none of those.
  if (ch === '-') return /[)%⟧]$|[$€£¥₹]\s?[\d.,]*\d$|\d,\d{3}(\.\d+)?$/.test(before) ? { back: 0, insert: ` -${end}` } : null;
  if (ch === '=') return /\p{L}[\p{L}\p{N}_]* [+-] $/u.test(before) ? { back: 2, insert: before.at(-2) + '= ' } : null;
  if (ch === ' ') return /\S [+×*-] $/.test(before) || /[+-]= $/.test(before) ? { back: 0, insert: '' } : null;
  return null;
}
// Once the line is finished it is clear which dashes are minus signs: 5-3 becomes 5 - 3; 12-25-2026 and 9-5pm stay.
export function tidyDashes(text: string, names: string[] = []) {
  if (PLAIN_TEXT.test(text) || /"/.test(text)) return text;
  const lab = /^[^:]*\p{L}[^:]*:\s/u.exec(text)?.[0] || '',
    word = [...names].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const term = `[$€£¥₹]?\\d[\\d,]*(?:\\.\\d+)?%?${word && `|${word}`}`;
  return (
    lab +
    text
      .slice(lab.length)
      .replace(new RegExp(`(?<![\\p{L}\\d/:.,-])(${term})-(?=(?:${term})(?![\\d/:.,\\p{L}-]|\\s*(?:am|pm)\\b))`, 'giu'), '$1 - ')
  );
}

// "* Milk $3" typed as a list: the star became a × after the answer above. Null when the line isn't one.
export function asBullet(text: string, names: string[] = []) {
  const m = /^\s*(?:⟦\d+⟧\s*)?[×*]\s+(\p{L}[^×*/+=⟦]*[$€£¥₹]\s?\d[\d,.]*)\s*$/u.exec(text);
  return m && !names.some((n) => m[1].toLowerCase().startsWith(n)) ? `* ${m[1]}` : null;
}

/* ---------- renaming in other sheets ---------- */
// Renames a shared value in a sheet that uses it. A sheet with its own value by either name keeps its own.
export function renameIn(text: string, pairs: [old: string, now: string][], dividers?: boolean) {
  const now = new Map(pairs.map(([a, b]) => [a.toLowerCase(), b])),
    taken = new Set(pairs.map(([, b]) => b.toLowerCase()));
  const lines = text.split('\n'),
    own = (l: string) => (/^\s*if\s/i.test(l) ? null : NAMES.exec(l));
  if (
    lines.some((l) => {
      const n = own(l)?.[1].toLowerCase();
      return n && taken.has(n) && !now.has(n);
    })
  )
    return text;
  const re = new RegExp(
    `(?<![\\p{L}_])(?:${[...now.keys()]
      .sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|')})(?![\\p{L}\\p{N}_])`,
    'giu',
  );
  const put = (s: string) => s.replace(re, (r) => now.get(r.toLowerCase()) ?? r);
  let local = false;
  return lines
    .map((l) => {
      if (dividers && /^\s*-{3,}\s*$/.test(l)) local = false;
      if (local || /^\s*#{1,6}\s/.test(l)) return l;
      const note = /(^|\s)\/\/.*$/.exec(l)?.[0] || '',
        body = l.slice(0, l.length - note.length),
        m = own(body);
      if (!m || m[2] || !now.has(m[1].toLowerCase())) return put(body) + note;
      local = true;
      return m[0] + put(body.slice(m[0].length)) + note;
    })
    .join('\n');
}
