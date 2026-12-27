import {
  EditorState,
  StateField,
  StateEffect,
  Compartment,
  Prec,
  RangeSetBuilder,
  Transaction,
  type ChangeSpec,
  type Range,
  type RangeSet,
  type RangeValue,
  type TransactionSpec,
} from '@codemirror/state';
import {
  EditorView,
  Decoration,
  ViewPlugin,
  WidgetType,
  GutterMarker,
  gutter,
  keymap,
  placeholder,
  hoverTooltip,
  showTooltip,
  lineNumbers,
  scrollPastEnd,
  type BlockInfo,
  type DecorationSet,
  type Rect,
  type Tooltip,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, insertNewline, undo } from '@codemirror/commands';
import {
  autocompletion,
  acceptCompletion,
  moveCompletionSelection,
  closeCompletion,
  completionStatus,
  startCompletion,
  closeBrackets,
  insertBracket,
  deleteBracketPair,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { search, searchKeymap } from '@codemirror/search';
import { calculate, plural, lineRefs, NAMED as DEFINES, type Format, type Names, type Options, type Result } from './engine.ts';
import { findUnit, type Term } from './units.ts';
import {
  metaField,
  metaUndo,
  initialMeta,
  setMeta,
  moveLines,
  duplicateLines,
  regroup,
  numberAt,
  scrubbed,
  tidyTyped,
  tidyDashes,
  asBullet,
  type Highlight,
  type LineMeta,
  type Meta,
} from './lines.ts';
import type { At, MenuOptions } from './menu.ts';
import { numberPattern } from './numbers.ts';
import type { Settings } from './store.ts';

// Set by main.ts: exchange rates, names from the definitions sheet, settings.
interface Context {
  rates: Options['rates'];
  past: Options['past'];
  globals: Names;
  units: Map<string, Term[]> | null;
  settings: Settings;
  linkMenu: ((view: EditorView, pos: number, id: number, at: At, held?: boolean) => void) | null;
}
export const context: Context = { rates: null, past: null, globals: {}, units: null, settings: {} as Settings, linkMenu: null };
// What the editor asks of the page around it.
export interface Ui {
  touch: boolean;
  copy(r: Result, line: string): unknown;
  menu(view: EditorView, n: number, at: At, how?: MenuOptions): unknown;
  slider(at: At, bar: HTMLInputElement): void;
  inColour(lines: Coloured[]): string;
  update(u: ViewUpdate): void;
  shared(): boolean; // this is the Definitions sheet, whose names others use
  elsewhere(pairs: Pair[]): { count: number; sheets: number; run(): void; undo(): void };
  askRename(old: string, now: string, count: number, run: () => unknown, sheets?: number): void;
  renamed(old: string, now: string, count: number, sheets: number | undefined, back: () => void): void;
}
type Pair = [old: string, now: string];
interface Spot {
  from: number;
  to: number;
  newLine?: boolean;
  plain?: boolean; // as text and not a link
}
export type Piece = [text: string, colour?: string];
export interface Coloured {
  hl?: Highlight;
  parts: Piece[];
}
export const recalc = StateEffect.define<null>();
const pointAt = StateEffect.define<number>();
// Lines picked one by one with ⌘-click (Ctrl-click). Typing or moving the cursor lets go of them.
const pick = StateEffect.define<Set<number>>();
export const picks = StateField.define<Set<number>>({
  create: () => new Set(),
  update: (v, tr) => {
    for (const e of tr.effects) if (e.is(pick)) return e.value;
    return v.size && (tr.docChanged || tr.selection) ? new Set() : v;
  },
});
// Whether the cursor was put where it is on purpose, by a click or the arrow keys, and not left there by typing.
const placed = StateField.define<boolean>({
  create: () => false,
  update: (v, tr) => (tr.docChanged ? false : tr.selection && !tr.effects.some((e) => e.is(pick)) ? tr.isUserEvent('select') : v),
});
const unpick = (view: EditorView) => view.state.field(picks).size > 0 && (view.dispatch({ effects: pick.of(new Set()) }), true);
// The lines being worked on together, in order: those picked, or the ones a selection runs over. One line is not a choice.
export function chosen(state: EditorState) {
  const {
      doc,
      selection: { main },
    } = state,
    one = state.field(picks);
  if (one.size) return [...one].sort((a, b) => a - b);
  const a = doc.lineAt(main.from).number,
    b = doc.lineAt(main.to).number;
  return b > a ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [];
}
// ⌘-click (Ctrl-click) picks a line or lets go of it. With Shift, or Shift alone once some are picked, it picks all the lines up to there.
const isPick = (view: EditorView, e: MouseEvent) => {
  const mod = /Mac|iP/.test(navigator.platform) ? e.metaKey && !e.ctrlKey : e.ctrlKey;
  return !e.altKey && !e.button && (mod || (e.shiftKey && !e.metaKey && !e.ctrlKey && view.state.field(picks).size > 0));
};
function pickLine(view: EditorView, n: number, run: boolean) {
  const { state } = view;
  view.dispatch(pickSpec(state, n, run));
  view.focus();
}
function pickSpec(state: EditorState, n: number, run: boolean): TransactionSpec {
  const set = new Set(chosen(state)),
    start = state.doc.lineAt(state.selection.main.head);
  if (run) for (let k = Math.min(start.number, n); k <= Math.max(start.number, n); k++) set.add(k);
  else {
    // The line that was clicked first is one of them.
    if (!set.size && start.number !== n && start.text.trim() && state.field(placed)) set.add(start.number);
    if (!set.delete(n)) set.add(n);
  }
  return { effects: pick.of(set), selection: { anchor: state.doc.line(n).to } };
}
// Capitals for the selected words, leaving linked answers as they are.
const CASES = {
  upper: (s: string) => s.toUpperCase(),
  lower: (s: string) => s.toLowerCase(),
  title: (s: string) => s.replace(/\p{L}[\p{L}\p{M}'’]*/gu, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()),
};
export function recase(view: EditorView, how: keyof typeof CASES) {
  const { from, to } = view.state.selection.main,
    was = view.state.sliceDoc(from, to),
    insert = CASES[how](was);
  if (insert !== was)
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from, head: from + insert.length }, userEvent: 'input.case' });
  view.focus();
}
function deletePicked(view: EditorView) {
  const { state } = view,
    rows = state.field(picks),
    { doc } = state;
  if (!rows.size || state.readOnly) return false;
  const changes = [...rows]
    .sort((a, b) => a - b)
    .map((n) => {
      const l = doc.line(n);
      return { from: l.from, to: Math.min(doc.length, l.to + 1) };
    });
  // The last line has no line break after it, so the one before the lines being removed goes instead.
  if (rows.has(doc.lines)) {
    let k = doc.lines;
    while (rows.has(k - 1)) k--;
    if (k > 1) {
      const at = changes.findIndex((c) => c.from === doc.line(k).from);
      changes.splice(at, Infinity, { from: doc.line(k).from - 1, to: doc.length });
    }
  }
  view.dispatch({ changes, userEvent: 'delete' });
  return true;
}

// How every answer is worked out and written, from the settings.
export const look = (): Format => {
  const { settings: s } = context;
  return {
    region: s.region,
    short: s.shorten === 'always' ? true : s.shorten === 'exact' ? 'exact' : false,
    commas: s.grouping,
    cents: s.cents,
    zeros: s.zeros,
    codes: s.codes,
    compound: s.compound,
  };
};
export const rules = (): Options => {
  const { settings: s } = context;
  return {
    rates: context.rates,
    past: context.past,
    dayFirst: s.dayFirst,
    system: s.system,
    holidaysOff: s.holidaysOff,
    dayHours: s.dayHours,
    dollar: s.dollar,
    yen: s.yen,
    carry: s.carry,
    spans: s.spans,
    localUnits: s.localUnits,
    format: look(),
  };
};
const engineOptions = (meta: Meta): Options => ({
  ...rules(),
  globals: context.globals,
  units: context.units,
  keepNames: !context.settings.dividers,
  ids: meta.map((m) => m?.id),
  formats: meta.map(
    (m) =>
      m &&
      (Object.fromEntries(
        (['dp', 'short', 'commas', 'symbol'] as const).filter((k) => m[k] !== undefined).map((k) => [k, m[k]]),
      ) as Format),
  ),
  format: { ...look(), ...(context.settings.dp !== 'auto' && { dp: +context.settings.dp }) },
});
const compute = (state: EditorState) => calculate(state.doc.toString(), engineOptions(state.field(metaField)));
export const answers = StateField.define({
  create: compute,
  update: (v, tr) => (tr.docChanged || tr.effects.some((e) => e.is(recalc) || e.is(setMeta)) ? compute(tr.state) : v),
});
const pointed = StateField.define({
  create: () => 0,
  update: (v, tr) => {
    for (const e of tr.effects) if (e.is(pointAt)) v = e.value;
    return v;
  },
});

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const nameRegex = (names: string[], flags = 'giu') =>
  names.length
    ? new RegExp(
        `(?<![\\p{L}_])(?:${[...names]
          .sort((a, b) => b.length - a.length)
          .map(escape)
          .join('|')})(?![\\p{L}\\p{N}_])`,
        flags,
      )
    : null;
const definedName = (text: string) => (/^\s*if\s/i.test(text) ? null : DEFINES.exec(text)?.[1].trim());
const LINK = /⟦(\d+)⟧/g;
const rowOf = (state: EditorState, id: string | number) => state.field(metaField).findIndex((m) => m?.id === +id);

export const linkedRow = (state: EditorState, id: string | number) => rowOf(state, id) + 1;
export const expandLinks = (state: EditorState, text: string) =>
  text.replace(LINK, (_, id) => state.field(answers).results[rowOf(state, id)]?.text ?? '?');

/* ---------- links to other answers ---------- */
class Link extends WidgetType {
  id: number;
  text?: string; // none: the line it points to is gone
  constructor(id: number, text?: string) {
    super();
    this.id = id;
    this.text = text;
  }
  eq(o: Link) {
    return o.id === this.id && o.text === this.text;
  }
  toDOM(view: EditorView) {
    const s = document.createElement('span');
    s.className = this.text === undefined ? 'link broken' : 'link';
    s.textContent = this.text ?? '?';
    s.title = this.text === undefined ? 'The line this pointed to is gone' : '';
    s.onmouseenter = () => view.dispatch({ effects: pointAt.of(rowOf(view.state, this.id) + 1) });
    s.onmouseleave = () => view.dispatch({ effects: pointAt.of(0) });
    const open = (e: MouseEvent, held?: boolean) => {
      e.preventDefault();
      e.stopPropagation();
      context.linkMenu?.(view, view.posAtDOM(s), this.id, held ? { x: e.clientX, y: e.clientY } : s, held);
    };
    if (matchMedia('(pointer: coarse)').matches || document.documentElement.classList.contains('touch')) s.onclick = (e) => open(e);
    s.oncontextmenu = (e) => open(e, true);
    return s;
  }
  ignoreEvent() {
    return false;
  }
}

/* ---------- colours, links and line styles ---------- */
const mark: Record<string, Decoration> = Object.fromEntries(
  ['name', 'comment', 'label', 'num', 'unit', 'op', 'tag', 'hash', 'phrase'].map((c) => [c, Decoration.mark({ class: `t-${c}` })]),
);
function decorate(view: Pick<EditorView, 'state' | 'visibleRanges'>) {
  const { state } = view,
    { results, names, units } = state.field(answers),
    meta = state.field(metaField),
    here = state.field(pointed);
  const known = nameRegex(names),
    picked = state.field(picks),
    deco: Range<Decoration>[] = [],
    links = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges)
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos),
        i = line.number - 1,
        text = line.text,
        r: Partial<Result> = results[i] || {};
      pos = line.to + 1;
      const cls = [
        r.kind === 'heading' && 'l-heading',
        r.kind === 'divider' && 'l-divider',
        r.kind === 'total' && 'l-total',
        meta[i]?.hl && `hl-${meta[i]?.hl}`,
        here === line.number && 'l-pointed',
        picked.has(line.number) && 'l-picked',
      ]
        .filter(Boolean)
        .join(' ');
      if (cls) deco.push(Decoration.line({ class: cls }).range(line.from));
      const add = (kind: string, a: number, b: number) => b > a && deco.push(mark[kind].range(line.from + a, line.from + b));
      if (r.kind === 'heading') {
        add('hash', 0, /^\s*#*/.exec(text)![0].length);
        continue;
      }
      if (r.kind === 'divider') continue;
      const taken: [number, number][] = [];
      const claim = (kind: string | null, a: number, b: number) => {
        if (!taken.some(([x, y]) => a < y && b > x)) {
          taken.push([a, b]);
          if (kind) add(kind, a, b);
        }
      };
      const com = /(^|\s)\/\/.*$/.exec(text);
      if (com) claim('comment', com.index, text.length);
      for (const m of text.matchAll(LINK)) {
        claim(null, m.index, m.index + m[0].length);
        const row = rowOf(state, m[1]);
        const d = Decoration.replace({ widget: new Link(+m[1], row >= 0 && row < i ? results[row].text : undefined) });
        links.add(line.from + m.index, line.from + m.index + m[0].length, d);
      }
      const lab = /^[^:=]*[\p{L})"][^:=]*:(?=\s|$)/u.exec(text);
      if (lab) claim('label', 0, lab[0].length);
      if (r.phrase) {
        const head = lab ? lab[0].length : /^\s*if\s/i.test(text) ? 0 : DEFINES.exec(text)?.[0].length || 0,
          body = text.slice(head, com ? com.index : text.length).replace(/(?:\s+#[\p{L}][\p{L}\p{N}_-]*)*\s*$/u, '');
        add('phrase', head + /^\s*/.exec(body)![0].length, head + body.length);
      }
      if (known) for (const m of text.matchAll(known)) claim('name', m.index, m.index + m[0].length);
      for (const m of text.matchAll(/#[\p{L}][\p{L}\p{N}_-]*/gu)) claim('tag', m.index, m.index + m[0].length);
      if (r.text || r.error || r.kind === 'unit') {
        for (const m of text.matchAll(/(?:US|A|C|NZ|HK|S|R)?\$|[€£¥₹₩₪%]/g)) claim('unit', m.index, m.index + m[0].length);
        for (const m of text.matchAll(/(?<=(?:\d[kM]?\s?|\/\s?|\b(?:in|to|as|per|an?)\s))[\p{L}°µ]+\d?/gu))
          if ((findUnit(m[0]) || units.has(m[0].toLowerCase())) && !/^(in|to|a|an)$/i.test(m[0]))
            claim('unit', m.index, m.index + m[0].length);
        for (const m of text.matchAll(numberPattern(context.settings.region))) claim('num', m.index, m.index + m[0].length);
        for (const m of text.matchAll(/[-+×÷*/^=<>()−]/g)) claim('op', m.index, m.index + 1);
      }
    }
  const set = links.finish();
  return { links: set, deco: Decoration.set(deco, true).update({ add: iterate(set), sort: true }) };
}
// Every line in pieces with their colours, for paper. Between lo and hi only, when given.
export function coloured(state: EditorState, lo = 0, hi = state.doc.length) {
  const { doc } = state,
    meta = state.field(metaField),
    out: Coloured[] = [];
  const marks = iterate(decorate({ state, visibleRanges: [{ from: 0, to: doc.length }] }).deco).filter(
    (d) => d.to > d.from && d.value.spec.class !== 't-phrase',
  );
  let k = 0;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n),
      parts: Piece[] = [],
      add = (from: number, to: number, colour?: string) => {
        const a = Math.max(from, lo),
          b = Math.min(to, hi);
        if (b > a) parts.push(colour ? [doc.sliceString(a, b), colour] : [doc.sliceString(a, b)]);
      };
    let at = line.from;
    for (; k < marks.length && marks[k].from <= line.to; k++) {
      const { from, to, value } = marks[k];
      if (from < at) continue;
      if (from > at) add(at, from);
      if (!value.spec.widget) add(from, to, value.spec.class.slice(2));
      else if (from < hi && to > lo) parts.push([value.spec.widget.text ?? '?']);
      at = to;
    }
    if (at < line.to) add(at, line.to);
    if (line.from <= hi && line.to >= lo) out.push({ hl: meta[n - 1]?.hl, parts });
  }
  return out;
}
function iterate<T extends RangeValue>(set: RangeSet<T>) {
  const out: Range<T>[] = [];
  for (const c = set.iter(); c.value; c.next()) out.push(c.value.range(c.from, c.to));
  return out;
}
const painter = ViewPlugin.fromClass(
  class {
    deco!: DecorationSet;
    links!: DecorationSet;
    constructor(view: EditorView) {
      Object.assign(this, decorate(view));
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.startState.field(answers) !== u.state.field(answers) ||
        u.startState.field(pointed) !== u.state.field(pointed) ||
        u.startState.field(picks) !== u.state.field(picks)
      )
        Object.assign(this, decorate(u.view));
    }
  },
  { decorations: (p) => p.deco, provide: (p) => EditorView.atomicRanges.of((v) => v.plugin(p)?.links || Decoration.none) },
);

/* ---------- answer column ---------- */
// Long answers get smaller type rather than being cut off, down to half size.
let ruler: HTMLElement | undefined;
const widths = new Map<string, number>();
function widthOf(text: string, bold: boolean) {
  // at full size, in the answer column's own type
  const size = context.settings.size,
    key = `${size} ${bold} ${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    if (!ruler) {
      ruler = document.createElement('span');
      ruler.className = 'ruler';
      document.body.append(ruler);
    }
    if (widths.size > 500) widths.clear();
    ruler.style.fontWeight = bold ? '680' : '400';
    ruler.textContent = text;
    width = ruler.getBoundingClientRect().width;
    widths.set(key, width);
  }
  return width;
}
function fit(text: string, cls: string) {
  const room = innerWidth <= 760 ? innerWidth * 0.48 - 24 : innerWidth * 0.46 - 38;
  const scale = room / widthOf(text, /total/.test(cls)),
    base = /note/.test(cls) ? 0.78 : 1;
  return Math.max(0.5, Math.min(base, Math.floor(scale * 50) / 50));
}
class Answer extends GutterMarker {
  text: string;
  cls: string;
  scale: number;
  elementClass: string;
  constructor(text: string, cls: string) {
    super();
    this.text = text;
    this.cls = cls;
    this.scale = fit(text, cls);
    this.elementClass = /hl-\w+/.exec(cls)?.[0] ?? '';
  }
  eq(o: Answer) {
    return o.text === this.text && o.cls === this.cls && o.scale === this.scale;
  }
  toDOM() {
    const d = document.createElement('div');
    d.className = `answer ${this.cls}`;
    d.textContent = d.title = this.text;
    if (this.scale < 1) {
      d.style.fontSize = `${this.scale}em`;
      d.style.lineHeight = String(1.75 / this.scale);
    }
    return d;
  }
}
const column = (ui: Ui) =>
  gutter({
    class: 'answers',
    side: 'after',
    renderEmptyElements: true,
    lineMarker(view, block) {
      const n = view.state.doc.lineAt(block.from).number,
        r = view.state.field(answers).results[n - 1],
        m = view.state.field(metaField)[n - 1];
      if (!r) return null;
      const here = view.state.doc.lineAt(view.state.selection.main.head).number === n && view.hasFocus;
      const hl = view.state.field(picks).has(n) ? ' hl-picked' : m?.hl ? ` hl-${m.hl}` : '';
      if (r.text !== undefined) return new Answer(r.text, (r.kind === 'total' ? 'total' : '') + hl);
      if (r.error && !here) return new Answer(r.error, 'note' + hl);
      if (here && r.part) return new Answer(r.part, hl);
      if (r.canTotal) return new Answer('total', here ? 'offer here' : 'offer');
      return hl ? new Answer('', hl) : null;
    },
    lineMarkerChange: (u) =>
      u.selectionSet ||
      u.focusChanged ||
      u.geometryChanged ||
      u.startState.field(picks) !== u.state.field(picks) ||
      u.startState.field(answers) !== u.state.field(answers),
    domEventHandlers: {
      mousedown: (v, b, e) => {
        e.preventDefault();
        return true;
      },
      pointerdown: (view, block, event) => {
        const e = event as PointerEvent;
        dragged = false;
        if (onAnswer(e) && e.pointerType === 'mouse' && !e.button && !isPick(view, e))
          dragAnswer(view, view.state.doc.lineAt(block.from).number, e);
        return false;
      },
      click: (view, block, event) => {
        const e = event as MouseEvent;
        if (e.detail > 1) return true;
        if (dragged) {
          dragged = false;
          return true;
        }
        const n = view.state.doc.lineAt(block.from).number;
        if (isPick(view, e)) onRow(view, block, e) && pickLine(view, n, e.shiftKey);
        else if (onAnswer(e)) tapAnswer(view, n, ui);
        else {
          // Beside a line without an answer is still the line.
          view.dispatch({ selection: { anchor: view.state.doc.line(n).to } });
          view.focus();
        }
        return true;
      },
      contextmenu: (view, block, event) => {
        const e = event as MouseEvent;
        e.preventDefault();
        if (onRow(view, block, e)) ui.menu(view, view.state.doc.lineAt(block.from).number, { x: e.clientX, y: e.clientY }, { held: true });
        return true;
      },
    },
  });
// The column of answers goes on below the last line, and beside the rest of a line that wraps.
const onAnswer = (e: Event) => e.target instanceof Element && !!e.target.closest('.answer');
const onRow = (view: EditorView, block: BlockInfo, e: MouseEvent) => e.clientY <= view.documentTop + block.bottom;
// A total on line n when it is empty, or else on a new line under it.
export function subtotal(view: EditorView, n: number) {
  const line = view.state.doc.line(n),
    empty = !line.text.trim(),
    insert = empty ? 'total' : '\ntotal',
    from = empty ? line.from : line.to;
  view.dispatch({ changes: { from, to: line.to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input' });
}
const caret = (state: EditorState) => ({ from: state.selection.main.from, to: state.selection.main.to });
export const insertPlain = (view: EditorView, n: number) => insertAnswer(view, n, { ...caret(view.state), plain: true });
function tapAnswer(view: EditorView, n: number, ui: Ui) {
  const { state } = view,
    r = state.field(answers).results[n - 1];
  if (state.readOnly) return r?.text !== undefined && ui.copy(r, state.doc.line(n).text);
  if (r?.canTotal && r.text === undefined) return subtotal(view, n);
  if (r?.text === undefined) return;
  const how = context.settings.answerClick;
  if (how !== 'copy' && state.doc.lineAt(state.selection.main.head).number > n)
    insertAnswer(view, n, how === 'text' ? { ...caret(state), plain: true } : undefined);
  else ui.copy(r, state.doc.line(n).text);
}

const highestId = (state: EditorState) =>
  Math.max(0, ...state.field(metaField).map((m) => m?.id || 0), ...[...state.doc.toString().matchAll(LINK)].map((m) => +m[1]));
// Give a line an id if it has none; returns the token to insert and the effect that stores the id.
function linkTo(state: EditorState, n: number): { token: string; effects: StateEffect<Meta>[] } {
  const meta = state.field(metaField),
    has = meta[n - 1]?.id;
  if (has) return { token: `⟦${has}⟧`, effects: [] };
  const id = highestId(state) + 1,
    next = [...meta];
  next[n - 1] = { ...next[n - 1], id };
  return { token: `⟦${id}⟧`, effects: [setMeta.of(next)] };
}
// By name if the line has one that still means this line where it is going; otherwise as a link.
function callIt(state: EditorState, n: number, target: number) {
  const { results } = state.field(answers),
    name = results[n - 1]?.name;
  for (let i = n; name && i < target - 1; i++)
    if (results[i].name === name || (results[i].kind === 'divider' && context.settings.dividers)) return null;
  return name ? state.doc.line(n).text.match(DEFINES)?.[1].trim() : null;
}
export function insertAnswer(view: EditorView, n: number, { from, to, newLine: under, plain }: Spot = view.state.selection.main) {
  const { state } = view,
    spelled = plain ? state.field(answers).results[n - 1].text : callIt(state, n, state.doc.lineAt(from).number + (under ? 1 : 0));
  const { token, effects } = spelled ? { token: spelled, effects: [] } : linkTo(state, n);
  if (effects.length) view.dispatch({ effects, annotations: Transaction.addToHistory.of(false) });
  const pad = under ? '\n' : /[\p{L}\p{N}%⟧)]$/u.test(state.sliceDoc(state.doc.lineAt(from).from, from)) ? ' ' : '';
  const after = !under && /^[\p{L}\p{N}$€£¥₹(⟦]/u.test(state.sliceDoc(to, state.doc.lineAt(to).to)) ? ' ' : '';
  view.dispatch({
    changes: { from, to, insert: pad + token + after },
    selection: { anchor: from + pad.length + token.length },
    userEvent: 'input',
    scrollIntoView: true,
  });
  view.focus();
}
// Where an answer let go at x, y would land: never inside a word or number, only below its own line,
// and on a new line when it is let go under the last one.
export function dropAt(state: EditorState, n: number, pos: number): Spot | null {
  const line = state.doc.lineAt(pos),
    at = pos - line.from,
    solid = /[\p{L}\p{N}.,_$€£¥₹#%⟦⟧]/u;
  if (line.number <= n) return null;
  let a = at,
    b = at;
  while (a && solid.test(line.text[a - 1])) a--;
  while (b < line.length && solid.test(line.text[b])) b++;
  const to = line.from + (at - a <= b - at ? a : b);
  return { from: to, to };
}
let dragged = false;
function dragAnswer(view: EditorView, n: number, start: PointerEvent) {
  const text = view.state.field(answers).results[n - 1]?.text;
  if (text === undefined || view.state.readOnly) return;
  let chip: HTMLElement | undefined,
    mark: HTMLElement | undefined,
    spot: Spot | null = null,
    last = start,
    timer: number | undefined;
  const find = (): Spot | null => {
    const { state } = view,
      area = view.contentDOM.getBoundingClientRect(),
      bottom = view.documentTop + view.lineBlockAt(state.doc.length).bottom,
      end = state.doc.line(state.doc.lines);
    if (last.clientX < area.left - 40 || last.clientX > area.right) return null;
    if (last.clientY > bottom && (end.text.trim() || end.number <= n)) return { from: end.to, to: end.to, newLine: true };
    const pos = view.posAtCoords({ x: last.clientX, y: last.clientY }, false);
    return dropAt(state, n, pos);
  };
  const draw = () => {
    if (!chip || !mark) return;
    chip.style.transform = `translate(${last.clientX + 10}px, ${last.clientY + 10}px)`;
    spot = find();
    const c = spot && view.coordsAtPos(spot.from),
      low = spot?.newLine ? view.defaultLineHeight : 0;
    mark.hidden = !c;
    chip.classList.toggle('no', !c);
    if (c)
      Object.assign(mark.style, {
        left: `${low ? view.contentDOM.getBoundingClientRect().left + 6 : c.left}px`,
        top: `${c.top + low}px`,
        height: `${c.bottom - c.top}px`,
      });
  };
  const move = (e: PointerEvent) => {
    last = e;
    if (!chip) {
      if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) return;
      dragged = true;
      chip = Object.assign(document.createElement('div'), { className: 'drag-chip', textContent: text });
      mark = Object.assign(document.createElement('div'), { className: 'drag-mark' });
      document.body.append(chip, mark);
      document.body.classList.add('dragging');
      timer = window.setInterval(() => {
        // near the top or bottom edge the sheet scrolls along
        const r = view.scrollDOM.getBoundingClientRect(),
          by = last.clientY < r.top + 30 ? -8 : last.clientY > r.bottom - 30 ? 8 : 0;
        if (by) {
          view.scrollDOM.scrollTop += by;
          draw();
        }
      }, 30);
    }
    draw();
  };
  const stop = () => {
    clearInterval(timer);
    chip?.remove();
    mark?.remove();
    document.body.classList.remove('dragging');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', stop);
    removeEventListener('keydown', key, true);
  };
  const up = () => {
    const to = chip && spot;
    stop();
    if (to) insertAnswer(view, n, to);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && chip) {
      e.preventDefault();
      e.stopPropagation();
      stop();
    }
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', stop);
  addEventListener('keydown', key, true);
}
function linkPrevious(view: EditorView, then = '') {
  const { state } = view,
    line = state.doc.lineAt(state.selection.main.head);
  if (line.number < 2 || state.field(answers).results[line.number - 2]?.text === undefined) return false;
  const { token, effects } = linkTo(state, line.number - 1);
  if (effects.length) view.dispatch({ effects, annotations: Transaction.addToHistory.of(false) });
  const at = state.selection.main.from,
    insert = token + then;
  view.dispatch({
    changes: { from: at, to: state.selection.main.to, insert },
    selection: { anchor: at + insert.length },
    userEvent: 'input',
  });
  return true;
}
// Starting a line with an operator carries on from the answer above.
function carryOn(view: EditorView, text: string, gap = '') {
  const { state } = view,
    line = state.doc.lineAt(state.selection.main.head);
  return context.settings.carry && /^[-+*/×÷−^]$/.test(text) && !line.text.trim() && linkPrevious(view, ` ${text}${gap}`);
}
export function typeText(view: EditorView, text: string) {
  // From the number pad: brackets close themselves here too, and √ opens one.
  if (context.settings.brackets && /^(sqrt)?\($|^\)$/.test(text)) {
    if (text === 'sqrt(' && view.state.selection.main.empty)
      view.dispatch(view.state.replaceSelection('sqrt'), { userEvent: 'input.type' });
    const tr = insertBracket(view.state, text.slice(-1));
    if (tr) return view.dispatch(tr);
    if (text === 'sqrt(' && view.state.selection.main.empty) text = '(';
  }
  if (!carryOn(view, text, ' ')) view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true });
}
export const setLine = (view: EditorView, n: number, patch: LineMeta) => {
  const meta = [...view.state.field(metaField)],
    now = { ...meta[n - 1], ...patch };
  for (const k of Object.keys(now) as (keyof LineMeta)[]) if (now[k] === undefined) delete now[k];
  meta[n - 1] = now;
  view.dispatch({ effects: setMeta.of(meta) });
};
export const move = (dir: number) => (view: EditorView) => {
  const t = moveLines(view.state, dir);
  if (t) view.dispatch(t);
  return true;
};

export const duplicateLine = (view: EditorView, n?: number) => {
  const { state } = view,
    { from, to } = state.selection.main;
  if (state.readOnly) return false;
  view.dispatch(n ? duplicateLines(state, n, n) : duplicateLines(state, state.doc.lineAt(from).number, state.doc.lineAt(to).number));
  return true;
};
function totalHere(view: EditorView) {
  const { state } = view,
    n = state.doc.lineAt(state.selection.main.head).number,
    { results } = state.field(answers);
  if (!state.readOnly && results[n - 1].canTotal && results[n]?.kind !== 'total') subtotal(view, n);
  return true;
}
// " with text selected puts it in quotation marks, which hides its numbers. A quotation ends with its line, so each line gets its own.
function quote(view: EditorView, text: string) {
  const { state } = view,
    { from, to } = state.selection.main;
  if (!context.settings.brackets || !/^["“”]$/.test(text) || from === to) return false;
  const changes: ChangeSpec[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
    const l = state.doc.line(n),
      a = Math.max(from, l.from),
      b = Math.min(to, l.to);
    if (state.sliceDoc(a, b).trim()) changes.push({ from: a, insert: '"' }, { from: b, insert: '"' });
  }
  view.dispatch({ changes, selection: { anchor: to + changes.length }, userEvent: 'input.type' });
  return true;
}

/* ---------- typing helpers ---------- */
function tidy(view: EditorView, from: number, to: number, text: string) {
  if (from !== to || text.length !== 1) return false;
  const line = view.state.doc.lineAt(from),
    t = tidyTyped(line.text.slice(0, from - line.from), line.text.slice(from - line.from), text, context.settings);
  if (!t) return false;
  view.dispatch({
    changes: { from: from - t.back, to, insert: t.insert },
    selection: { anchor: from - t.back + t.insert.length },
    userEvent: 'input.type',
    scrollIntoView: true,
  });
  return true;
}
// A new line. A bracket that closed itself stays on the line above, and the finished line has its minus signs spaced
// as long as that leaves its answer alone.
export function newLine(view: EditorView) {
  const { state } = view,
    { head, empty } = state.selection.main,
    line = state.doc.lineAt(head);
  const { spaces, brackets } = context.settings;
  if (empty && !state.readOnly && (head === line.to || (brackets && /^\)*$/.test(line.text.slice(head - line.from))))) {
    const text = spaces ? tidyDashes(line.text, [...state.field(answers).names]) : line.text,
      was = state.field(answers).results[line.number - 1];
    if (head < line.to) view.dispatch({ selection: { anchor: line.to } });
    const bullet = asBullet(line.text, [...state.field(answers).names]);
    if (bullet && bullet !== line.text) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: bullet },
        selection: { anchor: line.from + bullet.length },
        userEvent: 'input',
      });
      return insertNewline(view);
    }
    if (text !== line.text) {
      const tr = state.update({
        changes: { from: line.from, to: line.to, insert: text },
        selection: { anchor: line.from + text.length },
        userEvent: 'input',
      });
      const now = tr.state.field(answers).results[line.number - 1];
      if (was?.text !== undefined && now.text === was.text)
        view.dispatch({
          changes: { from: line.from, to: line.to, insert: text },
          selection: { anchor: line.from + text.length },
          userEvent: 'input',
        });
    }
  }
  return insertNewline(view);
}
// A currency on a new line converts the answer above.
export function convertAbove(view: EditorView, code: string) {
  if (!context.settings.carry) return false;
  const { state } = view,
    line = state.doc.lineAt(state.selection.main.head),
    v = line.number > 1 ? state.field(answers).results[line.number - 2]?.value : undefined;
  return !line.text.trim() && v?.t === 'num' && v.u.length === 1 && !!v.u[0][0].cur && v.u[0][1] === 1 && linkPrevious(view, ` in ${code}`);
}
// So do these words from the number pad: "to ", "as %", "is what % of ". "% of " needs a number above that can be a percentage.
export function phraseAbove(view: EditorView, text: string) {
  const { state } = view,
    line = state.doc.lineAt(state.selection.main.head),
    v = line.number > 1 ? state.field(answers).results[line.number - 2]?.value : undefined;
  if (!context.settings.carry || line.text.trim() || !v) return false;
  if (/^(to|in|as|is what) /.test(text)) return linkPrevious(view, ` ${text}`);
  if (/^(of|off|on) what$/.test(text)) return v.t === 'pct' && linkPrevious(view, ` ${text} is `);
  if (/^% (of|off|on) $/.test(text))
    return v.t === 'pct' ? linkPrevious(view, text.slice(1)) : v.t === 'num' && !v.u.length && linkPrevious(view, text);
  return false;
}
// line3 becomes a link to line 3 once the cursor has left it, so it still means that line after others are added or moved.
const linker = () => {
  let typed = false,
    busy = false;
  return EditorView.updateListener.of((u) => {
    if (u.docChanged)
      typed =
        u.transactions.some((t) => t.isUserEvent('input')) ||
        (typed && !u.transactions.some((t) => t.isUserEvent('undo') || t.isUserEvent('redo')));
    if (!typed || busy || u.state.readOnly || !(u.docChanged || u.selectionSet || u.focusChanged)) return;
    if (!/line\d/i.test(u.state.doc.toString())) return;
    busy = true;
    queueMicrotask(() => {
      busy = false;
      const { view } = u,
        { state } = view,
        { results, names } = state.field(answers),
        { head } = state.selection.main,
        changes: ChangeSpec[] = [];
      if (view.composing || completionStatus(state) === 'active') return;
      let meta: Meta | null = null;
      const known = new Set(names);
      for (let n = 1; n <= state.doc.lines; n++) {
        const line = state.doc.line(n);
        for (const r of lineRefs(line.text, known)) {
          const from = line.from + r.from,
            to = line.from + r.to;
          if (r.n >= n || r.n < 1 || !results[r.n - 1]?.value || (view.hasFocus && head >= from && head <= to)) continue;
          meta ||= [...state.field(metaField)];
          const id = meta[r.n - 1]?.id || Math.max(highestId(state), ...meta.map((m) => m?.id || 0)) + 1;
          meta[r.n - 1] = { ...meta[r.n - 1], id };
          changes.push({ from, to, insert: callIt(state, r.n, n) || `⟦${id}⟧` });
        }
      }
      if (!meta || !changes.length) return;
      view.dispatch({ effects: setMeta.of(meta), annotations: Transaction.addToHistory.of(false) });
      view.dispatch({ changes, userEvent: 'input.link' });
    });
  });
};
const commas = EditorState.transactionFilter.of((tr) => {
  const del = tr.isUserEvent('delete.backward') || tr.isUserEvent('delete.forward');
  if (!context.settings.commas || !tr.docChanged || tr.isUserEvent('input.type.compose') || !(del || tr.isUserEvent('input.type')))
    return tr;
  const pos = tr.newSelection.main.head,
    line = tr.newDoc.lineAt(pos),
    old = tr.startState.doc.lineAt(tr.startState.selection.main.head).text;
  const e = regroup(line.text, pos - line.from, old, context.settings.region);
  return e
    ? [
        tr,
        {
          changes: { from: line.from + e.from, to: line.from + e.to, insert: e.insert },
          selection: { anchor: line.from + e.caret },
          sequential: true,
        },
      ]
    : tr;
});

const PHRASES = [
  'total',
  'average',
  'today',
  'tomorrow',
  'yesterday',
  'days until ',
  'days between ',
  'square root of ',
  'rounded to nearest ',
  'monthly payment on ',
  'compounding monthly',
  'time in ',
  'midpoint between ',
  'monthly interest on ',
  'days until Christmas',
  'growth per day from ',
  'new unit',
];
function complete(cx: CompletionContext): CompletionResult | null {
  const line = cx.state.doc.lineAt(cx.pos),
    before = line.text.slice(0, cx.pos - line.from);
  const word = /[\p{L}][\p{L}\p{N}_]*$/u.exec(before);
  if (!word && !cx.explicit) return null;
  const typed = word?.[0].toLowerCase() || '';
  if (typed.length < 2 && !cx.explicit) return null;
  if (/\/\/|^\s*#{1,6}\s/.test(before)) return null;
  const { results } = cx.state.field(answers),
    seen = new Map(Object.keys(context.globals).map((n) => [n, n]));
  for (let i = 0; i < line.number - 1; i++) {
    const { name, text } = results[i];
    if (name && text !== undefined) seen.set(name, DEFINES.exec(cx.state.doc.line(i + 1).text)?.[1].trim() || name);
  }
  const options: Completion[] = [...seen.values()].map((n) => ({
    label: n,
    type: 'name',
    detail: valueOf(cx.state, n.toLowerCase(), line.number),
    boost: 1,
  }));
  if (cx.explicit || typed.length > 2) options.push(...PHRASES.map((p) => ({ label: p.trim(), apply: p, type: 'phrase' })));
  const fits = options.filter((o) => o.label.toLowerCase().startsWith(typed) && o.label.toLowerCase() !== typed);
  return fits.length ? { from: cx.pos - typed.length, options: fits, filter: false } : null;
}
// What a name is worth on a given line.
function valueOf(state: EditorState, name: string, n: number) {
  const { results } = state.field(answers);
  for (let i = n - 1; i >= 0; i--) if (results[i]?.name === name && results[i].text !== undefined) return results[i].text;
  return name in context.globals
    ? calculate(name, { ...rules(), globals: context.globals, units: context.units }).results[0].text
    : undefined;
}
function peekAt(state: EditorState, pos: number): Tooltip | null {
  const line = state.doc.lineAt(pos),
    known = nameRegex(state.field(answers).names);
  if (!known) return null;
  for (const m of line.text.matchAll(known)) {
    const from = line.from + m.index,
      to = from + m[0].length;
    if (pos < from || pos > to) continue;
    const text = valueOf(state, m[0].toLowerCase(), line.number);
    return text === undefined
      ? null
      : {
          pos: from,
          end: to,
          above: true,
          create: () => {
            const dom = document.createElement('div');
            dom.className = 'peek';
            dom.textContent = text;
            return { dom };
          },
        };
  }
  return null;
}
const peek = hoverTooltip((view, pos) => peekAt(view.state, pos), { hoverTime: 250 });

// On a phone: tapping a name shows its value until you do something else.
const showPeek = StateEffect.define<Tooltip>();
const tapped = StateField.define<Tooltip | null>({
  create: () => null,
  update: (v, tr) => {
    for (const e of tr.effects) if (e.is(showPeek)) return e.value;
    return tr.docChanged || tr.selection ? null : v;
  },
  provide: (f) => showTooltip.from(f),
});
// Tapping below the last line, with the keypad already up, adds a total there.
function totalBelow(view: EditorView) {
  const { state } = view,
    last = state.doc.line(state.doc.lines),
    blank = !last.text.trim();
  if (state.readOnly || !state.field(answers).canTotal) return false;
  const insert = blank ? 'total' : '\ntotal',
    from = blank ? last.from : last.to;
  view.dispatch({
    changes: { from, to: last.to, insert },
    selection: { anchor: from + insert.length },
    userEvent: 'input',
    scrollIntoView: true,
  });
  return true;
}
let wasTyping = false;
const taps = [
  tapped,
  EditorView.domEventHandlers({
    pointerdown: (e, view) => {
      wasTyping = view.hasFocus;
      return false;
    },
    click(e, view) {
      if (view.state.selection.main.empty && wasTyping && e.clientY > view.documentTop + view.lineBlockAt(view.state.doc.length).bottom)
        return totalBelow(view);
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }),
        tip = pos !== null && peekAt(view.state, pos);
      const at = tip && view.coordsAtPos(tip.end!);
      if (
        tip &&
        at &&
        e.clientX <= at.right + 4 &&
        definedName(view.state.doc.lineAt(pos).text)?.toLowerCase() !== view.state.sliceDoc(tip.pos, tip.end).toLowerCase()
      )
        view.dispatch({ effects: showPeek.of(tip) });
      return false;
    },
  }),
];

// Renaming a value where it is defined renames it below, once the cursor leaves the line.
interface Thing {
  name?: string | null;
  unit?: boolean;
}
const definedThing = (text: string): Thing => {
  const unit = /^\s*1\s+(\p{L}[\p{L} -]*?)\s*=\s*\S/u.exec(text)?.[1] || /^\s*(\p{L}[\p{L} -]*?)\s*=\s*new unit\s*$/iu.exec(text)?.[1];
  return unit ? { name: unit, unit: true } : { name: definedName(text) };
};
const renamer = (ui: Ui) => {
  let was: (Thing & { pos: number }) | null = null;
  return EditorView.updateListener.of((u) => {
    if (!u.selectionSet && !u.docChanged) return;
    const line = u.state.doc.lineAt(u.state.selection.main.head);
    if (was) {
      was.pos = u.changes.mapPos(was.pos, -1);
      const home = u.state.doc.lineAt(was.pos);
      if (home.number === line.number) return;
      const { name: now, unit } = definedThing(home.text),
        old = was.name;
      if (
        now &&
        old &&
        unit === was.unit &&
        now.toLowerCase() !== old.toLowerCase() &&
        !u.transactions.some((t) => t.isUserEvent('undo') || t.isUserEvent('redo'))
      ) {
        const { state } = u,
          changes: ChangeSpec[] = [],
          shared = ui.shared(),
          pairs: Pair[] = unit
            ? [
                [old, now],
                [plural(old), plural(now)],
              ]
            : [[old, now]],
          re = nameRegex(pairs.map(([a]) => a))!;
        const renamed = new Map(pairs.map(([a, b]) => [a.toLowerCase(), b]));
        let clash = !shared && Object.hasOwn(context.globals, old.toLowerCase());
        for (let n = 1; n < home.number; n++) if (definedName(state.doc.line(n).text)?.toLowerCase() === old.toLowerCase()) clash = true;
        for (let n = home.number + 1; n <= state.doc.lines && !clash; n++) {
          const l = state.doc.line(n);
          if (context.settings.dividers && /^\s*-{3,}\s*$/.test(l.text)) break;
          if (definedName(l.text)?.toLowerCase() === old.toLowerCase()) break;
          const end = /(^|\s)\/\/.*$/.exec(l.text)?.index ?? l.length;
          for (const m of l.text.matchAll(re))
            if (m.index < end)
              changes.push({ from: l.from + m.index, to: l.from + m.index + m[0].length, insert: renamed.get(m[0].toLowerCase()) });
        }
        const others = shared && !clash ? ui.elsewhere(pairs) : null,
          count = changes.length + (others?.count || 0);
        const how = context.settings.renaming,
          run = () => {
            if (u.view.state.doc.eq(state.doc)) {
              if (changes.length) u.view.dispatch({ changes, userEvent: 'rename' });
              others?.run();
              return true;
            }
          };
        if (count && how === 'ask') setTimeout(() => ui.askRename(old, now, count, run, others?.sheets));
        else if (count && how !== 'never')
          setTimeout(() => {
            if (run())
              ui.renamed(old, now, count, others?.sheets, () => {
                if (changes.length) undo(u.view);
                others?.undo();
              });
          });
      }
    }
    was = { pos: line.from, ...definedThing(line.text) };
  });
};

/* ---------- dragging a number ---------- */
function startScrub(view: EditorView, pos: number, startX: number) {
  const line = view.state.doc.lineAt(pos),
    num = numberAt(line.text, pos - line.from, context.settings.region);
  if (!num || view.state.readOnly) return null;
  const from = line.from + num.from;
  let shown = num.text;
  const put = (text: string, extra: TransactionSpec) => {
    view.dispatch({ changes: { from, to: from + shown.length, insert: text }, selection: { anchor: from + text.length }, ...extra });
    shown = text;
  };
  return {
    from,
    text: num.text,
    move(x: number) {
      this.step(Math.round((x - startX) / 5));
    },
    step(k: number) {
      const t = scrubbed(num.text, k, context.settings.region);
      if (t !== shown) put(t, { annotations: Transaction.addToHistory.of(false) });
    },
    end() {
      const last = shown;
      if (last === num.text) return;
      put(num.text, { annotations: Transaction.addToHistory.of(false) });
      put(last, { userEvent: 'input.scrub' });
    },
  };
}
type Scrub = NonNullable<ReturnType<typeof startScrub>>;
// Right-clicking a number gives a slider for it. It springs back to the middle after each move, so there is always further to go.
function slideNumber(view: EditorView, e: MouseEvent, ui: Ui) {
  const { main } = view.state.selection,
    pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
  if (e.shiftKey || pos === null || (!main.empty && pos >= main.from && pos <= main.to)) return false;
  let scrub = startScrub(view, pos, 0);
  if (!scrub) return false;
  const a = view.coordsAtPos(scrub.from, 1),
    b = view.coordsAtPos(scrub.from + scrub.text.length, -1);
  if (!a || !b || e.clientY < a.top || e.clientY > b.bottom || (a.top === b.top && (e.clientX < a.left - 2 || e.clientX > b.right + 2)))
    return false;
  const bar = document.createElement('input');
  Object.assign(bar, { type: 'range', min: -50, max: 50, value: 0, className: 'slider', ariaLabel: 'Change this number' });
  bar.oninput = () => scrub?.step(+bar.value);
  bar.onchange = () => {
    scrub?.end();
    scrub = scrub && startScrub(view, scrub.from, 0);
    bar.value = '0';
  };
  bar.onmousedown = (d) => d.stopPropagation();
  bar.onkeydown = (d) => d.key !== 'Escape' && d.stopPropagation();
  e.preventDefault();
  ui.slider({ x: a.left, y: b.bottom }, bar);
  return true;
}
function trackScrub(scrub: Scrub, target: Window) {
  const go = (e: PointerEvent) => scrub.move(e.clientX),
    stop = () => {
      target.removeEventListener('pointermove', go);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
      document.body.classList.remove('scrubbing');
      scrub.end();
    };
  document.body.classList.add('scrubbing');
  target.addEventListener('pointermove', go);
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);
}

/* ---------- copy keeps links inside the sheet and writes plain text outside it ---------- */
let copied: { plain: string; text: string; ids: Meta } | null = null,
  asText = false; // asText: Shift+⌘V (Ctrl+Shift+V), which pastes answers and not links
// Copying also gives the colours, for documents and mail. The editor writes the plain text; this adds the rest after it.
const inColour = (ui: Ui) => {
  let html: string | null = null;
  const take = (e: ClipboardEvent, view: EditorView) => {
    const { state } = view,
      { main } = state.selection,
      rows = state.field(picks);
    html = null;
    if (rows.size) {
      const list = chosen(state);
      e.preventDefault();
      e.clipboardData?.setData('text/plain', list.map((n) => expandLinks(state, state.doc.line(n).text)).join('\n'));
      e.clipboardData?.setData('text/html', ui.inColour(list.map((n) => coloured(state, state.doc.line(n).from, state.doc.line(n).to)[0])));
      if (e.type === 'cut') deletePicked(view);
      return true;
    }
    const at = main.empty ? state.doc.lineAt(main.head) : main;
    html = ui.inColour(coloured(state, at.from, at.to));
    return false;
  };
  return [
    EditorView.domEventHandlers({
      copy: take,
      cut: take,
      paste: () => {
        setTimeout(() => {
          asText = false;
        });
        return false;
      },
    }),
    ViewPlugin.define((view) => {
      const add = (e: ClipboardEvent) => {
        if (html && e.defaultPrevented) e.clipboardData?.setData('text/html', html);
        html = null;
      };
      for (const t of ['copy', 'cut'] as const) view.dom.addEventListener(t, add);
      return {
        destroy() {
          for (const t of ['copy', 'cut'] as const) view.dom.removeEventListener(t, add);
        },
      };
    }),
  ];
};
const clipboard = [
  EditorView.clipboardOutputFilter.of((text, state) => {
    const plain = expandLinks(state, text);
    copied = { plain, text, ids: state.facet(initialMeta) };
    return plain;
  }),
  EditorView.clipboardInputFilter.of((text, state) =>
    !asText && copied?.plain === text && copied.ids === state.facet(initialMeta) ? copied.text : text,
  ),
];

const inputMode = new Compartment(),
  numbers = new Compartment();
export const useNativeKeyboard = (view: EditorView, on: boolean) =>
  view.dispatch({ effects: inputMode.reconfigure(EditorView.contentAttributes.of({ inputmode: on ? 'text' : 'none' })) });
export const showLineNumbers = (view: EditorView, on: boolean) => view.dispatch({ effects: numbers.reconfigure(on ? lineNumbers() : []) });

interface Opened {
  text: string;
  meta?: Meta;
  native: boolean; // the phone's own keyboard, not the keypad
  locked: boolean;
  ui: Ui;
}
export function sheetState({ text, meta, native, locked, ui }: Opened) {
  return EditorState.create({
    doc: text,
    extensions: [
      EditorState.readOnly.of(!!locked),
      EditorView.editable.of(!locked),
      initialMeta.of([...(meta || [])]),
      metaField,
      metaUndo,
      answers,
      pointed,
      picks,
      placed,
      painter,
      column(ui),
      commas,
      clipboard,
      inColour(ui),
      renamer(ui),
      linker(),
      numbers.of(context.settings.numbers ? lineNumbers() : []),
      inputMode.of(EditorView.contentAttributes.of({ inputmode: native ? 'text' : 'none' })),
      history(),
      search({ top: true }),
      EditorView.lineWrapping,
      scrollPastEnd(),
      ui.touch ? taps : peek,
      EditorState.languageData.of(() => [
        { commentTokens: { line: '//' }, closeBrackets: { brackets: context.settings.brackets ? ['('] : [] } },
      ]),
      EditorView.contentAttributes.of({ 'aria-label': 'Calculations', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
      placeholder('Type a calculation'),
      autocompletion({ override: [complete], selectOnOpen: false, defaultKeymap: false, icons: false, interactionDelay: 0 }),
      closeBrackets(),
      EditorView.inputHandler.of(
        (view, from, to, text) =>
          quote(view, text) ||
          (!view.composing &&
            (carryOn(view, text === '*' && context.settings.times ? '×' : text, context.settings.spaces ? ' ' : '') ||
              tidy(view, from, to, text))),
      ),
      EditorView.domEventHandlers({
        pointerdown(e, view) {
          if (!e.altKey || e.button) return false;
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }),
            s = pos !== null && startScrub(view, pos, e.clientX);
          if (!s) return false;
          e.preventDefault();
          trackScrub(s, window);
          return true;
        },
        contextmenu: (e, view) => !ui.touch && slideNumber(view, e, ui),
        keydown: (e) => {
          if (e.key.toLowerCase() === 'v') asText = e.shiftKey && (e.metaKey || e.ctrlKey);
          return false;
        },
        mousedown(e, view) {
          if (document.body.classList.contains('scrubbing')) return (e.preventDefault(), true);
          const pos = !ui.touch && isPick(view, e) && view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
          if (typeof pos !== 'number') return false;
          e.preventDefault();
          if (e.clientY <= view.documentTop + view.lineBlockAt(view.state.doc.length).bottom)
            pickLine(view, view.state.doc.lineAt(pos).number, e.shiftKey);
          return true;
        },
      }),
      Prec.high(
        keymap.of([
          {
            key: 'Tab',
            run: (v) =>
              completionStatus(v.state) === 'active'
                ? acceptCompletion(v) || (moveCompletionSelection(true)(v), acceptCompletion(v))
                : false,
          },
          { key: 'Enter', run: (v) => acceptCompletion(v) || newLine(v) },
          { key: 'Backspace', run: (v) => deletePicked(v) || deleteBracketPair(v) },
          { key: 'Delete', run: deletePicked },
          { key: 'ArrowDown', run: moveCompletionSelection(true) },
          { key: 'ArrowUp', run: moveCompletionSelection(false) },
          { key: 'Escape', run: (v) => closeCompletion(v) || unpick(v) || startCompletion(v) },
          { key: 'Alt-ArrowUp', run: move(-1) },
          { key: 'Alt-ArrowDown', run: move(1) },
          { key: 'Mod-d', run: (v) => duplicateLine(v), preventDefault: true },
          { key: 'Mod-Enter', run: totalHere },
          { key: 'Mod-\\', run: (v) => linkPrevious(v) },
        ]),
      ),
      keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap]),
      EditorView.updateListener.of(ui.update),
    ],
  });
}
// A sheet that was open earlier comes back with its undo history, brought up to date with the settings and rates of now.
export const refreshed = (native: boolean) => [
  numbers.reconfigure(context.settings.numbers ? lineNumbers() : []),
  inputMode.reconfigure(EditorView.contentAttributes.of({ inputmode: native ? 'text' : 'none' })),
  recalc.of(null),
];
