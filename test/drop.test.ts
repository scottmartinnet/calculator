import test from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { dropAt } from '../src/editor.ts';

test('a dropped answer lands between words, below its own line', () => {
  const s = EditorState.create({ doc: '$5\n12,500 + rent\n' }),
    at = (p: number) => dropAt(s, 1, 3 + p)!.from - 3;
  assert.deepEqual([0, 2, 4, 6, 7, 8, 9, 10, 12, 13].map(at), [0, 0, 6, 6, 7, 8, 9, 9, 13, 13]);
  assert.equal(dropAt(s, 1, 1), null);
  assert.equal(dropAt(s, 2, 5), null);
  assert.deepEqual(dropAt(s, 1, s.doc.length), { from: s.doc.length, to: s.doc.length });
});
