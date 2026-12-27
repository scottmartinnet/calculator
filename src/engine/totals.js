// Adding up lines.
import { units } from '../units.js';
import { times, plus } from './arithmetic.js';
import { FUNCS } from './functions.js';
import { fail, isTime, num, CalcError } from './values.js';
import { format } from './write.js';

export function addUp(vals, cx) {
  if (!vals.length) fail();
  // $95/hour among hours is what they cost, not one more of them
  const price = (v) => v.t === 'num' && v.u.length === 2 && v.u[0][0].cur && v.u[1][1] === -1,
    amount = (v) => v.t === 'num' && v.u.length === 1 && !v.u[0][0].cur;
  if (vals.some(price) && vals.some(amount) && vals.every((v) => price(v) || amount(v) || v.t === 'pct'))
    vals = vals.filter((v) => !price(v));
  // 2h 30m and then 45m on its own: minutes
  if (vals.some((v) => isTime(v)))
    vals = vals.map((v) =>
      v.t === 'num' && v.u.length === 1 && v.u[0][1] === 1 && v.u[0][0] === units.m ? num(v.n, [[units.min, 1]]) : v,
    );
  if (vals.some((v) => v.u?.some(([u]) => u.cur))) vals = vals.filter((v) => !v.title); // "Invoice 2" is a title, not 2
  vals = vals.map((v) => (v.off ? { ...times(v, num(1), -1, cx), n: -Math.abs(v.n), off: undefined } : v));
  const flat = vals.filter((v) => v.t !== 'pct');
  let pcts = vals.filter((v) => v.t === 'pct');
  if (!flat.length) return pcts.reduce((a, b) => plus(a, b, 1, cx));
  pcts = pcts.filter((v) => !v.found); // "tax 8%" applies to the rest; "30 is what % of 90" is only an answer
  // What is taken off comes first; tax and tip are then each worked out on the same amount.
  const net = pcts
      .filter((v) => v.n < 0)
      .reduce(
        (a, b) => plus(a, b, 1, cx),
        flat.reduce((a, b) => plus(a, b, 1, cx)),
      ),
    added = pcts.filter((v) => v.n >= 0);
  return added.length
    ? plus(
        net,
        added.reduce((a, b) => ({ ...a, n: a.n + b.n })),
        1,
        cx,
      )
    : net;
}
export const avg = (vals, cx) => times(addUp(vals, cx), num(vals.length), -1, cx);

// One figure for a set of answers; null when they don't belong together.
export function summarize(values, kind, opts = {}) {
  const cx = { rates: opts.rates, now: Date.now() };
  try {
    if (kind === 'count') return String(values.length);
    const v = kind === 'average' ? avg(values, cx) : kind === 'median' ? FUNCS.median({ t: 'list', items: values }, cx) : addUp(values, cx);
    return format(v, cx, opts.format);
  } catch (e) {
    if (e instanceof CalcError) return null;
    throw e;
  }
}
// The running total: every line, also one that a later line uses, as in a total under them all. What went into a total counts once.
export function sheetTotal(results, kind, opts) {
  const lines = results.filter((r) => r.kind === 'value' && !r.used);
  const pick =
    kind === 'total'
      ? results.filter((r) => (r.kind === 'total' ? !r.used && !r.aside : r.kind === 'value' && !r.used && !r.aside && !r.summed))
      : lines;
  return results.filter((r) => r.value).length > 1 && pick.length
    ? summarize(
        pick.map((r) => r.value),
        kind,
        opts,
      )
    : null;
}
// When the lines don't belong together: the last ones that do, as { text, lines }.
export function lastTotal(results, kind, opts) {
  const all = results
    .filter((r) =>
      kind === 'total' && r.kind === 'total'
        ? !r.used && !r.aside
        : r.kind === 'value' && !r.used && !(kind === 'total' && r.aside) && !(kind === 'total' && r.summed),
    )
    .map((r) => r.value);
  let fits = 1,
    not = all.length; // halving in on it: a long sheet is not added up once per line
  while (not - fits > 1) {
    const n = (fits + not) >> 1;
    if (summarize(all.slice(-n), kind, opts) === null) not = n;
    else fits = n;
  }
  return all.length > 2 && fits > 1 ? { text: summarize(all.slice(-fits), kind, opts), lines: fits } : null;
}
// The same for chosen lines, where a total counts only if the lines it adds up were not chosen too.
export function rangeTotal(results, rows, kind, opts) {
  const chosen = new Set(rows),
    pick = results.filter((r, i) => chosen.has(i) && r.value && !r.sums?.some((k) => chosen.has(k)));
  return pick.length > 1 || (pick.length && chosen.size > 1)
    ? summarize(
        pick.map((r) => r.value),
        kind,
        opts,
      )
    : null;
}

/* What "total" means at some line of a sheet.
   items  { v, row }              the lines since the last total
   last   { v, row, vals, open }  the last total; open are the rows it only looked at
   subs   [last, …]               the subtotals no total has taken in yet */
export class Totals {
  items = [];
  last = null;
  subs = [];
  clear() {
    this.items = [];
    this.subs = [];
    this.last = null;
  }
  // Discounts, taxes and shares under a total change that total.
  adjusts() {
    const changes = (v) => (v.t === 'pct' ? !v.found : v.off || v.ofPart || (v.t === 'num' && v.n < 0 && !v.ofSum));
    return !!this.last && this.items.length > 0 && this.items.every(({ v }) => changes(v));
  }
  // What a total adds up: "total" takes in the subtotals above it, "subtotal" does not.
  pool(word) {
    const from = !/^sub/i.test(word) && this.subs.length ? this.subs : this.adjusts() ? [this.last] : [];
    const seen = this.items.filter(({ v }) => v.ofSum !== 'view'); // budget - total only looks at the lines above
    return {
      vals: [...from, ...(seen.length ? seen : this.items)].map((x) => x.v),
      rows: [...from, ...this.items].map((x) => x.row),
      from,
    };
  }
  // The amounts behind "total" inside a sum; none when it means the last total.
  // After a total line it is that line: savings - total. Before one, it is everything above but the amount it is taken from.
  within(takenFrom) {
    if (!this.last && takenFrom !== null && this.items.length > 1) {
      const k = this.items.findIndex((x) => x.name === takenFrom);
      if (k >= 0) return this.items.filter((_, i) => i !== k).map((x) => x.v);
    }
    if (!this.last || this.adjusts()) return this.pool('total').vals;
    return this.subs.length > 1 ? this.subs.map((x) => x.v) : [];
  }
  // A line that adds to the one above, or takes from it, takes its place.
  replace(row) {
    if (this.items.at(-1)?.row === row) this.items.pop();
    if (this.subs.at(-1)?.row === row) this.subs.pop();
  }
}
