// How it works, the reference, and the about screen.
import { version } from '../../package.json';
import { rules } from '../editor.ts';
import { calculate } from '../engine.ts';
import { el } from '../menu.ts';
import { rewrite } from '../numbers.ts';
import { EXAMPLES } from '../reference.ts';
import { unitList } from '../units.ts';
import { dialog } from './dialogs.ts';
import { touch, ALT, MOD, app } from './state.ts';
import { settings } from '../store.ts';

export function showHelp() {
  const line = (a: string, b: string) => el('div', {}, el('dt', {}, a), el('dd', {}, b));
  const d = dialog(
    el('h2', {}, 'How it works'),
    el(
      'dl',
      { class: 'scroll' },
      line('rent = $2,000', 'names a value for lines below'),
      line('+ 5%', 'at the start of a line, carries on from the answer above'),
      line('total', 'adds up the lines above'),
      line('line3 + 5', 'uses the answer of line 3'),
      line('trip cost =', 'with nothing after it, names the total of the lines above'),
      line('1 box = 12 kg', 'makes a new unit; or: widget = new unit'),
      line('$12 lunch #food', 'tags a line; then: total of #food'),
      line('# Trip', 'starts a new section'),
      line('// note', 'is ignored'),
      line('"room 12" $80', 'ignores what is in quotation marks; select text and type " to add them'),
      ...(touch
        ? [
            line('Tap an answer', 'uses it on a later line, or copies it'),
            line('Hold an answer', 'format, highlight, move'),
            line('Tap a linked answer', 'shows its line, or unlinks it'),
            line('Tap a name', 'shows its value'),
            line('Tap below the last line', 'adds a total'),
            line('Swipe below the last line', 'letters or number pad'),
            line('Hold +', 'starts a sheet from a heading, or copies this one'),
            line('Hold ☰', 'previous or next sheet'),
            line('Hold a currency', 'pins it to the front of the row'),
            line('Hold a dotted key', 'slide to a symbol and let go'),
            line('Top right key', 'changes the row above the digits'),
            line('Hold 9', 'arrow keys'),
            line('Hold delete', 'slide left to clear the line'),
          ]
        : [
            line('Click an answer', 'uses it on a later line, or copies it'),
            line('Drag an answer', 'puts it anywhere on a later line'),
            line('Right-click an answer', 'format, highlight, move'),
            line('Right-click a number', 'a slider to change it'),
            line('Right-click a linked answer', 'shows its line, or unlinks it'),
            line(`${ALT}drag a number`, 'changes it and everything below'),
            line('Tab', 'completes a name'),
            line(`${MOD}\\`, 'inserts the answer above'),
            line(
              `${MOD === '⌘' ? '⌘' : 'Ctrl+'}click a line`,
              'selects several, for a total or to copy; add Shift for all the lines between',
            ),
            line(`${MOD === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'}V`, 'pastes answers as plain text'),
            line(`${ALT}↑ ${ALT}↓`, 'moves a line'),
            line(`${MOD}D`, 'duplicates a line'),
            line(`${MOD}Enter`, 'adds a total below'),
            line(`${MOD === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'}Enter`, 'new sheet'),
            line(`${MOD === '⌘' ? '⌥⌘' : 'Ctrl+Alt+'}↑ ↓`, 'previous or next sheet'),
            line(`${MOD === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'}F`, 'searches all sheets'),
            line(MOD === '⌘' ? '⌃⌘⌫' : 'Ctrl+Shift+Backspace', 'moves this sheet to the trash'),
            line(`${MOD}F`, 'finds in this sheet'),
            line(`${MOD === '⌘' ? '⌘' : 'Ctrl+'}click a sheet`, 'selects several; Shift+click for a run of them'),
          ]),
    ),
    el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'primary', autofocus: true, onclick: () => d.close() }, 'Done')),
  );
  d.classList.add('tall');
}

// Everything that can be typed, with a search. Tapping an example puts it on a new line of the sheet.
export function showReference() {
  const list = el('div', { class: 'ref' }),
    box = el('input', { type: 'search', placeholder: 'Search units and calculations', 'aria-label': 'Search units and calculations' });
  interface Row {
    q?: string; // an example, with its answer
    a?: string;
    n?: string; // or a unit, with its symbol
    sym?: string;
  }
  interface Group {
    name: string;
    rows: Row[];
  }
  const locked = app.view.state.readOnly,
    answer = (q: string) => calculate(q, rules()).results[0].text ?? '';
  const groups: Group[] = [
    ...EXAMPLES.map(([name, qs]) => ({ name, rows: qs.map((q) => ({ q: rewrite(q, 'us', settings.region), a: answer(q) })) })),
    ...unitList().map(({ kind, units }) => ({ name: kind, rows: units.map(([n, sym]) => ({ n, sym })) })),
  ];
  const insert = (q: string) => {
    d.close();
    const { doc, selection } = app.view.state,
      line = doc.lineAt(selection.main.head),
      empty = !line.text.trim();
    app.view.dispatch({
      changes: { from: empty ? line.from : line.to, to: line.to, insert: empty ? q : `\n${q}` },
      selection: { anchor: (empty ? line.from : line.to + 1) + q.length },
      userEvent: 'input',
      scrollIntoView: true,
    });
    app.view.focus();
  };
  const row = ({ q, a, n, sym }: Row) =>
    q
      ? el('button', { type: 'button', disabled: locked, onclick: () => insert(q) }, el('span', {}, q), el('b', {}, a))
      : el('div', {}, el('span', {}, n), el('b', {}, sym));
  const draw = () => {
    const words = box.value.trim().toLowerCase().split(/\s+/).filter(Boolean),
      hit = (r: Row, g: Group) => words.every((w) => `${g.name} ${r.q || `${r.n} ${r.sym}`}`.toLowerCase().includes(w));
    const found = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => hit(r, g)) })).filter((g) => g.rows.length);
    list.replaceChildren(
      ...found.map((g) => el('details', { open: words.length > 0 }, el('summary', {}, el('span', {}, g.name)), ...g.rows.map(row))),
      found.length ? '' : el('p', { class: 'empty' }, 'Nothing matches'),
    );
  };
  box.oninput = draw;
  draw();
  const d = dialog(
    el('h2', {}, 'Reference'),
    box,
    list,
    el('div', { class: 'buttons' }, el('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')),
  );
  d.classList.add('tall');
}

export function showAbout() {
  const d = dialog(
    el('img', { src: '/app-icon.svg', alt: '', width: 72, height: 72 }),
    el('h2', {}, 'Calculator'),
    el('small', {}, `Version ${version}`),
    el('p', {}, 'A notepad that does the math. Your sheets stay in this browser.'),
    el('a', { href: 'https://github.com/scottmartinnet/calculator', target: '_blank', rel: 'noopener' }, 'Source code on GitHub'),
    el('small', {}, '© 2026 Scott Martin · MIT License'),
    el('div', { class: 'buttons' }, el('button', { type: 'button', autofocus: true, class: 'primary', onclick: () => d.close() }, 'Done')),
  );
  d.classList.add('about');
}
