// Q3 2027 is the one meant to stay blank, rather than be read as 2027.
// Every rule in the engine's lists carries an example. Each one must still use its rule, and give an answer or say why not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../src/engine.js';
import { watch } from '../src/engine/rules.js';
import { DATES } from '../src/engine/datewords.js';
import { TYPED, ASKED, MARKS, SUMS } from '../src/engine/notation.js';
import { PATTERNS } from '../src/engine/phrases.js';
import { PLAIN_WORDS } from '../src/engine/words.js';

const rates = { USD: 1, EUR: 0.9, GBP: 0.78 };
const opts = { now: new Date('2026-12-26T15:00:00Z'), zone: 'America/New_York', rates, past: () => rates };

for (const [list, rules] of Object.entries({ TYPED, PLAIN_WORDS, ASKED, MARKS, DATES, SUMS, PATTERNS })) {
  test(`examples in ${list}`, () => {
    for (const rule of rules) {
      const used = new Set();
      watch.used = (r) => used.add(r);
      const answer = calculate(rule[0], opts).results.at(-1);
      watch.used = null;
      assert.ok(used.has(rule), `"${rule[0]}" no longer uses ${rule[1]}`);
      if (rule[0] !== 'Q3 2027') assert.ok(answer.text || answer.error, `"${rule[0]}" has no answer`);
    }
  });
}
