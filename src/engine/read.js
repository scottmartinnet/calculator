// Text to a value: tidied, names and dates held, brackets worked out from the inside, then matched as a phrase or parsed as a sum.
import { findUnit } from './amounts.js';
import { DATES } from './datewords.js';
import { FUNCS } from './functions.js';
import { TYPED, ASKED, MARKS, SUMS } from './notation.js';
import { parse, tokenize } from './parse.js';
import { PATTERNS } from './phrases.js';
import { hold, holdVariables } from './placeholders.js';
import { rewrite, watch } from './rules.js';
import { timecodes } from './timecodes.js';
import { CalcError, num, fail } from './values.js';
import { PLAIN_WORDS, spellOut, NOT_FUNCTIONS } from './words.js';

const NIGHTS = [
  '$150 × nights Dec 28 to Jan 3',
  /([×*x] |\btimes )(nights|days|weeks|months) (?:from |between )?(.+? (?:to|until|till|through|and) .+)$/i,
  (cx, r, x, w, span) => {
    try {
      return x + hold(work(`${w.replace(/nights/i, 'days')} from ${span}`, cx), cx);
    } catch (e) {
      if (e instanceof CalcError) return r;
      throw e;
    }
  },
];

export function evaluate(src, cx) {
  let s = rewrite(TYPED, src.replace(/\s+/g, ' ').trim(), cx);
  const m = /^(?:(?:which|what) )?(quarter|week)(?: number)? (?:of|is) (.+)$/i.exec(s); // which quarter is May 3
  if (m)
    try {
      const d = work(rewrite(PLAIN_WORDS, m[2], cx), cx),
        t = new Date(d.ms);
      if (d.t === 'date' && /^q/i.test(m[1])) return num(Math.floor(t.getUTCMonth() / 3) + 1, [], { raw: true });
      if (d.t === 'date' && !/week number/i.test(s)) return work(`week number of ${hold(d, cx)}`, cx);
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
    }
  s = rewrite([NIGHTS], rewrite(ASKED, rewrite(PLAIN_WORDS, s, cx), cx), cx);
  const spelled = spellOut(s);
  if (spelled !== s) {
    const had = cx.hasInput;
    try {
      cx.hasInput = true;
      return work(spelled, cx);
    } catch (e) {
      if (!(e instanceof CalcError) || e.message) throw e;
      cx.hasInput = had;
    }
  }
  return work(s, cx);
}

function work(src, cx) {
  cx.phrased = false;
  let s = holdVariables(rewrite(MARKS, src, cx), cx);
  s = timecodes(s, cx);
  if (/\bq[1-4] (?:19|20)\d\d ?[-+] ?\d/i.test(s)) fail();
  s = rewrite(DATES, s, cx);
  if (/\uE001 *: *\uE000/.test(s)) fail();
  s = brackets(rewrite(SUMS, s, cx), cx);
  const { phrased } = cx;
  cx.phrase = false;
  const v = run(s, cx);
  cx.phrase ||= phrased;
  return v;
}

// Innermost first, each one's value takes its place.
function brackets(s, cx) {
  for (let guard = 0; guard < 200; guard++) {
    const m = /\(([^()]*)\)/.exec(s);
    if (!m) break;
    const before = s.slice(0, m.index),
      inner = m[1].trim();
    const words = /^[\p{L} ]+$/u.test(inner) && !/^(pi|e|tau|phi|true|false)$/i.test(inner); // Rent (June) $500
    const aside = words || (/[\d%\uE001]\s*$/.test(before) && /^[a-z]/i.test(inner) && !FUNCS[/^\w+/.exec(inner)[0].toLowerCase()]);
    const called = /(?<![\p{L}\d])\p{L}[\p{L}\d]*$/u.exec(before)?.[0];
    if (
      called &&
      /^[\d.$€£\uE000 -]/.test(inner) &&
      !Object.hasOwn(FUNCS, called.toLowerCase()) &&
      !findUnit(called) &&
      !NOT_FUNCTIONS.test(called)
    )
      fail();
    let put = ' ';
    let whole = null;
    const joined = /[-+*/×÷^]\s*$/.test(before) || /^\s*[-+*/×÷^]/.test(s.slice(m.index + m[0].length));
    if (!called && (words ? joined : /^(?:the )?\p{L}+ .*[,;]/iu.test(inner)))
      try {
        whole = run(inner, cx);
      } catch (e) {
        if (!(e instanceof CalcError)) throw e;
      } // (days in a year) × 24, (average of 3, 6, 9) × 2
    if (whole) put = ` ${hold({ ...whole, group: true }, cx)} `;
    else if (!aside && inner) {
      const items = (
        /(?:max|min|sum|avg|average|mean|median|gcd|lcm|count)\s*$/i.test(before) && !/[;]|,\s/.test(inner)
          ? inner.split(',')
          : inner.split(/[,;](?!\d{3}(?!\d))|[,;](?=\s)/)
      ).map((x) => run(x, cx));
      put = ` ${hold(items.length > 1 ? { t: 'list', items } : { ...items[0], group: true }, cx)} `;
    }
    s = before + put + s.slice(m.index + m[0].length);
  }
  if (/[()]/.test(s)) fail();
  return s;
}

// The first phrase that fits and works out, or else a plain sum.
function run(s, cx) {
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) fail();
  for (const rule of PATTERNS) {
    const [, re, fn, plain] = rule,
      m = re.exec(s);
    if (!m) continue;
    const was = cx.phrase;
    try {
      const v = fn(m.slice(1), cx, (x) => run(x, cx));
      if (v) {
        watch.used?.(rule);
        cx.phrase ||= !plain;
        return v;
      }
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      if (e.message) {
        watch.used?.(rule);
        throw e;
      }
    }
    cx.phrase = was;
  }
  return parse(tokenize(s, cx), cx);
}
