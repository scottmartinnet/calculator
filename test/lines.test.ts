import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, type ChangeSpec } from '@codemirror/state';
import { history, undo } from '@codemirror/commands';
import { metaField, metaUndo, initialMeta, moveLines, regroup, scrubbed, numberAt, type Meta } from '../src/lines.ts';
import { rewrite } from '../src/numbers.ts';

const make = (doc: string, meta: Meta, at = 0) =>
  EditorState.create({ doc, selection: { anchor: at }, extensions: [initialMeta.of(meta), metaField, metaUndo, history()] });
const ids = (s: EditorState) => s.field(metaField).map((m) => m?.id ?? 0);

test('line extras follow their line through edits', () => {
  const s = make('a\nbb\nc', [null, { id: 7 }, null]);
  const after = (changes: ChangeSpec) => ids(s.update({ changes }).state);
  assert.deepEqual(after({ from: 0, insert: 'x\n' }), [0, 0, 7, 0]);
  assert.deepEqual(after({ from: 2, insert: '\n' }), [0, 0, 7, 0]);
  assert.deepEqual(after({ from: 4, insert: '\n' }), [0, 7, 0, 0]);
  assert.deepEqual(after({ from: 3, insert: '\n' }), [0, 7, 0, 0]);
  assert.deepEqual(after({ from: 2, to: 4, insert: 'z' }), [0, 7, 0]);
  assert.deepEqual(after({ from: 2, to: 5 }), [0, 0]);
  assert.deepEqual(after({ from: 0, to: 2 }), [7, 0]);
});
test('undo brings back a deleted line with its extras', () => {
  let s = make('a\nbb\nc', [null, { id: 7 }, null]);
  s = s.update({ changes: { from: 2, to: 5 } }).state;
  undo({
    state: s,
    dispatch: (t) => {
      s = t.state;
    },
  });
  assert.equal(s.doc.toString(), 'a\nbb\nc');
  assert.deepEqual(ids(s), [0, 7, 0]);
});
test('moving a line carries its extras', () => {
  let s = make('a\nbb\nc', [null, { id: 7 }, null], 3);
  s = s.update(moveLines(s, 1)!).state;
  assert.equal(s.doc.toString(), 'a\nc\nbb');
  assert.deepEqual(ids(s), [0, 0, 7]);
  assert.equal(s.selection.main.head, 5);
  assert.equal(moveLines(s, 1), null);
  s = s.update(moveLines(s, -1)!).state;
  assert.equal(s.doc.toString(), 'a\nbb\nc');
  assert.deepEqual(ids(s), [0, 7, 0]);
});
test('thousands separators', () => {
  const go = (t: string, before = '') => {
    const c = t.indexOf('|'),
      s = t.replace('|', ''),
      e = regroup(s, c, before);
    if (!e) return null;
    const out = s.slice(0, e.from) + e.insert + s.slice(e.to);
    return out.slice(0, e.caret) + '|' + out.slice(e.caret);
  };
  assert.equal(go('10000|', '1000'), '10,000|');
  assert.equal(go('1,2345|', '1,234'), '12,345|');
  assert.equal(go('1,00|', '1,000'), '100|');
  assert.equal(go('15|0,000', '10,000'), null);
  assert.equal(go('125|,000', '12,000'), null);
  assert.equal(go('1254|,000', '125,000'), '1,254|,000');
  for (const t of ['2026|', 'max(1,2|', '1,2|', '0.12345|', 'room12345|', '0|'])
    assert.equal(go(t, t.replace('|', '').slice(0, -1)), null, t);
});
test('dragging a number', () => {
  assert.equal(scrubbed('2,000', 3), '2,300');
  assert.equal(scrubbed('45', -2), '43');
  assert.equal(scrubbed('3.50', 1), '3.51');
  assert.equal(scrubbed('5', -9), '0');
  assert.equal(scrubbed('9900', 2), '10,100');
  assert.equal(numberAt('rent $2,000', 8)?.text, '2,000');
  assert.equal(numberAt('⟦12⟧ + 5', 2), null);
});
test('separators of other regions', () => {
  assert.deepEqual(regroup('12345', 5, '1234', 'west'), { from: 0, to: 5, insert: '12.345', caret: 6 });
  assert.equal(regroup('3,14159', 7, '3,1415', 'west'), null);
  assert.equal(regroup('5 12345', 7, '5 1234', 'east')?.insert, '12\u00a0345');
  assert.equal(scrubbed('2.000', 3, 'west'), '2.300');
  assert.equal(numberAt('rent $2.000,50', 8, 'west')?.text, '2.000,50');
});
test('a sheet can go to another region and back', () => {
  const us = 'rent = $1,234.56\nmax(1,2.5)\n1, 2 and 3\n3.12.2026\n⟦12⟧ × 1.5 // about 2,000.25\n10:30 to 11:45\n0.5% of 12,000';
  for (const r of ['west', 'east'] as const)
    assert.equal(
      rewrite(rewrite(us, 'us', r), r, 'us').replace(/(\d{4,})/g, (n) => (/^(2026)$/.test(n) ? n : Number(n).toLocaleString('en-US'))),
      us.replace('max(1,2.5)', 'max(1; 2.5)'),
      r,
    );
  assert.equal(rewrite('$1,234.56 max(1,2.5)', undefined, 'west'), '$1.234,56 max(1; 2,5)');
});

test('signs are tidied as they are typed', async () => {
  const { tidyTyped } = await import('../src/lines.ts');
  const type = (keys: string, start = '') =>
    [...keys].reduce((s, ch) => {
      const t = tidyTyped(s, '', ch);
      return t ? s.slice(0, s.length - t.back) + t.insert : s + ch;
    }, start);
  for (const [keys, want] of [
    ['1+1', '1 + 1'],
    ['3*3', '3 × 3'],
    ['1 + 1', '1 + 1'],
    ['3 * 3', '3 × 3'],
    ['2**3', '2^3'],
    ['rent+5', 'rent + 5'],
    ['a += 3', 'a += 3'],
    ['a+=3', 'a += 3'],
    ['$50-20%', '$50 - 20%'],
    ['1e+5', '1e+5'],
    ['2026-12-25', '2026-12-25'],
    ['12-25-2026', '12-25-2026'],
    ['check-in $5', 'check-in $5'],
    ['5*-3', '5 × -3'],
    ['// a+b', '// a+b'],
    ['# a+b', '# a+b'],
    ['1/2', '1/2'],
    ['"a+b"', '"a+b"'],
    ['+5', '+5'],
    ['-5', '-5'],
    ['10^-3', '10^-3'],
  ])
    assert.equal(type(keys), want, keys);
  assert.deepEqual(tidyTyped('(3', ')', '+'), { back: 0, insert: ' + ' });
  assert.deepEqual(tidyTyped('3', ' 4', '+'), { back: 0, insert: ' +' });
});
test('a finished line has its minus signs spaced', async () => {
  const { tidyDashes, asBullet } = await import('../src/lines.ts');
  assert.deepEqual(
    ['⟦4⟧ × Eggs $4', '× Milk $3', '⟦4⟧ × rent $4', '⟦4⟧ × 3', '⟦4⟧ × $3', '5 × Milk $3'].map((t) => asBullet(t, ['rent'])),
    ['* Eggs $4', '* Milk $3', null, null, null, null],
  );
  for (const [a, b] of [
    ['5-3', '5 - 3'],
    ['rent-200', 'rent - 200'],
    ['$5-rent', '$5 - rent'],
    ['rent-food', 'rent - food'],
    ['12-25-2026', '12-25-2026'],
    ['2026-12-25', '2026-12-25'],
    ['9-5pm', '9-5pm'],
    ['9:30-11:00', '9:30-11:00'],
    ['5-3 // 4-1', '5-3 // 4-1'],
    ['Room 5-10: $20', 'Room 5-10: $20'],
    ['check-in', 'check-in'],
    ['x = 100-20', 'x = 100 - 20'],
    ['1-800-555', '1-800-555'],
    ['A4-5', 'A4-5'],
  ])
    assert.equal(tidyDashes(a, ['rent', 'food']), b);
});
test('a shared name is changed in the sheets that use it', async () => {
  const { renameIn } = await import('../src/lines.ts');
  const to = (t: string, d?: boolean) => renameIn(t, [['tax', 'vat']], d);
  assert.equal(to('$5 + tax\nTAX × 2 // tax\n# tax\ntaxi'), '$5 + vat\nvat × 2 // tax\n# tax\ntaxi');
  assert.equal(to('$5 + tax\ntax = tax + 1%\ntax'), '$5 + vat\ntax = vat + 1%\ntax');
  assert.equal(to('tax = 5%\ntax\n---\ntax', true), 'tax = 5%\ntax\n---\nvat');
  assert.equal(to('vat = 5%\ntax'), 'vat = 5%\ntax');
  assert.equal(
    renameIn('3 boxes + 1 box', [
      ['box', 'crate'],
      ['boxes', 'crates'],
    ]),
    '3 crates + 1 crate',
  );
});
test('duplicated lines keep their format but not their links, and undo in one step', async () => {
  const { duplicateLines } = await import('../src/lines.ts');
  const s = make('a\nb\nc', [null, { id: 4, dp: 2 }, { id: 5 }]),
    t = s.update(duplicateLines(s, 2, 2)).state;
  assert.equal(t.doc.toString(), 'a\nb\nb\nc');
  assert.deepEqual(t.field(metaField), [null, { id: 4, dp: 2 }, { dp: 2 }, { id: 5 }]);
  assert.equal(s.update(duplicateLines(s, 1, 2)).state.doc.toString(), 'a\nb\na\nb\nc');
  let u = t;
  undo({
    state: t,
    dispatch: (tr) => {
      u = tr.state;
    },
  });
  assert.equal(u.doc.toString(), 'a\nb\nc');
  assert.deepEqual(u.field(metaField), [null, { id: 4, dp: 2 }, { id: 5 }]);
});
test('a tag is renamed throughout its sheet', async () => {
  const { renameTag, tagName, tagsIn } = await import('../src/lines.ts');
  const s = make('$5 #food\n# food\n$6 #Food #foodie // #food\ntotal of #food', []);
  assert.equal(
    s.update({ changes: renameTag(s.doc, 'food', 'meals') }).state.doc.toString(),
    '$5 #meals\n# food\n$6 #meals #foodie // #food\ntotal of #meals',
  );
  assert.deepEqual([' #eating out ', '5x', '# a', 'a!'].map(tagName), ['eating-out', '', 'a', '']);
  assert.deepEqual(tagsIn('$6 #a #b #a // #c'), ['a', 'b']);
});

test('each kind of typing help on its own', async () => {
  const { tidyTyped } = await import('../src/lines.ts');
  assert.deepEqual(tidyTyped('5', '', '*', { spaces: false }), { back: 0, insert: '×' });
  assert.deepEqual(tidyTyped('5', '', '*', { times: false }), { back: 0, insert: ' * ' });
  assert.equal(tidyTyped('5', '', '+', { spaces: false }), null);
  assert.equal(tidyTyped('5 * ', '', '*', { times: false }), null);
});
