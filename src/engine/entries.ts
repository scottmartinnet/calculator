// A whole line: a sum, or an everyday entry with a sum or an amount in it.
import { findUnit, key } from './amounts.ts';
import { times, plus } from './arithmetic.ts';
import { DAYS, MON } from './dates.ts';
import { mentions } from './placeholders.ts';
import { evaluate } from './read.ts';
import { num, isMoney, CalcError, type Value } from './values.ts';
import type { Cx } from './context.ts';

const DANGLING =
  /(?:\s*[-+*/×÷−^(=<>]|\s+(?:to|in|into|of|on|off|as|at|for|after|before|over|until|till|through|and|or|per|is|plus|minus|times|from|by|than|between))+\s*$/i;
function finished(s: string) {
  s = s.replace(/(?:\s*\))+\s*$/, (r, at) => (DANGLING.test(s.slice(0, at)) || /\(\s*$/.test(s.slice(0, at)) ? '' : r)); // brackets close themselves: (3 +)
  s = s.replace(DANGLING, '');
  const open = (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length;
  return s.trim() && open > 0 ? s + ')'.repeat(open) : s;
}
// The amount at the end of an entry with other numbers in it: "3 beers $24", "12/25 $45", "Apt 4 rent $900". "3 x Soda $1.99" is three of them.
const LISTNO = /^\d{1,3}[.)] (?=[^\d]*\p{L}|[$€£¥₹]? ?\d[\d,.]*$)/u,
  SLASHED = '\\d{1,2}/\\d{1,2}(?:/(?:\\d\\d){1,2})?';
const ASKS =
  /\b(?:what|is|as|than|from|between|until|since|of|off|on|per|if|then|sum|average|total|times|plus|minus|less|percent|and|or|over|after|before|at|by|in|to|each|with)\b/i;
// "Plan A $20" and "Model X $80": the last letter is part of the name. A small x is a times sign.
const LETTERED = /^(?!.*\b(?:half|third|quarter|such|times) a$)(?:.* )?(?:[Aa]|X)$/;
function entry(body: string, cx: Cx): Value | null {
  const s = body.trim().replace(/\s+/g, ' ');
  if (LISTNO.test(s)) return evaluateLine(s.replace(LISTNO, ''), cx);
  const date = new RegExp(`^${SLASHED}[ :,-]+(?=\\p{L}|[$€£¥₹])`, 'u').exec(s);
  if (date) return evaluateLine(s.slice(date[0].length), cx);
  const day = new RegExp(
    `^(?:${DAYS.join('|')}|(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)|${MON} \\d{1,2}(?:st|nd|rd|th)?)(?:,? (?:19|20)\\d\\d)?(?: ?[-–—:] (?=[$€£¥₹]? ?\\d|\\p{L})|, (?=[$€£¥₹]? ?\\d))`,
    'iu',
  ).exec(s); // Dec 1 - 45 miles
  if (day) return evaluateLine(s.slice(day[0].length), cx);
  const price = /^([$€£¥₹] ?\d[\d,.]*) for (?:an? |\d[\d,.]* ?)[\p{L} -]+$/u.exec(s); // $4.99 for 12 oz
  if (price && !/ each$/i.test(s)) return evaluate(price[1], cx);
  const m =
    /^([^$€£¥₹+*/×÷=%^()⟦\uE000]*[^$€£¥₹+*/×÷=%^()⟦\uE000\s-]) ([$€£¥₹] ?\d[\d,.]*[kKmM]?(?: ?(?:\/|per) ?\p{L}+)?|\d[\d,.]* ?(?:\p{L}+|°\p{L}))$/u.exec(
      s,
    );
  if (
    !m ||
    !/\p{L}/u.test(m[1]) ||
    !(/\d/.test(m[1]) || LETTERED.test(m[1])) ||
    ASKS.test(m[1]) ||
    (/\d$/.test(m[1]) && !/\p{L}+ #?\d+$/u.test(m[1]))
  )
    return null;
  const words = m[1].toLowerCase(),
    money = /^[$€£¥₹]/.test(m[2]);
  if (Object.keys(cx.vars).some((n) => mentions(n, words))) return null;
  if (!money && [...words.matchAll(/\d ?(\p{L}+)/gu)].some((w) => findUnit(w[1]))) return null;
  const v = evaluate(m[2], cx),
    n = /^(\d+)(?: x (?=\S)| ?x (?=\p{L}))/iu.exec(m[1]);
  // 2 lbs chicken $4.99/lb
  if (money && v.t === 'num' && v.u.length === 2 && v.u[1][1] === -1)
    for (const [, q, w] of words.matchAll(/(?<![\d.])(\d[\d,.]*) ?(\p{L}+)/gu)) {
      const us = findUnit(w);
      if (us?.length === 1 && key(us[0][0].dim) === key(v.u[1][0].dim)) return times(num(+q.replace(/,/g, ''), us), v, 1, cx);
    }
  if (v.t !== 'num' || !v.u.length) return null;
  return n ? times(v, num(+n[1]), 1, cx) : v;
}
export function evaluateLine(body: string, cx: Cx): Value {
  try {
    return evaluate(body, cx);
  } catch (e) {
    if (!(e instanceof CalcError) || e.message) throw e;
    // $12 for lunch and $4 for coffee: amounts of money joined by "and" are added
    const list = body.split(/\s+and\s+|,\s+(?:and\s+)?/i);
    if (list.length > 1 && !/\b(?:back|got|refund\w*|returned|discount|coupon|off|change|owes?|was|now|from|sold|earned)\b/i.test(body))
      try {
        const all = list.map((x) => evaluate(x, cx));
        if (all.every((v) => isMoney(v) && v.u.length === 1)) return all.reduce((a, b) => plus(a, b, 1, cx));
      } catch (x) {
        if (!(x instanceof CalcError)) throw x;
      }
    const last = entry(body, cx);
    if (last) return last;
    const rest = finished(body);
    if (rest === body || !rest.trim()) throw e;
    return evaluate(rest, cx);
  }
}
