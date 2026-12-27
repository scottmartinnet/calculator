// The running total in the corner.
import { answers, chosen, context, look } from '../editor.ts';
import { rangeTotal, sheetTotal, lastTotal, type Kind } from '../engine.ts';
import { el, openMenu, copy } from '../menu.ts';
import { speak } from './answer.ts';
import { app, $, KINDS, totalKind } from './state.ts';
import * as store from '../store.ts';
import { settings } from '../store.ts';

export function showTotal() {
  if (!app.view) return;
  const { results } = app.view.state.field(answers),
    box = $('total'),
    rows = chosen(app.view.state),
    some = rows.length > 1;
  const kind = totalKind();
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
const shown = () => $('total').querySelector('b')?.textContent ?? '';
$('total').onclick = () =>
  openMenu($('total'), [
    ...(Object.entries(KINDS) as [Kind, string][]).map(([k, l]) => ({
      label: l,
      on: settings.total === k,
      run: () => {
        store.setSetting('total', k);
        showTotal();
      },
    })),
    '-',
    { label: 'Copy', run: () => copy(shown()) },
    'speechSynthesis' in window && { label: 'Speak', run: () => speak(shown()) },
    {
      label: 'Hide',
      run: () => {
        store.setSetting('total', 'hidden');
        showTotal();
      },
    },
  ]);
$('total').onmousedown = (e) => e.preventDefault();
