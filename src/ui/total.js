// The running total in the corner.
import { answers, chosen, context, look } from '../editor.js';
import { rangeTotal, sheetTotal, lastTotal } from '../engine.js';
import { el, openMenu, copy } from '../menu.js';
import { speak } from './answer.js';
import { app, $, KINDS } from './state.js';
import * as store from '../store.js';
import { settings } from '../store.js';

export function showTotal() {
  if (!app.view) return;
  const { results } = app.view.state.field(answers),
    box = $('total'),
    rows = chosen(app.view.state),
    some = rows.length > 1;
  const kind = settings.total in KINDS ? settings.total : 'total';
  const opts = { rates: context.rates, format: look() };
  const text = some
      ? rangeTotal(
          results,
          rows.map((n) => n - 1),
          kind,
          opts,
        )
      : settings.total !== 'hidden'
        ? sheetTotal(results, kind, opts)
        : null,
    last = !some && settings.total !== 'hidden' && text === null && lastTotal(results, kind, opts);
  box.hidden = text === null && !last;
  if (last) box.replaceChildren(el('span', {}, `${KINDS[kind]} of last ${last.lines} lines`), el('b', {}, last.text));
  else if (text !== null) box.replaceChildren(el('span', {}, some ? `${KINDS[kind]} of selection` : KINDS[kind]), el('b', {}, text));
}
$('total').onclick = () =>
  openMenu($('total'), [
    ...Object.entries(KINDS).map(([k, l]) => ({
      label: l,
      on: settings.total === k,
      run: () => {
        store.setSetting('total', k);
        showTotal();
      },
    })),
    '-',
    { label: 'Copy', run: () => copy($('total').querySelector('b').textContent) },
    'speechSynthesis' in window && { label: 'Speak', run: () => speak($('total').querySelector('b').textContent) },
    {
      label: 'Hide',
      run: () => {
        store.setSetting('total', 'hidden');
        showTotal();
      },
    },
  ]);
$('total').onmousedown = (e) => e.preventDefault();
