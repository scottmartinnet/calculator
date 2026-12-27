import { toUS } from '../numbers.js';
import { units } from '../units.js';
import { zoneOffset } from '../zones.js';
import { findUnit, key, defineUnit } from './amounts.js';
import { times, plus } from './arithmetic.js';
import { custom, configure } from './context.js';
import { DAYS, MON } from './dates.js';
import { FUNCS } from './functions.js';
import { TAX } from './phrases.js';
import { esc, hold } from './placeholders.js';
import { evaluate } from './read.js';
import { num, isMoney, CalcError, fail, isTime } from './values.js';
import { format, toLocal, cents } from './write.js';

const DANGLING = /(?:\s*[-+*/×÷−^(=<>]|\s+(?:to|in|into|of|on|off|as|at|for|after|before|over|until|till|through|and|or|per|is|plus|minus|times|from|by|than|between))+\s*$/i;
function finished(s) {
  s = s.replace(/(?:\s*\))+\s*$/, (r, at) => (DANGLING.test(s.slice(0, at)) || /\(\s*$/.test(s.slice(0, at)) ? '' : r));          // brackets close themselves: (3 +)
  s = s.replace(DANGLING, '');
  const open = (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length;
  return s.trim() && open > 0 ? s + ')'.repeat(open) : s;
}
// The amount at the end of an entry with other numbers in it: "3 beers $24", "12/25 $45", "Apt 4 rent $900". "3 x Soda $1.99" is three of them.
const LISTNO = /^\d{1,3}[.)] (?=[^\d]*\p{L}|[$€£¥₹]? ?\d[\d,.]*$)/u, SLASHED = '\\d{1,2}/\\d{1,2}(?:/(?:\\d\\d){1,2})?';
const ASKS = /\b(?:what|is|as|than|from|between|until|since|of|off|on|per|if|then|sum|average|total|times|plus|minus|less|percent|and|or|over|after|before|at|by|in|to|each|with)\b/i;
function entry(body, cx) {
  const s = body.trim().replace(/\s+/g, ' ');
  if (LISTNO.test(s)) return evaluateLine(s.replace(LISTNO, ''), cx);
  const date = new RegExp(`^${SLASHED}[ :,-]+(?=\\p{L}|[$€£¥₹])`, 'u').exec(s);
  if (date) return evaluateLine(s.slice(date[0].length), cx);
  const day = new RegExp(`^(?:${DAYS.join('|')}|(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)|${MON} \\d{1,2}(?:st|nd|rd|th)?)(?:,? (?:19|20)\\d\\d)?(?: ?[-–—:] (?=[$€£¥₹]? ?\\d|\\p{L})|, (?=[$€£¥₹]? ?\\d))`, 'iu').exec(s);          // Dec 1 - 45 miles
  if (day) return evaluateLine(s.slice(day[0].length), cx);
  const price = /^([$€£¥₹] ?\d[\d,.]*) for (?:an? |\d[\d,.]* ?)[\p{L} -]+$/u.exec(s);          // $4.99 for 12 oz
  if (price && !/ each$/i.test(s)) return evaluate(price[1], cx);
  const m = /^([^$€£¥₹+*/×÷=%^()⟦\uE000]*[^$€£¥₹+*/×÷=%^()⟦\uE000\s-]) ([$€£¥₹] ?\d[\d,.]*[kKmM]?(?: ?(?:\/|per) ?\p{L}+)?|\d[\d,.]* ?(?:\p{L}+|°\p{L}))$/u.exec(s);
  if (!m || !/\p{L}/u.test(m[1]) || !/\d/.test(m[1]) || ASKS.test(m[1]) || /\d$/.test(m[1]) && !/\p{L}+ #?\d+$/u.test(m[1])) return null;
  const words = m[1].toLowerCase(), money = /^[$€£¥₹]/.test(m[2]);
  if (Object.keys(cx.vars).some((n) => new RegExp(`(?<![\\p{L}\\p{N}_])${esc(n)}(?![\\p{L}\\p{N}_])`, 'u').test(words))) return null;
  if (!money && [...words.matchAll(/\d ?(\p{L}+)/gu)].some((w) => findUnit(w[1]))) return null;
  const v = evaluate(m[2], cx), n = /^(\d+)(?: x (?=\S)| ?x (?=\p{L}))/iu.exec(m[1]);
  // 2 lbs chicken $4.99/lb
  if (money && v.u.length === 2 && v.u[1][1] === -1) for (const [, q, w] of words.matchAll(/(?<![\d.])(\d[\d,.]*) ?(\p{L}+)/gu)) { const us = findUnit(w); if (us?.length === 1 && key(us[0][0].dim) === key(v.u[1][0].dim)) return times(num(+q.replace(/,/g, ''), us), v, 1, cx); }
  if (!isMoney(v) && !(v.t === 'num' && v.u.length)) return null;
  return n ? times(v, num(+n[1]), 1, cx) : v;
}
function evaluateLine(body, cx) {
  try { return evaluate(body, cx); } catch (e) {
    if (!(e instanceof CalcError) || e.message) throw e;
    // $12 for lunch and $4 for coffee: amounts of money joined by "and" are added
    const list = body.split(/\s+and\s+|,\s+(?:and\s+)?/i);
    if (list.length > 1 && !/\b(?:back|got|refund\w*|returned|discount|coupon|off|change|owes?|was|now|from|sold|earned)\b/i.test(body)) try { const all = list.map((x) => evaluate(x, cx)); if (all.every((v) => isMoney(v) && v.u.length === 1)) return all.reduce((a, b) => plus(a, b, 1, cx)); } catch (x) { if (!(x instanceof CalcError)) throw x; }
    const last = entry(body, cx);
    if (last) return last;
    const rest = finished(body);
    if (rest === body || !rest.trim()) throw e;
    return evaluate(rest, cx);
  }
}
export const NAMED = /^\s*((?:\d+(?:st|nd|rd|th) |(?:19|20)\d\d )?\p{L}(?:[\p{L}\p{N}_ '’&-]|(?<=\p{L})\/(?=\p{L}[^=/]*=\s*[^\s=])|(?<=[\p{L} ])%|(?<= )\([\p{L} ]+\))*?)\s*([-+*/×÷])?=(?!=)/u;          // also what the editor takes for a name
const NAME = new RegExp(NAMED.source + '\\s*(.*)$', 'u');
const LABEL = /^((?:[^:]*[\p{L})"][^:]*)):(?:\s+|$)(.*)$/u;
function addUp(vals, cx) {
  if (!vals.length) fail();
  // $95/hour among hours is what they cost, not one more of them
  const price = (v) => v.t === 'num' && v.u.length === 2 && v.u[0][0].cur && v.u[1][1] === -1, amount = (v) => v.t === 'num' && v.u.length === 1 && !v.u[0][0].cur;
  if (vals.some(price) && vals.some(amount) && vals.every((v) => price(v) || amount(v) || v.t === 'pct')) vals = vals.filter((v) => !price(v));
  // 2h 30m and then 45m on its own: minutes
  if (vals.some((v) => isTime(v))) vals = vals.map((v) => (v.t === 'num' && v.u.length === 1 && v.u[0][1] === 1 && v.u[0][0] === units.m ? num(v.n, [[units.min, 1]]) : v));
  if (vals.some((v) => v.u?.some(([u]) => u.cur))) vals = vals.filter((v) => !v.title);          // "Invoice 2" is a title, not 2
  vals = vals.map((v) => (v.off ? { ...times(v, num(1), -1, cx), n: -Math.abs(v.n), off: undefined } : v));
  const flat = vals.filter((v) => v.t !== 'pct');
  let pcts = vals.filter((v) => v.t === 'pct');
  if (!flat.length) return pcts.reduce((a, b) => plus(a, b, 1, cx));
  pcts = pcts.filter((v) => !v.found);            // "tax 8%" applies to the rest; "30 is what % of 90" is only an answer
  // What is taken off comes first; tax and tip are then each worked out on the same amount.
  const net = pcts.filter((v) => v.n < 0).reduce((a, b) => plus(a, b, 1, cx), flat.reduce((a, b) => plus(a, b, 1, cx))), added = pcts.filter((v) => v.n >= 0);
  return added.length ? plus(net, added.reduce((a, b) => ({ ...a, n: a.n + b.n })), 1, cx) : net;
}
const avg = (vals, cx) => times(addUp(vals, cx), num(vals.length), -1, cx);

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
// The running total: every line once, whether it stands alone, went into a total, or was used by a later line.
export function sheetTotal(results, kind, opts) {
  const lines = results.filter((r) => r.kind === 'value' && !r.used);
  const pick = kind === 'total' ? results.filter((r) => r.kind === 'total' ? !r.used && !r.aside : r.kind === 'value' && !r.used && !r.aside && !r.summed) : lines;
  return results.filter((r) => r.value).length > 1 && pick.length ? summarize(pick.map((r) => r.value), kind, opts) : null;
}
// When the lines don't belong together: the last ones that do, as { text, lines }.
export function lastTotal(results, kind, opts) {
  const all = results.filter((r) => (kind === 'total' && r.kind === 'total' ? !r.used && !r.aside : r.kind === 'value' && !r.used && !(kind === 'total' && r.aside) && !(kind === 'total' && r.summed))).map((r) => r.value);
  let fits = 1, not = all.length;                 // halving in on it: a long sheet is not added up once per line
  while (not - fits > 1) { const n = (fits + not) >> 1; if (summarize(all.slice(-n), kind, opts) === null) not = n; else fits = n; }
  return all.length > 2 && fits > 1 ? { text: summarize(all.slice(-fits), kind, opts), lines: fits } : null;
}
// The same for chosen lines, where a total counts only if the lines it adds up were not chosen too.
export function rangeTotal(results, rows, kind, opts) {
  const chosen = new Set(rows), pick = results.filter((r, i) => chosen.has(i) && r.value && !r.sums?.some((k) => chosen.has(k)));
  return pick.length > 1 || (pick.length && chosen.size > 1) ? summarize(pick.map((r) => r.value), kind, opts) : null;
}
// Where a line mentions others by number, as in line3 + 5. Not in a label, a note or a quotation, or where line3 is a value's own name.
export function lineRefs(text, names) {
  const skip = LABEL.exec(text), from = skip ? text.length - skip[2].length : 0, end = /(^|\s)\/\/.*$/.exec(text)?.index ?? text.length;
  if (/^\s*#{1,6}\s/.test(text)) return [];
  return [...text.matchAll(/"[^"]*"|(?<![\p{L}\p{N}_#])line(\d+)(?![\p{L}\p{N}_])(?!\s*[-+]?=(?!=))/giu)].filter((m) => m[1] && m.index >= from && m.index < end && !names.has(m[0].toLowerCase())).map((m) => ({ from: m.index, to: m.index + m[0].length, n: +m[1] }));
}
// Lines that take something off: "Discount 10%", "Coupon $5".
const OFF = /^(?:[\p{L}' -]*\s)?(?:discount|coupon|rebate|voucher|markdown)\s*[:=]?\s*(?:\d[\d.,]*\s?%|[$€£¥₹]\s?\d[\d.,]*)$|^(?:less\s+)?(?:\d[\d.,]*\s?%|[$€£¥₹]\s?\d[\d.,]*)\s+(?:off|discount|coupon|rebate|voucher|markdown)$/iu;
const TITLE = /^(?:invoice|quote|order|week|day|month|year|trip|phase|part|chapter|room|section|version|project|budget|sprint|(?:party|table|group|class|team) of)\s+#?\d+$|^\p{L}[\p{L} ]* (?:19|20)\d\d$/iu;
const TAXNAME = new RegExp(`^${TAX}$`, 'i');

export function calculate(source, opts = {}) {
  const at = opts.now ?? new Date();
  const zone = opts.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const utc = +at, now = utc + zoneOffset(zone, utc) * 6e4;
  const vars = Object.assign(Object.create(null), opts.globals), names = new Set(Object.keys(vars)), gone = new Set(), refs = {}, results = [], tags = {};
  configure(opts);
  const defined = {};                             // name -> the line that last gave it a value
  let block = [], rows = [], prev = null, prevRow = -1, lastSum = null, subs = [], chained = -1;
  // What a total adds up. Discounts, taxes and shares under a total change that total, and "total" takes in the subtotals above it.
  const adjusts = () => lastSum && block.length > 0 && block.every((v) => (v.t === 'pct' ? !v.found : v.off || v.ofPart || (v.t === 'num' && v.n < 0 && !v.ofSum)));
  const pool = (word) => {
    const from = !/^sub/i.test(word) && subs.length ? subs : adjusts() ? [lastSum] : [];
    const seen = block.some((v) => v.ofSum !== 'view') ? block.filter((v) => v.ofSum !== 'view') : block;          // budget - total only looks at the lines above
    return { vals: [...from.map((x) => x.v), ...seen], rows: [...from.map((x) => x.row), ...rows], from };
  };

  for (const [row, raw] of toUS(source, opts.format?.region).split('\n').entries()) {
    const line = raw.replace(/(^|\s)\/\/.*$/, '');
    if (/^\s*#{1,6}\s/.test(line)) { block = []; rows = []; subs = []; prev = lastSum = null; results.push({ kind: 'heading' }); continue; }
    if (/^\s*-{3,}\s*$/.test(line)) { block = []; rows = []; subs = []; lastSum = null; if (!opts.keepNames) { for (const t in tags) delete tags[t]; for (const n in vars) if (vars[n] !== opts.globals?.[n]) { if (opts.globals && n in opts.globals) vars[n] = opts.globals[n]; else { delete vars[n]; gone.add(n); } } } results.push({ kind: 'divider' }); continue; }
    if (!line.trim()) { results.push({ kind: 'blank', canTotal: block.length > 1 }); continue; }

    const cx = { vals: [], vars, now, utc, zone, rates: opts.rates, past: opts.past, dayFirst: opts.dayFirst, hasInput: false, uses: new Set() };
    let usesPrev = false, carried = false, sumOf = null, ofSum = false;
    let written0 = '', name = null, op = null, body = line, written = null, isTotal = false, isTagSum = false, again = false, part = false, averages = false;
    try {
      for (const { from, to, n } of lineRefs(body, new Set(Object.keys(vars))).reverse()) {
        if (!results[n - 1]?.value) { cx.hasInput = true; fail(`line ${n} has no answer above`); }
        body = `${body.slice(0, from)}⟦-${n}⟧${body.slice(to)}`;
      }
      // ⟦7⟧ stands for the answer of the line whose id is 7
      // A linked answer beside another value has a sign missing: multiplying them would look like a real answer.
      if (/⟦/.test(body) && !/\b(?:max|min|sum|average|avg|mean|median|count|gcd|lcm|total)\b/i.test(body)) {
        const known = Object.keys(vars).map(esc).join('|'), value = `[\\d$€£¥₹⟦]${known && `|(?:${known})(?![\\p{L}\\p{N}_])`}`, before = `[\\d%⟧]${known && `|(?<![\\p{L}\\p{N}_])(?:${known})`}`;
        if (new RegExp(`⟧\\s*(?:${value})|(?:${before})\\s*⟦`, 'iu').test(body)) fail('needs a sign between the values');
      }
      body = body.replace(/⟦(-?\d+)⟧/g, (r, id) => {
        const ref = id < 0 ? { v: results[-id - 1].value, row: -id - 1 } : refs[id] || fail('linked line has no answer above');
        results[ref.row].used = cx.hasInput = true;
        return ` ${hold(ref.v, cx)} `;
      });
      let m = LABEL.exec(body);
      if (m) body = m[2] || (/^\s*(?:sub|grand )?total\s*:/i.test(body) && (block.length || subs.length) ? m[1] : '');          // "Total:" on its own is a total
      // if … then x = 5 else x = 6
      if ((m = /^\s*if\s+(.+?)\s+then\s+(.+?)(?:\s+else\s+(.+))?\s*$/i.exec(body)) && NAME.test(m[2])) {
        cx.hasInput = true;
        const c = evaluate(m[1], cx);
        if (c.t !== 'bool') fail();
        body = c.b ? m[2] : m[3];
        if (!body) { results.push({ kind: 'blank' }); continue; }
      }
      // 1 crate = 12 lb, signup = new unit
      if ((m = /^\s*1\s+(\p{L}[\p{L} -]*?)\s*=\s*(\S.*)$/u.exec(body)) && !findUnit(m[1])?.some(([u]) => u.cur || u.time)) {
        cx.hasInput = true;
        const v = evaluate(m[2], cx);
        defineUnit(m[1], v, cx);
        results.push({ kind: 'unit' });
        continue;
      }
      if ((m = /^\s*(\p{L}[\p{L} -]*?)\s*=\s*new unit\s*$/iu.exec(body))) { defineUnit(m[1], null, cx); results.push({ kind: 'unit' }); continue; }
      if ((m = NAME.exec(body)) && !/^if\s/i.test(m[1])) { name = m[1].trim().toLowerCase(); op = m[2]; body = m[3]; }
      body = body.replace(/=\s*$/, '').trim();
      // "half of 80 =" is a sum with its equals sign, not a name waiting for a value
      if (!body && name && !op && !(name in vars)) {
        const said = m[1].trim(), was = cx.hasInput;
        cx.hasInput = true;
        try { const v = evaluate(said, cx); if (!v.loose && (/\d/.test(said) || !block.length)) { name = null; body = said; } } catch (e) { if (!(e instanceof CalcError)) throw e; }
        cx.hasInput = was;
      }
      if (!body && name && !op && block.length) body = 'total';       // "x =" names the subtotal
      if (!body) { results.push({ kind: name ? 'pending' : 'blank' }); continue; }

      const mine = [];
      body = body.replace(/\b(total|sum|average|avg|mean) (?:of )?#([\p{L}\p{N}_-]+)/giu, (r, k, t) => { cx.hasInput = isTagSum = true; const vs = tags[t.toLowerCase()] || fail(`nothing tagged #${t} above`); return hold(/^(t|s)/i.test(k) ? addUp(vs, cx) : avg(vs, cx), cx); });
      body = body.replace(/(?:^|\s)#([\p{L}][\p{L}\p{N}_-]*)/gu, (r, t) => { mine.push(t.toLowerCase()); return ' '; });

      // total, average and the previous answer
      const word = /^(total|subtotal|grand total|sum|average|avg)(?=\s*$|\s*[-+*/×÷^]|\s+(?:in|as|to|less|plus|minus|times|over|per|divided|split|rounded|with|by|for)\s)/i.exec(body);
      // Just under a total, or in the middle of a line, "total" is only being used: total / 3, 15% of total.
      const used = !('total' in vars) && !('subtotal' in vars && /\bsubtotal\b/i.test(body)) && (/^(?:sub)?total(?=\s*\S)/i.exec(body) && subs.length < 2 && lastSum && (!block.length || block.every((v, i) => v.ofSum || (results[rows[i]].name && new RegExp(`(?<![\\p{L}\\p{N}_])${esc(results[rows[i]].name)}(?![\\p{L}\\p{N}_])`, 'iu').test(body)))) ? word : /(?<=(\S+)\s*(?:\b(?:of|on|off)\b(?: the)?|[-+*/×÷])\s*)(?:sub)?total(?=$|\s+(?:as|in|to)\s+\S+$)/i.exec(body));
      if (used && (block.length || lastSum) && (used === word || /[\d%\uE001]$/.test(used[1]) || used[1].toLowerCase() in vars)) {
        cx.hasInput = true;
        // Lines that only look at the last total are not part of it: budget - total, twice, gives the same answer twice.
        // After a total line, "total" means that line: savings - total. Before one, it is everything above but the amount it is taken from.
        let mid = { vals: [] };
        if (!lastSum || adjusts()) mid = pool('total');
        else if (subs.length > 1) mid = { vals: subs.map((x) => x.v) };
        if (!lastSum && /[-−–]\s*$/.test(body.slice(0, used.index))) { const from = body.slice(0, used.index).replace(/[-−–]\s*$/, '').trim().toLowerCase(), k = rows.findIndex((r) => results[r].name === from); if (k >= 0 && block.length > 1) mid = { vals: block.filter((_, i) => i !== k) }; }
        const fresh = used !== word && mid.vals.length > 0;
        ofSum = used !== word && (/\bof(?: the)?\s*$/i.test(body.slice(0, used.index)) ? 'part' : /\bo(?:n|ff)(?: the)?\s*$/i.test(body.slice(0, used.index)) ? 'whole' : 'view');
        if (!fresh) {          // the same money said another way, so not added to the next total
          again = used === word;
          part = again && /^\s*(?:[/÷]|in\b|as\b|to\b)/i.test(body.slice(used[0].length));          // a share of it, or another currency: the total itself still counts
          if (used === word && !part && !/\bof(?: the)?\s*$/i.test(body.slice(0, used.index))) { results[lastSum.row].used = true; for (const k of lastSum.open || []) results[k].summed = true; if (!part) { if (!rows.some((k) => results[k].name)) { for (const k of rows) results[k].summed = true; block = []; rows = []; } } }
        }
        body = body.slice(0, used.index) + hold(fresh ? addUp(mid.vals, cx) : lastSum.v, cx) + body.slice(used.index + used[0].length);
      } else if (word && !(word[1].toLowerCase() in vars)) {
        cx.hasInput = isTotal = true;
        written0 = word[1];
        averages = /^a/i.test(word[1]);
        // total + tax, with tax = 8% among the lines above: once is enough
        const rest = body.slice(word[0].length), twice = rows.filter((k) => results[k].name && results[k].value.t === 'pct' && new RegExp(`^\\s*[-+]\\s*${esc(results[k].name)}\\s*$`, 'i').test(rest));
        for (const k of twice) { const i = rows.indexOf(k); rows.splice(i, 1); block.splice(i, 1); }
        sumOf = averages ? { vals: block.length || !lastSum ? block : lastSum.vals, rows, from: [] } : pool(word[1]);
        if (!sumOf.vals.length) fail('nothing above to add up');
        sumOf.v = averages ? avg(sumOf.vals, cx) : addUp(sumOf.vals, cx);
        // A share or another currency is only another look at the lines above, which still count themselves.
        part = !averages && /^\s*(?:[/÷]|in\b|as\b|to\b|per\b|split\b|divided\b)/i.test(body.slice(word[0].length));
        body = hold(sumOf.v, cx) + body.slice(word[0].length);
      }
      if (/^\s*[*×]\s+[$€£¥₹]/.test(body) ? !prev || isMoney(prev) : /^\s*[*×]\s+\p{L}/u.test(body) && !Object.keys(vars).some((n) => body.trim().slice(1).trim().toLowerCase().startsWith(n)) && !/^\s*[*×]\s+(?:\p{L}+\s*\(|(?:pi|half|a|an|the|one|two|three|twice|double|sqrt|square|cube)\b)/iu.test(body)) body = body.replace(/^\s*[*×]\s+/, '');          // * Milk $3: a list
      if (opts.carry !== false && (/^[+*/×÷^]/.test(body.trim()) || (/^[-−–]\s/.test(body.trim()) && (/^[-−–]\s+[^\p{L}]/u.test(body.trim()) || Object.keys(vars).some((n) => body.trim().slice(1).trim().toLowerCase() === n)) && prevRow === row - 1 && (chained === prevRow || lastSum?.row === prevRow))) && prev && !(prevRow === row - 1 && /^\+/.test(body.trim()) && prev.minus)) { cx.hasInput = usesPrev = carried = true; body = hold(prev, cx) + ' ' + body; }
      body = body.replace(/\b(prev|previous|ans)\b/gi, (r) => (r.toLowerCase() in vars ? r : prev ? ((cx.hasInput = usesPrev = true), hold(prev, cx)) : fail('no answer above')));

      cx.hasInput ||= /\d/.test(body) || Object.keys(vars).some((n) => new RegExp(`(?<![\\p{L}\\p{N}_])${esc(n)}(?![\\p{L}\\p{N}_])`, 'iu').test(body));
      for (const n of gone) if (/[-+*/×÷^=]/.test(body) && new RegExp(`(?<![\\p{L}\\p{N}_])${esc(n)}(?![\\p{L}\\p{N}_])`, 'iu').test(body)) fail(`${n} ended at the divider`);
      if (/^[a-df-z]\s*[-+]\s*\S/i.test(body) && !(body[0].toLowerCase() in vars)) fail();          // x + 1, before x has a value
      written = body;
      let v = evaluateLine(body, cx);
      delete v.group;
      if (v.loose) v = { ...v, loose: undefined };
      if (v.t === 'pct' && /\b(?:is|as|what|to|in|of)\b|[*/×÷+]/i.test(body)) v = { ...v, found: true };
      if (op) v = (/[-+]/.test(op) ? plus : times)(vars[name] || fail(`${name} has no value yet`), v, /[+*×]/.test(op) ? 1 : -1, cx);
      if (opts.localUnits) v = toLocal(v, body, opts.system, cx);
      const look = { ...opts.format, ...opts.formats?.[row] };
      const shown = format(v, cx, { ...look, exact: !!name });
      if (name) { if (/(?:per|\/|each) ?(?:person|head|guest)?\s*$/i.test(line)) v = { ...v, each: true }; if (v.t === 'pct' && TAXNAME.test(name)) v = { ...v, tax: true }; vars[name] = v; names.add(name); gone.delete(name); }
      for (const n of cx.uses) if (n in defined) results[defined[n]].used = true;
      if (op && name in defined) results[defined[name]].used = true;
      if (usesPrev && prevRow >= 0) results[prevRow].used = true;
      if (name) defined[name] = row;
      if (!name && !((look.dp ?? v.dp) > 2) && look.cents !== false) v = cents(v);          // a name keeps the full amount, and shows it
      let sums, aside = part || undefined;
      if (carried) { chained = row; if (rows.at(-1) === prevRow) { rows.pop(); block.pop(); } if (subs.at(-1)?.row === prevRow) subs.pop(); }
      const said = line.replace(/#\S+/g, '').trim();
      if (!op && OFF.test(said)) v = { ...v, off: true };
      if (!name && TITLE.test(said)) v = { ...v, title: true };
      if (isTotal) {
        aside = averages || part || undefined;
        if (!aside) { sums = sumOf.rows; for (const k of sums) { results[k].summed = true; if (sumOf.from.some((x) => x.row === k)) { results[k].used = true; for (const j of results[k].open || []) results[j].summed = true; } } }
        if (!averages) {
          const next = { v: part ? sumOf.v : v, row, vals: sumOf.vals, open: part ? sumOf.rows : undefined };
          if (/^sub/i.test(written0) && !part) subs = [...subs.filter((x) => !sumOf.from.includes(x)), next]; else subs = [];
          lastSum = next;
        }
        if (!averages) { block = []; rows = []; }
      } else if (!op && !isTagSum && !again) {
        if (ofSum === 'whole') { for (const k of rows) results[k].summed = true; block = []; rows = []; }          // 8% on total: the new total
        block.push(ofSum ? { ...v, ofSum, ofPart: ofSum === 'part' } : v); rows.push(row); }
      for (const t of mine) (tags[t] ||= []).push(v);
      prev = /^[-−–]\s/.test(said) && !carried ? { ...v, minus: true } : v; prevRow = row;
      if (opts.ids?.[row]) refs[opts.ids[row]] = { v, row };
      results.push({ kind: isTotal ? 'total' : 'value', text: shown, value: v, name, phrase: cx.phrase || undefined, canTotal: block.length > 1 || undefined, used: isTagSum || undefined, sums, aside });
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      // While "200 kg in l" is on its way to "lb", the editor can show the part before it.
      let part;
      const before = e.message && written?.replace(/\s*(?:\s(?:in|to|as)\s|[-+*/×÷−])\s*\S+\s*$/i, '');
      if (before && before !== written) try { part = format(evaluateLine(before, cx), cx, opts.format); } catch (x) { if (!(x instanceof CalcError)) throw x; }
      results.push({ kind: 'none', error: e.message || undefined, part, name });
    }
  }
  return { results, names: [...names], vars, units: custom, canTotal: block.length > 1 };
}
