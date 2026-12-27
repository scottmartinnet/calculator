// An answer's menu, a linked answer's menu, and speaking.
import { deleteLine, undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import {
  answers,
  subtotal,
  setLine,
  chosen,
  insertAnswer,
  insertPlain,
  expandLinks,
  look,
  duplicateLine,
  move,
  context,
  linkedRow,
} from '../editor.ts';
import { bare, shortens } from '../engine.ts';
import { metaField, tagsIn, tagName, renameTag } from '../lines.ts';
import { openMenu, copy, el, toast, type At, type MenuOptions } from '../menu.ts';
import { rewrite } from '../numbers.ts';
import { fullName } from '../units.ts';
import { ask } from './dialogs.ts';
import { copyItems } from './share.ts';
import { withAnswer } from './sheets.ts';
import { app, $, places } from './state.ts';
import { settings } from '../store.ts';

export function speak(text: string, slow?: boolean) {
  const say = new SpeechSynthesisUtterance(rewrite(text, settings.region, 'us'));
  say.lang = 'en-US';
  if (slow) say.rate = 0.6;
  speechSynthesis.cancel();
  speechSynthesis.speak(say);
}
// After a pause in typing, the answer of the line being typed: out loud, or handed to a screen reader.
let speaking = 0,
  spoken = '';
export function speakSoon() {
  clearTimeout(speaking);
  speaking = window.setTimeout(() => {
    const n = app.view.state.doc.lineAt(app.view.state.selection.main.head).number,
      { text } = app.view.state.field(answers).results[n - 1],
      key = `${app.current} ${n} ${text}`;
    if (text === undefined || key === spoken) return;
    spoken = key;
    if (settings.speak === 'reader') $('live').textContent = rewrite(text, settings.region, 'us');
    else speak(text);
  }, 900);
}
export function answerMenu(v: EditorView, n: number, at: At, how?: MenuOptions) {
  const r = v.state.field(answers).results[n - 1],
    m = v.state.field(metaField)[n - 1] || {},
    line = v.state.doc.line(n);
  const { text, value } = r;
  const total = r.canTotal &&
    v.state.field(answers).results[n]?.kind !== 'total' && {
      label: 'Make subtotal line',
      run: () => {
        subtotal(v, n);
        v.focus();
      },
    };
  if (!line.text.trim()) return total && !v.state.readOnly && openMenu(at, [total], how);
  if (v.state.readOnly) return text !== undefined && openMenu(at, [{ label: 'Copy answer', run: () => copy(text) }], how);
  const numeric = value?.t === 'num' || value?.t === 'pct',
    below = v.state.doc.lineAt(v.state.selection.main.head).number > n;
  const unit = value?.t === 'num' && value.u.length > 0 && fullName(value.u, settings.dollar);
  const swatches = el('div', { class: 'swatches', role: 'group', 'aria-label': 'Highlight' });
  let box: HTMLElement;
  for (const c of [undefined, 'yellow', 'green', 'blue', 'pink'] as const)
    swatches.append(
      el('button', {
        type: 'button',
        class: `hl-${c || 'none'}`,
        'aria-label': c ? `Highlight ${c}` : 'No highlight',
        'aria-pressed': String(m.hl === c),
        onclick: () => {
          box.hidePopover();
          setLine(v, n, { hl: c });
        },
      }),
    );
  const several = chosen(v.state),
    inIt = several.length > 1 && several.includes(n);
  const go = (run: (v: EditorView) => unknown) => () => {
    v.dispatch({ selection: { anchor: line.from } });
    run(v);
    v.focus();
  };
  box = openMenu(
    at,
    [
      value?.t === 'date' &&
        el('p', { class: 'fact' }, new Date(value.ms).toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' })),
      unit && el('p', { class: 'fact' }, unit),
      text !== undefined && { label: 'Copy answer', run: () => copy(text) },
      r.text !== undefined && numeric && { label: 'Copy number only', run: () => copy(bare(r, settings.region) ?? '') },
      r.text !== undefined && { label: 'Copy line and answer', run: () => copy(withAnswer(line.text, r)) },
      inIt && { label: `Copy ${several.length} lines`, items: copyItems(several) },
      r.text !== undefined && below && { label: 'Use on current line', run: () => insertAnswer(v, n) },
      r.text !== undefined && below && { label: 'Use as plain text', run: () => insertPlain(v, n) },
      text !== undefined &&
        'speechSynthesis' in window && {
          label: 'Speak answer',
          items: [
            { label: 'Normally', run: () => speak(text) },
            { label: 'Slowly', run: () => speak(text, true) },
          ],
        },
      !v.state.readOnly &&
        /⟦\d+⟧/.test(line.text) && {
          label: 'Unlink answers',
          run: () => v.dispatch({ changes: { from: line.from, to: line.to, insert: expandLinks(v.state, line.text) }, userEvent: 'input' }),
        },
      total,
      numeric && {
        label: 'Decimal places',
        items: [undefined, 0, 1, 2, 3, 4, 6].map((d) => ({
          label: d === undefined ? 'Automatic' : String(d),
          on: m.dp === d,
          run: () => setLine(v, n, { dp: d }),
        })),
      },
      numeric &&
        shortens(value, true) && {
          label: 'Shorten large number',
          on: shortens(value, m.short ?? look().short),
          run: () => setLine(v, n, { short: !shortens(value, m.short ?? look().short) }),
        },
      numeric &&
        Math.abs(value.n) >= 1000 && {
          label: 'Thousands separators',
          on: m.commas ?? settings.grouping,
          run: () => {
            const on = !(m.commas ?? settings.grouping);
            setLine(v, n, { commas: on === settings.grouping ? undefined : on });
          },
        },
      numeric &&
        value.t === 'num' &&
        value.u[0]?.[0].cur && {
          label: 'Currency symbol',
          on: m.symbol !== false,
          run: () => setLine(v, n, { symbol: m.symbol === false ? undefined : false }),
        },
      (['dp', 'short', 'commas', 'symbol'] as const).some((k) => m[k] !== undefined) && {
        label: 'Reset format',
        run: () => setLine(v, n, { dp: undefined, short: undefined, commas: undefined, symbol: undefined }),
      },
      '-',
      swatches,
      '-',
      ...tagsIn(line.text).map((t) => ({ label: `Rename #${t}…`, run: () => ask(`Rename #${t}`, t, (name) => retag(t, name)) })),
      {
        label: 'Duplicate line',
        run: () => {
          duplicateLine(v, n);
          v.focus();
        },
      },
      { label: 'Move line up', run: go(move(-1)) },
      { label: 'Move line down', run: go(move(1)) },
      { label: 'Delete line', danger: true, run: go(deleteLine) },
    ],
    how,
  );
}

function retag(old: string, typed: string) {
  const now = tagName(typed),
    changes = now && now !== old ? renameTag(app.view.state.doc, old, now) : [];
  if (!now) return toast('A tag starts with a letter and has no symbols');
  if (!changes.length) return;
  app.view.dispatch({ changes, userEvent: 'rename' });
  toast(`Renamed #${old} to #${now} in ${places(changes.length)}`, {
    label: 'Undo',
    run: () => {
      undo(app.view);
      app.view.focus();
    },
  });
}
context.linkMenu = (v, pos, id, at, held) => {
  const n = linkedRow(v.state, id),
    line = n > 0 ? v.state.doc.line(n) : null,
    text = line ? v.state.field(answers).results[n - 1].text : undefined,
    token = `⟦${id}⟧`;
  openMenu(
    at,
    [
      el('p', { class: 'fact' }, line ? `Line ${n}: ${expandLinks(v.state, line.text).trim()}` : 'The line this pointed to is gone'),
      line && {
        label: 'Go to that line',
        run: () => {
          v.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.to, { y: 'center' }) });
          v.focus();
        },
      },
      text !== undefined &&
        !v.state.readOnly && {
          label: 'Unlink',
          run: () => {
            if (v.state.sliceDoc(pos, pos + token.length) === token)
              v.dispatch({ changes: { from: pos, to: pos + token.length, insert: text }, userEvent: 'input' });
            v.focus();
          },
        },
    ],
    { held },
  );
};
