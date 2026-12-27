import { units, type Term } from '../units.ts';
import { zoneOffset } from '../zones.ts';
import { convert, unitExpr, findUnit, combine, key, dims, sameDim, foodIn, DENSITY, LIQUID } from './amounts.ts';
import { times, plus, clockSpan, power } from './arithmetic.ts';
import { dayHours, type Cx } from './context.ts';
import { between, inOrder, shift, midnight, MON, monthIndex, weekNumber, cap, MONTHS, DAYS, spanParts, workdays } from './dates.ts';
import { FUNCS, gcd, fact } from './functions.ts';
import { hold, HOLD } from './placeholders.ts';
import { toTarget, nearest, stepOf, atZone, zoneOf } from './targets.ts';
import {
  isTime,
  fail,
  need,
  isMoney,
  isPlain,
  num,
  mult,
  pct,
  bool,
  text,
  date,
  DAY,
  isRate,
  round,
  type Value,
  figure,
  lookup,
  type DateValue,
  type Plain,
} from './values.ts';
import { format } from './write.ts';
import type { Phrase, Ev } from './rules.ts';

const PER_YEAR: Record<string, number> = { daily: 365.2425, weekly: 52.1775, monthly: 12, quarterly: 4, annually: 1, yearly: 1 };
const years = (v: Value, cx: Cx) => (isTime(v) ? convert(v, [[units.year, 1]], cx).n : fail());
const repayment = (P: Value, y: number, r: Value) => {
  // per month
  need(r.t === 'pct' && (isMoney(P) || isPlain(P)) && y > 0);
  const N = y * 12,
    i = r.n / 12;
  return i ? (P.n * i) / (1 - (1 + i) ** -N) : P.n / N;
};
const EACH = '(?:\\/ ?|(?:each|every|an?) )'; // "per" has already become "/"
const period = (p: string, ev: Ev) => {
  const us = unitExpr(p),
    v = us ? num(1, us) : ev(p);
  return isTime(v) ? v : fail();
};
const plainInt = (v: Value) => {
  need(isPlain(v) && Number.isInteger(v.n) && v.n >= 0);
  return v.n;
};
const both = (a: Value, b: Value, cx: Cx) => [figure(a), a.u?.length && b.u?.length ? convert(b, a.u, cx).n : figure(b)];
function relate(kind: string, prep: string, a: Value, b: Value, cx: Cx) {
  const [x, y] = both(a, b, cx);
  need(y);
  const r = prep === 'off' ? (y - x) / y : prep === 'on' ? (x - y) / y : x / y;
  return kind === 'x' ? mult(r) : pct(r);
}
const kindOf = (w: string) => (/^(x|multiplier|multiple)$/i.test(w) ? 'x' : '%');
const PCT = '[\\d.,]+ ?%|\uE000\\d+\uE001';
export const TAX = '(?:VAT|GST|HST|sales tax)';
// [example, pattern, what it works out, plain?]: a plain one is arithmetic or a conversion, not a phrase to underline
const RATEOF = '(?:[\\d.]+ ?%|\uE000\\d+\uE001)';
export const PATTERNS: Phrase[] = [
  // conditionals
  [
    'if 5 > 3 then $10 else $20',
    /^if (.+?) then (.+?)(?: else (.+))?$/i,
    ([c, a, b], cx, ev) => {
      const v = ev(c);
      need(v.t === 'bool');
      return v.b ? ev(a) : b ? ev(b) : fail();
    },
  ],
  [
    '10 if 5 > 3',
    /^(.+) (if|unless) (.+)$/i,
    ([a, w, c], cx, ev) => {
      const v = ev(c);
      need(v.t === 'bool');
      const r = ev(a);
      return v.b === (w.toLowerCase() === 'if') ? r : r.t === 'bool' ? bool(!r.b) : fail();
    },
  ],

  // More sums after a loan, interest or rounding phrase: "$6,000 after 4 years at 3.5% - $6,000"
  [
    '2.1 rounded up × 5',
    new RegExp(
      `^(.+? (?:after|for|over) .+? (?:at|@) ${RATEOF}(?: compound(?:ing|ed) \\w+)?|.+? (?:at|@) ${RATEOF} (?:after|for|over) (?:[\\d.]+ (?:years?|months?)|\uE000\\d+\uE001)|.+ rounded(?: up| down)?(?: to (?:the )?(?:nearest )?[$€£]?[\\w.]+)?(?: (?:dp|digits|(?:decimal )?places|decimals))?) ?([-+×*/÷]) ?(.+)$`,
      'i',
    ),
    ([p, o, rest], cx, ev) => {
      const r = new RegExp(`(?:at|@) \uE000(\\d+)\uE001`).exec(p);
      if ((r && cx.vals[+r[1]].t !== 'pct') || (o === '/' && /^\p{L}/u.test(rest))) return null;
      return ev(`${hold(ev(p), cx)} ${o} ${rest}`);
    },
  ],
  [
    '$450 + monthly payment on $300,000 over 30 years at 6%',
    /^(.+?) ([-+]) ((?:(?:daily|weekly|monthly|annual|yearly|total) (?:(?:re)?payments?|interest)|interest) (?:on|for) .+)$/i,
    ([a, o, p], cx, ev) => ev(`${a} ${o} ${hold(ev(p), cx)}`),
  ],
  // salary per month, subscription yearly
  [
    '$60,000 per year per month',
    /^(.+?) (?:(?:\/|per|each|every) ?(hour|day|week|month|year)|(hourly|daily|weekly|monthly|yearly|annually))$/i,
    ([a, w, ly], cx, ev) => {
      const v = ev(a),
        every =
          w ||
          lookup({ hourly: 'hour', daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year' }, ly.toLowerCase())!,
        to = findUnit(every.toLowerCase())![0][0],
        i = v.t === 'num' ? v.u.findIndex(([u, p]) => u.time && p === -1) : -1;
      return v.t !== 'num' || i < 0 || !v.u[0][0].cur
        ? null
        : convert(
            v,
            v.u.map((x, k) => (k === i ? ([to, -1] as Term) : x)),
            cx,
          );
    },
  ],
  [
    'a = $400\nb = $450\nb vs a as %',
    /^(.+?) (?:vs\.?|versus) (.+?) (?:as|in) (?:an? )?(?:%|percent(?:age)?)$/i,
    ([a, b], cx, ev) => ev(`${a} as % of ${b}`),
  ],
  [
    'profit = $12,000\nprofit split 60/40',
    /^(.+?) split (\d+) ?[/:-] ?(\d+)$/i,
    ([a, x, y], cx, ev) => {
      const v = ev(a);
      return isMoney(v) && +x + +y === 100 ? text([x, y].map((k) => format(times(v, num(+k / 100), 1, cx), cx)).join(' and ')) : fail();
    },
  ],
  [
    'sales = $48,000\n6% of sales over $40,000',
    /^([\d.]+ ?%) of (.+) (?:over|above) ([$€£¥₹] ?[\d.,]+[kKmM]?)$/i,
    ([p, a, b], cx, ev) => {
      const v = ev(a),
        w = ev(b);
      if (!isMoney(v) || !isMoney(w)) return null;
      const d = plus(v, w, -1, cx);
      return times(ev(p), num(Math.max(0, figure(d)), d.u), 1, cx);
    },
  ], // 6% of sales over $40,000
  [
    '$10,000 at 4.5% compounded monthly for 1 year',
    new RegExp(`^(.+?) (?:at|@) (${RATEOF}) (compound(?:ing|ed) \\w+) (?:after|for|over) (.+)$`, 'i'),
    ([p, r, c, t], cx, ev) => ev(`${p} after ${t} at ${r} ${c}`),
  ],
  // a margin is a share of the price, a markup is a share of the cost
  [
    '40% margin on $40',
    /^(?:(?:selling )?price )?(?:with |at )?(?:an? )?([\d.]+ ?%|\uE000\d+\uE001) (?:gross |profit )?margin on (.+)$/i,
    ([p, a], cx, ev) => {
      const r = ev(p),
        v = ev(a);
      return r.t === 'pct' && r.n < 1 && isMoney(v) ? times(v, num(1 - r.n), -1, cx) : null;
    },
  ],
  [
    '$40 with 40% margin',
    /^(.+?) (?:with|at) (?:an? )?([\d.]+ ?%|\uE000\d+\uE001) (?:gross |profit )?margin$/i,
    ([a, p], cx, ev) => ev(`${p} margin on ${a}`),
  ],
  [
    'margin on $40 cost and $60 price',
    /^(?:gross |profit )?margin (?:on|with|for) (?:a )?(.+?) cost and (?:a )?(.+?)(?: (?:selling )?price)?$/i,
    ([a, b], cx, ev) => {
      const c = ev(a),
        p = ev(b);
      if (!isMoney(c) || !isMoney(p)) return null;
      const profit = plus(p, c, -1, cx),
        d = profit.t === 'num' ? combine(profit, p, -1, cx) : fail();
      return d.u.length ? null : { t: 'pct', n: d.n, found: true };
    },
  ],
  // A rate over a time is what it comes to. A named amount per month over 12 months is that amount split up, below.
  [
    '$24,000 per year over 6 months',
    /^(?!\uE000\d+\uE001 ?(?:per|\/) ?\p{L}+ over )(.+) over ((?:[\d.,]+|an?) ?\p{L}+|\uE000\d+\uE001)$/iu,
    ([a, t], cx, ev) => {
      const v = ev(a),
        k = ev(t);
      return isRate(v) && v.u.some(([u, p]) => p === -1 && u.time) && isTime(k) ? times(v, k, 1, cx) : null;
    },
  ],
  // net per month over 12 months
  [
    'rent = $1,200\nnet = rent × 2\nnet per month over 12 months',
    /^(.+?) ?(?:per|\/) ?(day|week|month|year) over ((?!.* (?:in|to|as) ).+)$/i,
    ([a, w, t], cx, ev) => {
      const v = ev(a),
        k = ev(t);
      return isMoney(v) && isTime(k) ? times(v, convert(k, [[findUnit(w.toLowerCase())![0][0], 1]], cx), -1, cx) : null;
    },
  ],
  [
    'tax = 8.25%\nitem = $49.99\nitem with tax',
    /^(.+?) (?:with|incl\.?|inc\.?|including) \uE000(\d+)\uE001$/i,
    ([a, k], cx, ev) => (cx.vals[+k].t === 'pct' ? ev(`${a} + \uE000${k}\uE001`) : null),
  ],
  ['from 9am to 5pm', /^from (.+ (?:to|until|till|through) .+)$/i, ([a], cx, ev) => ev(a)],

  // years as dates, and units taken literally
  [
    '2021 - 33 years',
    /^((?:19|20)\d\d) ([-+]) (.+)$/,
    ([y, sign, b], cx, ev) => {
      const v = ev(b);
      return isTime(v) && v.u[0][0].id === 'year' ? num(+y + (sign === '+' ? v.n : -v.n), [], { raw: true }) : null;
    },
    true,
  ],
  [
    '2020 - today',
    /^((?:19|20)\d\d) ?- ?(\uE000\d+\uE001)$/,
    ([y, b], cx, ev) => {
      const d = ev(b);
      return d.t === 'date' ? between(...inOrder(date(Date.UTC(+y, 0, 1)), d)) : null;
    },
  ], // 1953 - today
  [
    '8 km cast miles',
    /^(.+) cast (.+)$/i,
    ([a, b], cx, ev) => {
      const v = ev(a);
      need('n' in v);
      return num(v.n, unitExpr(b) || fail());
    },
  ],
  [
    '10 USD EUR',
    /^(.*\d ?[A-Z]{3}) ([A-Z]{3})$/i,
    ([a, b], cx, ev) => {
      const us = findUnit(b),
        v = us?.[0][0].cur && ev(a);
      return v && isMoney(v) ? convert(v, us, cx) : null;
    },
    true,
  ],
  [
    '80 EUR in USD at 1.10 USD/EUR',
    /^(.+) (?:in|to|as) (.+?) (?:at|@) (.+)$/i,
    ([a, b, r], cx, ev) => {
      const us = unitExpr(b);
      if (us?.length !== 1 || !us[0][0].cur) return null;
      const v = ev(a),
        R = ev(r),
        [to] = us[0];
      need(isMoney(v) && R.t === 'num' && R.n > 0);
      const from = v.u[0][0],
        [top, low] = [R.u.find(([, p]) => p > 0)?.[0], R.u.find(([, p]) => p < 0)?.[0]];
      if ((!top || top === to) && (!low || low === from)) return num(v.n * R.n, us);
      if (top === from && (!low || low === to)) return num(v.n / R.n, us);
      fail(`that rate isn't for ${from.cur} to ${to.cur}`);
    },
  ],

  [
    '2 cm in px at 264 ppi',
    /^(.+) (?:in|to|as) (.+) (?:at|@) ([\d.]+) ?(?:ppi|dpi)$/i,
    ([a, b, d], cx, ev) => {
      const us = unitExpr(b) || fail(),
        v = ev(a),
        ppi = +d,
        px: Term[] = [[units.px, 1]],
        inch: Term[] = [[units.in, 1]];
      if (key(dims(us)) === 'PX1') return num(convert(v, inch, cx).n * ppi, us);
      return convert(num(convert(v, px, cx).n / ppi, inch), us, cx);
    },
  ],
  // €100 in £ on Jan 10, 40 EUR to USD two years ago
  [
    '€100 in $ on Jan 10',
    new RegExp(`^(.+) (?:in|to|as) (\\S+(?: \\S+)??) (?:(?:on )?(${HOLD})|(\\S+ \\S+) ago)$`, 'i'),
    ([a, b, on, , ago], cx, ev) => {
      const us = unitExpr(b);
      if (us?.length !== 1 || !us[0][0].cur) return null;
      const v = ev(a),
        d = on ? ev(on) : shift(date(midnight(cx.now)), ev(ago.replace(/^(?:an?|one) /i, '1 ')), -1);
      need(isMoney(v) && d.t === 'date');
      const [then] = inOrder(d, date(cx.now));
      if (then.ms >= midnight(cx.now))
        return then.ms - midnight(cx.now) < DAY ? convert(v, us, cx) : fail('no exchange rate for a day to come');
      const rates = cx.past?.(new Date(then.ms).toISOString().slice(0, 10));
      if (rates === null) fail('no exchange rate for that day');
      return rates ? convert(v, us, { ...cx, rates }) : fail();
    },
  ],
  // how much of the year has gone
  [
    'year %',
    /^(year|month|week|day) %$/i,
    ([w], cx) => {
      const d = new Date(cx.now),
        y = d.getUTCFullYear(),
        m = d.getUTCMonth(),
        monday = midnight(cx.now) - ((d.getUTCDay() + 6) % 7) * DAY;
      const spans: Record<string, [from: number, to: number]> = {
        year: [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)],
        month: [Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1)],
        week: [monday, monday + 7 * DAY],
        day: [midnight(cx.now), midnight(cx.now) + DAY],
      };
      const [a, b] = spans[w.toLowerCase()];
      return pct((cx.now - a) / (b - a));
    },
  ],
  // two units on their own: km m, or km in miles
  [
    'usd eur',
    /^([^\s\d\uE000]+) (?:(?:in|to) )?([^\s\d\uE000]+)$/,
    ([a, b], cx) => {
      const [x, y] = [unitExpr(a), unitExpr(b)];
      return x && y && !x[0][0].time && key(dims(x)) === key(dims(y)) && x[0][0] !== y[0][0] ? convert(num(1, x), y, cx) : null;
    },
    true,
  ],
  // lists: average of 12, 20, 17 and 50
  [
    'gcd 10, 20, 5',
    /^(?:the )?(average|avg|mean|median|total|sum|count|min|minimum|max|maximum|largest|smallest|standard deviation|std ?dev|gcd|lcm)(?: of)? (.+(?:[,;]| and ).+|(?:[$€£]?[\d.]+%?|\uE000\d+\uE001)(?: (?:[$€£]?[\d.]+%?|\uE000\d+\uE001))+)$/i,
    ([k, l], cx, ev) => {
      const items = l.split(/[,;]| and /i.test(l) ? /,? and |;|,(?=\s)|,(?!\d{3}(?!\d))/i : ' ').map((x) => ev(x));
      k = k.toLowerCase();
      if (k === 'count' && items.length > 1) return num(items.length);
      if (items.length < 2 || items.some((v) => !('n' in v))) return null;
      const f = { total: 'sum', minimum: 'min', smallest: 'min', maximum: 'max', largest: 'max' }[k] || (/^st/.test(k) ? 'stdev' : k);
      return FUNCS[f]({ t: 'list', items }, cx);
    },
  ],

  // proportions
  [
    '8 is to 10 as 60 is to what',
    /^(.+) is to (.+) as (.+) is to what$/i,
    ([a, b, c], cx, ev) => {
      const [x, y] = both(ev(a), ev(b), cx),
        v = ev(c);
      return 'n' in v ? { ...v, n: (v.n * y) / x } : null;
    },
  ],
  [
    '4 is to 12 as what is to 90',
    /^(.+) is to (.+) as what is to (.+)$/i,
    ([a, b, c], cx, ev) => {
      const [x, y] = both(ev(a), ev(b), cx),
        v = ev(c);
      return 'n' in v ? { ...v, n: (v.n * x) / y } : null;
    },
  ],
  [
    'if 20% is $50, what is $125',
    /^(?:if )?(.+) is (.+), what is (.+)$/i,
    ([a, b, c], cx, ev) => {
      const [x, y, z] = [ev(a), ev(b), ev(c)];
      if (!('n' in x && 'n' in y && 'n' in z)) return null;
      if (x.t === 'pct') return pct((z.n * x.n) / y.n);
      return y.t === 'pct' ? { ...x, n: (x.n * z.n) / y.n } : null;
    },
  ],

  // percentages
  ['what % is 25 of 200', /^what % is (.+) of (.+)$/i, ([a, b], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  ['what % of 200 is 50', /^what % of (.+) is (.+)$/i, ([b, a], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  [
    'increase 50 by 10%',
    /^(increase|decrease|raise|lower|reduce) (.+) by (.+)$/i,
    ([w, a, b], cx, ev) => {
      const v = ev(b);
      return v.t === 'pct' || isPlain(v) || isMoney(v) ? plus(ev(a), v, /^(i|ra)/i.test(w) ? 1 : -1, cx) : null;
    },
  ],
  [
    '80 reduced by 20%',
    /^(.+) (increased|decreased|raised|lowered|reduced) by (.+)$/i,
    ([a, w, b], cx, ev) => {
      const v = ev(b);
      return v.t === 'pct' || isPlain(v) || isMoney(v) ? plus(ev(a), v, /^(i|ra)/i.test(w) ? 1 : -1, cx) : null;
    },
  ],
  [
    '45 is 15% of what',
    /^(.+) (?:is|as) (.+) (of|off|on) what$/i,
    ([a, b, p], cx, ev) => {
      const x = ev(a),
        r = figure(ev(b));
      need('n' in x);
      return { ...x, n: x.n / lookup({ of: r, off: 1 - r, on: 1 + r }, p.toLowerCase())! };
    },
  ],
  [
    '5% of what is 20',
    /^(.+) (of|off|on) what is (.+)$/i,
    ([b, p, a], cx, ev) => {
      const x = ev(a),
        r = ev(b);
      need('n' in x && r.t === 'pct');
      return { ...x, n: x.n / lookup({ of: r.n, off: 1 - r.n, on: 1 + r.n }, p.toLowerCase())! };
    },
  ],
  [
    '20 is what % of 80',
    /^(.+) (?:is|as) (?:what |an? )?(%|x|multiplier) (of|off|on) (.+)$/i,
    ([a, k, p, b], cx, ev) => relate(kindOf(k), p.toLowerCase(), ev(a), ev(b), cx),
  ],
  [
    '50 to 75 as x',
    /^(.+) to (.+) (?:is|as) (?:what |an? )?(%|x|multiplier)$/i,
    ([a, b, k], cx, ev) => relate(kindOf(k), k === '%' ? 'on' : 'of', ev(b), ev(a), cx),
  ],
  [
    '3 of 4',
    /^([^%]+) of ([^%]+?)(?: as %)?$/i,
    ([a, b], cx, ev) => {
      // 3 of 4, $50 of $200
      const [, n, of] = /^(\d+)(?: (\p{L}{3,}))?$/u.exec(b) || [];
      if (/^\d+$/.test(a) && n && !(of && findUnit(of))) return +a && +n ? pct(+a / +n) : null;
      if (/^(?:\uE000\d+\uE001|\d+)$/.test(a.trim()) && /^(?:\uE000\d+\uE001|\d+)$/.test(b.trim())) {
        const x = ev(a),
          y = ev(b);
        if (isPlain(x) && isPlain(y)) return x.n >= 1 && Number.isInteger(x.n) && y.n ? pct(x.n / y.n) : null;
      } // sales of target
      if (/ (?:of|in|to|as) /.test(`${a} ${b}`) || !/\d/.test(a) || !/\d/.test(b)) return null;
      const x = ev(a),
        y = ev(b);
      return x.t === 'num' && y.t === 'num' && x.u.length && y.u.length && y.n && sameDim(x.u, y.u) ? relate('%', 'of', x, y, cx) : null;
    },
  ],
  [
    '20% above 50',
    new RegExp(
      `^(${PCT}) (?:(more|higher|greater|bigger|larger|less|lower|fewer|smaller|cheaper) than|(above|below|over|under)) (.+)$`,
      'i',
    ),
    ([r, w1, w2, b], cx, ev) => {
      const p = ev(r),
        w = w1 || w2;
      return p.t === 'pct' ? plus(ev(b), p, /^(m|h|g|bi|la|a|o)/i.test(w) ? 1 : -1, cx) : null;
    },
  ],
  [
    '80 down 20%',
    new RegExp(
      `^(.+?) (up|down|grew|grown|increased|raised|marked up|markup|decreased|reduced|discounted|marked down|cut|fell|dropped|rose)(?: by)? (${PCT})$`,
      'i',
    ),
    ([a, w, r], cx, ev) => {
      const p = ev(r);
      return p.t === 'pct' ? plus(ev(a), p, /^(u|g|i|ro|ra|marked up|markup)/i.test(w) ? 1 : -1, cx) : null;
    },
  ],
  [
    'add 8% to $50',
    /^(add|subtract|deduct|take|remove) (.+?) (?:to|from|off) (.+)$/i,
    ([w, a, b], cx, ev) => plus(ev(b), ev(a), /^a/i.test(w) ? 1 : -1, cx),
  ],
  [
    'VAT on $100 at 20%',
    new RegExp(`^(?:${TAX}|tip) on (.+) at (${PCT})$`, 'i'),
    ([a, r], cx, ev) => {
      const v = ev(a),
        p = ev(r);
      return isMoney(v) && p.t === 'pct' ? { ...v, n: v.n * p.n } : null;
    },
  ],
  ['1 in 4 as decimal', /^(\d+) in (\d+) (?:as|to) (?:a )?(?:decimal|number)$/i, ([a, b]) => (+b ? num(+a / +b) : null)],
  [
    'cut 80 by 20%',
    /^(grow|cut) (.+) by (.+)$/i,
    ([w, a, b], cx, ev) => {
      const p = ev(b);
      return p.t === 'pct' ? plus(ev(a), p, /^g/i.test(w) ? 1 : -1, cx) : null;
    },
  ],
  [
    '100 is 20% less than what',
    new RegExp(`^(.+) is (${PCT}) (more|less) than what$`, 'i'),
    ([a, r, w], cx, ev) => {
      const x = ev(a),
        p = ev(r);
      need('n' in x && p.t === 'pct');
      return { ...x, n: x.n / (1 + (/^m/i.test(w) ? p.n : -p.n)), parts: undefined };
    },
  ],
  [
    '100 is what % less than 125',
    /^(.+) is what % (more|higher|greater|less|lower) than (.+)$/i,
    ([a, w, b], cx, ev) => relate('%', /^[ll]/i.test(w) ? 'off' : 'on', ev(a), ev(b), cx),
  ],
  [
    '$100 with 15% off',
    new RegExp(`^(.+?) (?:with|after|at|less)(?: an?)? (${PCT}) (?:off|discount)$`, 'i'),
    ([a, r], cx, ev) => {
      const p = ev(r);
      return p.t === 'pct' ? plus(ev(a), p, -1, cx) : null;
    },
  ],
  [
    '$90 split 3 ways',
    new RegExp(
      `^(?:split )?(.+?)(?: split| shared| divided)? (?:(\\d+|\uE000\\d+\uE001) ways|(?:shared |divided )?(?:between|among|by) (\\d+|\uE000\\d+\uE001)(?: people| friends)?)$`,
      'i',
    ),
    ([a, n, m], cx, ev) => {
      const v = ev(a),
        k = ev(n || m);
      return isMoney(v) && isPlain(k) ? times(v, k, -1, cx) : null;
    },
  ],
  [
    '2 pizzas for $18 each',
    /^(\d+)(?: \p{L}+)? (?:for|at) ([$€£¥][\d.,]+) (?:each|apiece)$/iu,
    ([n, p], cx, ev) => times(ev(p), num(+n), 1, cx),
  ],
  ['1 in 20 as %', /^(.+) (?:in|out of) (.+) (?:is|as) (?:what |an? )?%$/i, ([a, b], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  ['7 out of 10', /^(.+) out of ((?:(?! (?:as|in|to) ).)+)$/i, ([a, b], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  [
    'from 60 to 80 in %',
    /^(?:what (?:is the )?)?% (?:change|increase|decrease|difference) (?:is |from |between )?(.+) (?:to|and) (.+)$/i,
    ([a, b], cx, ev) => relate('%', 'on', ev(b), ev(a), cx),
  ],
  ['0.35 is what %', /^(.+) is what (%|x)$/i, ([a, k], cx, ev) => (k === '%' ? pct(figure(ev(a))) : mult(figure(ev(a))))],
  ['0.25 is 1 in what', /^(.+) is 1 in what$/i, ([a], cx, ev) => num(figure(ev(a)), [], { as: '1in' })],
  ['3/8 %', /^([\d.,]+ ?\/ ?[\d.,]+) %$/, ([a], cx, ev) => pct(figure(ev(a))), true],
  ['60 miles/hour is what /minute', /^(.+) is what ?\/ ?(.+)$/i, ([a, w], cx, ev) => toTarget(a, '/ ' + w, cx, ev)],

  // sales tax, using whatever rate the sheet gave it
  [
    'vat = 20%\nvat on $50',
    new RegExp(`^${HOLD} (on|off|in|of|from) (.+)$`, 'i'),
    ([i, p, b], cx, ev) => {
      const r = cx.vals[+i],
        v = r.tax && ev(b);
      if (!v || !('n' in v && 'n' in r)) return null;
      const net = v.n / (1 + r.n);
      p = p.toLowerCase();
      return { ...v, n: p === 'on' ? v.n * r.n : p === 'off' ? net : v.n - net };
    },
  ],

  // not supported: say so rather than echo the income back
  ['income tax on $70k', /^(?:income tax|income after tax|tax rate) on /i, () => fail("income tax isn't supported")],

  // money over time
  [
    'years from $300 to $900 at 6% growth every year',
    /^(\w+) from (.+ (?:at|@|with|adding) .+)$/i,
    ([u, rest], cx, ev) => {
      const us = unitExpr(u);
      return us?.[0][0].time ? ev(`time from ${rest} in ${u}`) : null;
    },
  ],
  [
    'deposit needed for $36k/year at 7.2%',
    /^(?:investment|deposit|capital|principal) (?:required|needed) for (.+) (?:at|@) (.+)$/i,
    ([a, r], cx, ev) => {
      const v = ev(a),
        R = ev(r);
      need(R.t === 'pct' && R.n > 0 && isRate(v) && isMoney({ ...v, u: v.u.slice(0, 1) }));
      return num(convert(v, [v.u[0], [units.year, -1]], cx).n / R.n, [v.u[0]]);
    },
  ],
  [
    'time to double at 9%',
    new RegExp(
      `^time to (?:(double|triple|quadruple)|([\\d.]+) ?x) (?:at|@|with) (.+?)(?: (?:growth|increase|interest))?(?: ?${EACH}(.+))?$`,
      'i',
    ),
    ([w, x, r, e], cx, ev) => {
      const R = ev(r),
        every = e ? period(e, ev) : num(1, [[units.year, 1]]),
        k = x ? +x : lookup({ double: 2, triple: 3, quadruple: 4 }, w.toLowerCase())!;
      need(R.t === 'pct' && R.n > 0 && k >= 1);
      return num((Math.log(k) / Math.log(1 + R.n)) * every.n, every.u);
    },
  ],
  [
    'total interest on $250k over 30 years at 6%',
    /^(daily|weekly|monthly|annual|yearly|total) interest (?:on|for) (.+) (?:over|for) (.+) (?:at|@) (.+)$/i,
    ([k, p, t, r], cx, ev) => {
      const P = ev(p),
        y = years(ev(t), cx),
        interest = repayment(P, y, ev(r)) * y * 12 - figure(P);
      return num(
        interest / lookup({ daily: 365.2425 * y, weekly: 52.1775 * y, monthly: 12 * y, annual: y, yearly: y, total: 1 }, k.toLowerCase())!,
        P.u,
      );
    },
  ],
  // growth, such as 10% per month
  [
    '$500 for 10 years at 3% per month',
    new RegExp(`^(.+?) (?:after|for|over) (.+?) (?:at|@) (.+?) (?:growth |increase |interest )?${EACH}(.+)$`, 'i'),
    ([p, t, r, e], cx, ev) => {
      if (/payment|interest|present value|return/i.test(p)) return null;
      const P = ev(p),
        R = ev(r),
        T = ev(t);
      if (R.t !== 'pct' || !isTime(T)) return null;
      const every = period(e, ev);
      need(isMoney(P) || isPlain(P));
      return num(P.n * (1 + R.n) ** (convert(T, every.u, cx).n / every.n), P.u);
    },
  ],
  [
    'time from 12k to 48k at 8% growth per month',
    new RegExp(
      `^time (?:to get )?from (.+?) to (.+?) (?:at|@|with|adding) (.+?) (?:growth |increase |interest )?${EACH}(.+?)(?: (?:in|as) (\\w+))?$`,
      'i',
    ),
    ([a, b, r, e, w], cx, ev) => {
      const A = ev(a),
        R = ev(r),
        every = period(e, ev),
        [x, y] = both(A, ev(b), cx);
      const n = R.t === 'pct' ? Math.log(y / x) / Math.log(1 + R.n) : (y - x) / both(A, R, cx)[1];
      if (!Number.isFinite(n) || n < 0) fail('never gets there');
      const v = num(n * every.n, every.u);
      return w ? convert(v, unitExpr(w) || fail(), cx) : v;
    },
  ],
  [
    'growth per day from 8k to 10k over 2 weeks',
    new RegExp(`^growth (?:rate )?${EACH}(.+?) from (.+?) to (.+?) (?:over|in|after) (.+)$`, 'i'),
    ([e, a, b, t], cx, ev) => {
      const every = period(e, ev),
        T = ev(t),
        [x, y] = both(ev(a), ev(b), cx);
      need(isTime(T) && x > 0 && y > 0);
      return pct((y / x) ** (every.n / convert(T, every.u, cx).n) - 1);
    },
  ],
  [
    '$2,500 for 4 years at 5%',
    /^(interest on )?(.+?) (?:after|for|over) (.+?) (?:at|@) (.+?)(?: compound(?:ing|ed) (\w+))?$/i,
    ([i, p, t, r, c], cx, ev) => {
      if (/payment|interest|present value|return/i.test(p)) return null;
      const P = ev(p),
        y = years(ev(t), cx),
        R = ev(r),
        n = c ? PER_YEAR[c.toLowerCase()] : 1;
      need(R.t === 'pct' && n && (isMoney(P) || isPlain(P)));
      const end = P.n * (1 + R.n / n) ** (n * y);
      return num(i ? end - P.n : end, P.u);
    },
  ],
  [
    '$500 at 5% for 3 years',
    /^(.+?) (?:at|@) ([\d.]+ ?%) (?:for|over|after) (.+)$/i,
    ([p, r, t], cx, ev) => (/interest|payment/i.test(p) ? null : ev(`${p} after ${t} at ${r}`)),
  ],
  [
    'present value of $1,000 after 10 years at 5%',
    /^present value of (.+) (?:after|in) (.+) (?:at|@) (.+)$/i,
    ([p, t, r], cx, ev) => {
      const P = ev(p);
      return num(figure(P) / (1 + figure(ev(r))) ** years(ev(t), cx), P.u);
    },
  ],
  [
    'interest on $10,000 at 7% for 10 years',
    /^((?:(?:daily|weekly|monthly|annual|yearly|total) (?:(?:re)?payments?|interest)|interest) (?:on|for) .+?) (?:at|@) ([\d.]+ ?%) (?:for|over) ([^%]+)$/i,
    ([p, r, t], cx, ev) => ev(`${p} for ${t} at ${r}`),
  ],
  [
    'monthly payment on $250k over 30 years at 6%',
    /^(daily|weekly|monthly|annual|yearly|total) (?:re)?payments? (?:on|for) (.+) (?:over|for) (.+) (?:at|@) (.+)$/i,
    ([k, p, t, r], cx, ev) => {
      const P = ev(p),
        y = years(ev(t), cx),
        N = y * 12,
        m = repayment(P, y, ev(r));
      return num(
        m * lookup({ daily: 12 / 365.2425, weekly: 12 / 52.1775, monthly: 1, annual: 12, yearly: 12, total: N }, k.toLowerCase())!,
        P.u,
      );
    },
  ],
  [
    'annual return on $1,000 invested, $2,500 returned after 7 years',
    /^annual return on (.+) invested,? (.+) returned after (.+)$/i,
    ([a, b, t], cx, ev) => {
      const [x, y] = both(ev(a), ev(b), cx);
      return pct((y / x) ** (1 / years(ev(t), cx)) - 1);
    },
  ],
  [
    '$500 invested $750 returned',
    /^(.+) invested,? (.+) returned$/i,
    ([a, b], cx, ev) => {
      const [x, y] = both(ev(a), ev(b), cx);
      return mult((y - x) / x);
    },
  ],

  // number phrases
  [
    'remainder of 10 divided by 3',
    /^remainder of (.+) \/ (.+)$/i,
    ([a, b], cx, ev) => {
      const [x, y] = both(ev(a), ev(b), cx);
      return num(x % y);
    },
  ],
  ['a = 81\nsquare root of a', /^square root of (.+)$/i, ([a], cx, ev) => FUNCS.sqrt(ev(a), cx)],
  ['cube root of 27', /^cube root of (.+)$/i, ([a], cx, ev) => FUNCS.cbrt(ev(a), cx)],
  ['5 root of 2', /^(\S+?)(?:st|nd|rd|th)? root of (.+)$/i, ([k, a], cx, ev) => num(round(figure(ev(a)) ** (1 / figure(ev(k))), 12))],
  [
    'is 71 prime',
    /^is (.+?)(?: a)? prime(?: number)?$/i,
    ([a], cx, ev) => {
      const n = plainInt(ev(a));
      need(n < 1e14);
      for (let k = 2; k * k <= n; k++) if (n % k === 0) return bool(false);
      return bool(n > 1);
    },
  ],
  ['root 4 of 81', /^root (.+) of (.+)$/i, ([k, a], cx, ev) => num(figure(ev(a)) ** (1 / figure(ev(k))))],
  ['log base 2 of 8', /^log base (.+?) of (.+)$/i, ([b, a], cx, ev) => num(round(Math.log(figure(ev(a))) / Math.log(figure(ev(b))), 12))],
  ['log 8 base 2', /^log (.+) base (.+)$/i, ([a, b], cx, ev) => num(Math.log(figure(ev(a))) / Math.log(figure(ev(b))))],
  [
    '49 is 7 to the what',
    /^(.+) is (.+?) (?:to (?:the )?what(?: power)?|\^ what)$/i,
    ([a, b], cx, ev) => num(round(Math.log(figure(ev(a))) / Math.log(figure(ev(b))), 12)),
  ],
  [
    'larger of 8 and 12',
    /^(?:the )?(larger|greater|smaller|lesser|max|min|gcd|lcm|average|midpoint|halfway)(?: of| between)? (.+?) and (.+)$/i,
    ([k, a, b], cx, ev) => {
      const A = ev(a),
        C = ev(b);
      k = k.toLowerCase();
      if (A.t === 'date' && C.t === 'date') {
        const [x, y] = inOrder(A, C);
        return /mid|half/.test(k) ? date(midnight((x.ms + y.ms) / 2)) : fail();
      }
      const [x, y] = both(A, C, cx);
      if (k === 'gcd') return num(gcd(plainInt(A), plainInt(C)));
      if (k === 'lcm') return num((plainInt(A) * plainInt(C)) / gcd(x, y));
      const n = /larger|greater|max/.test(k) ? Math.max(x, y) : /smaller|lesser|min/.test(k) ? Math.min(x, y) : (x + y) / 2;
      return A.t === 'pct' && C.t === 'pct' ? pct(n) : num(n, A.u || []);
    },
  ],
  [
    'difference between $5 and $7',
    /^(?:the )?difference between (.*[\d\uE000].*?) and (.*[\d\uE000].*)$/i,
    ([a, b], cx, ev) => {
      const x = ev(a),
        y = ev(b);
      if (x.t === 'date' && y.t === 'date') return between(...inOrder(x, y));
      if (x.t === 'tod' && y.t === 'tod') return clockSpan(x, y);
      const d = plus(y, x, -1, cx);
      return figure(d) < 0 ? plus(x, y, -1, cx) : d;
    },
  ],
  ['half of sqrt(16)', /^half of (.+)$/i, ([a], cx, ev) => times(ev(a), num(2), -1, cx)],
  [
    'square of 5',
    /^(square|cube|double|reciprocal|inverse|negative|abs(?:olute(?: value)?)?|floor|ceil(?:ing)?|factorial) of (.+)$|^(factorial|negative) (.+)$|^(.+) (factorial)$/i,
    ([a, b, c, d, f, g], cx, ev) => {
      const w = (a || c || g).toLowerCase(),
        v = ev(b || d || f);
      need(v.t === 'num');
      if (w === 'square' || w === 'cube') return power(v, num(w === 'cube' ? 3 : 2));
      if (w === 'double') return times(v, num(2), 1, cx);
      if (/^(rec|inv)/.test(w)) return times(num(1), v, -1, cx);
      if (w === 'negative') return { ...v, n: -v.n, parts: undefined };
      return FUNCS[/^abs/.test(w) ? 'abs' : /^ceil/.test(w) ? 'ceil' : w === 'factorial' ? 'fact' : 'floor'](v, cx);
    },
  ],
  [
    'product of 3, 4 and 5',
    /^(product|quotient|difference|ratio|hypotenuse) of (.+?) (?:and|to) (.+)$/i,
    ([w, a, b], cx, ev) => {
      w = w.toLowerCase();
      const list = w === 'product' ? a.split(/,(?!\d{3}(?!\d)) ?|,(?=\s)/) : [a],
        all = [...list.map((x) => ev(x.trim())), ev(b)];
      if (w === 'product') return all.reduce((x, y) => times(x, y, 1, cx));
      if (w === 'difference') {
        if (all.some((v) => v.t !== 'num')) return null;
        const d = plus(all[0], all[1], -1, cx);
        return figure(d) < 0 ? plus(all[1], all[0], -1, cx) : d;
      }
      if (w === 'hypotenuse') {
        const [x, y] = both(all[0], all[1], cx);
        return num(Math.hypot(x, y), all[0].u);
      }
      return times(all[0], all[1], -1, cx);
    },
  ],
  [
    '1 L over 8 hours in ml/hour',
    /^([$€£¥]?[\d.,]+k?(?: \p{L}+)?|\uE000\d+\uE001) over (\S+(?: (?:minutes?|hours?|days?|weeks?|months?|years?))?)$/iu,
    ([a, b], cx, ev) => {
      const x = ev(a),
        y = ev(b);
      return x.t === 'num' && (isPlain(y) ? isPlain(x) || isMoney(x) : isTime(y) && x.u.length && !isTime(x)) ? times(x, y, -1, cx) : null;
    },
  ],
  [
    '500 mg every 6 hours for 2 days',
    /^(.+?) every (\d[\d.]* ?\p{L}+)(?: for (.+))?$/iu,
    ([a, b, c], cx, ev) => {
      const x = ev(a),
        y = ev(b),
        z = c && ev(c);
      if (x.t !== 'num' || !isTime(y) || (z && !isTime(z))) return null;
      return z ? times(x, num(convert(z, y.u, cx).n / y.n), 1, cx) : times(x, y, -1, cx);
    },
  ],
  [
    '5 less than 10',
    /^([$€£¥]?[\d.,]+(?: \p{L}+)?|\uE000\d+\uE001) (more|less|fewer) than (.+)$/iu,
    ([a, w, b], cx, ev) => {
      const x = ev(a),
        y = ev(b);
      return x.t === 'num' && y.t === 'num' ? plus(y, x, /^m/i.test(w) ? 1 : -1, cx) : null;
    },
  ],
  [
    'twice as much as $5',
    /^(?:([\d.]+)(?: times|x)|(twice|half)) as (?:\p{L}+) as (.+)$/iu,
    ([n, w, b], cx, ev) => times(ev(b), num(n ? +n : /^t/i.test(w) ? 2 : 0.5), 1, cx),
  ],
  ['1 in 20', /^(\d+) in (\d+)$/i, ([a, b]) => (+a && +a < +b ? num(+a / +b, [], { as: 'fraction' }) : null)],
  [
    'random between 1 and 1',
    /^random(?: number)? between (.+) and (.+)$/i,
    ([a, b], cx, ev) => {
      const x = figure(ev(a)),
        y = figure(ev(b));
      return num(x === 0 && y === 1 ? Math.random() : x + Math.floor(Math.random() * (y - x + 1)));
    },
  ],
  [
    '10 choose 3',
    /^(.+) (permutation|combination|choose)s?( of)? (.+)$/i,
    ([a, k, of, b], cx, ev) => {
      let n = plainInt(ev(a)),
        r = plainInt(ev(b));
      if (of) [n, r] = [r, n];
      need(r <= n && n <= 170);
      return num(Math.round(fact(n) / fact(n - r) / (k[0].toLowerCase() === 'c' ? fact(r) : 1)));
    },
  ],
  [
    'clamp 34 between 10 and 30',
    /^clamp (.+) (?:between|from) (.+) (?:and|to) (.+)$/i,
    ([a, b, c], cx, ev) => {
      const v = ev(a);
      return 'n' in v ? { ...v, n: Math.min(Math.max(v.n, figure(ev(b))), figure(ev(c))) } : null;
    },
  ],
  [
    'round 21 up to nearest 5',
    /^round (?:(up|down) )?(.+?)(?: (up|down))?(?: to (?:the )?nearest (.+))?$/i,
    ([m, a, k, b], cx, ev) => {
      const mode = (m || k)?.toLowerCase();
      if (!mode && / to \d+ (?:dp|digits?|decimal)/i.test(a)) return ev(a); // round 3.14159 to 2 digits
      if (!mode || /\b(?:to|in|as)\b/i.test(a)) return null;
      return nearest(ev(a), b ? stepOf(b, ev(a), cx, ev) : num(1), mode);
    },
  ],
  [
    '1234 rounded to 2 significant figures',
    /^(?:round )?(.+?)(?: rounded)? to (\d+) (?:sig(?:nificant)?\.? (?:figs?|figures?|digits?)|s\.?f\.?)$/i,
    ([a, k], cx, ev) => {
      const v = ev(a);
      need('n' in v && +k > 0 && +k < 16);
      return { ...v, n: Number(v.n.toPrecision(+k)), parts: undefined };
    },
  ],
  [
    '45.6 rounded to whole number',
    /^(.+) rounded(?: (up|down|off))? to (?:the nearest |an? |nearest )?(?:whole(?: number)?|integer)$/i,
    ([a, m], cx, ev) => nearest(ev(a), num(1), m?.toLowerCase()),
  ],
  [
    '1234.5678 rounded to 2 dp',
    /^(.+) rounded(?: off)? to (\d+ (?:dp|d\.p\.|places|digits?|decimals?|decimal (?:places?|digits?)))$/i,
    ([a, w], cx, ev) => ev(`${a} to ${parseInt(w)} dp`),
  ],
  [
    '-2.5 rounded',
    /^(.+) rounded(?: (up|down))?(?: to (?:the )?nearest (.+))?$/i,
    ([a, m, b], cx, ev) => nearest(ev(a), b ? stepOf(b, ev(a), cx, ev) : num(1), m?.toLowerCase()),
  ],

  [
    'density of milk',
    /^density of (.+)$/i,
    ([a]) => {
      const f = foodIn(a);
      return f && f === a.toLowerCase()
        ? num(DENSITY[f], [
            [units.g, 1],
            [units.mL, -1],
          ])
        : null;
    },
  ],

  // clocks around the world
  [
    'time in Seoul when it is 8am in Madrid',
    new RegExp(`^time in (.+?) (?:when|if|at) (?:it is |it's |it’s )?(${HOLD}) in (.+)$`, 'i'),
    ([to, at, , from], cx, ev) => toTarget(`${at} ${from}`, to, cx, ev),
  ],
  [
    'time in Copenhagen 3 hours from now',
    /^time in (.+?) (\d.*) (from \uE000\d+\uE001|ago)$/i,
    ([z, a, w], cx, ev) => ({ ...shift(date(atZone(z, cx), true), ev(a), /ago/i.test(w) ? -1 : 1), clock: true }),
  ],
  [
    '3 hours ago in London',
    /^(.+) (ago|from \uE000\d+\uE001) in (.+)$/i,
    ([a, w, z], cx, ev) => (zoneOf(z, cx) ? { ...shift(date(atZone(z, cx), true), ev(a), /ago/i.test(w) ? -1 : 1), clock: true } : null),
  ],
  [
    '3pm Tokyo time',
    new RegExp(`^(${HOLD}) ([^/]+? time)$`, 'i'),
    ([at, , from], cx, ev) =>
      cx.vals[+/\d+/.exec(at)![0]].t === 'tod' && zoneOf(from, cx) ? toTarget(`${at} ${from}`, 'here', cx, ev) : null,
  ], // 3pm Tokyo time
  [
    '3pm in New York to Tokyo',
    new RegExp(`^(${HOLD}) in ([^/]+?) (?:to|in) (.+)$`, 'i'),
    ([at, , from, to], cx, ev) =>
      cx.vals[+/\d+/.exec(at)![0]].t === 'tod' && zoneOf(from, cx) && zoneOf(to, cx) ? toTarget(`${at} ${from}`, to, cx, ev) : null,
  ], // 3pm in New York to Tokyo
  ['HST time', /^time in (.+)$|^(.+) time$/i, ([a, b], cx) => ({ ...date(atZone(a || b, cx), true), clock: true })],
  ['date in Tokyo', /^date in (.+)$/i, ([a], cx) => date(midnight(atZone(a, cx)))],
  [
    'time difference between Chicago and Paris',
    /^(?:time )?difference between (.+?) (?:and|&) (.+)$/i,
    ([a, b], cx) => num(Math.abs(atZone(a, cx) - atZone(b, cx)) / 36e5, [[units.h, 1]]),
  ],
  [
    'time difference Athens',
    /^(?:time )?diff(?:erence)?(?: (?:to|with|in|from))? (\p{L}[^\d\uE000]*)$/iu,
    ([a], cx) => {
      const z = zoneOf(a, cx);
      return z ? num((zoneOffset(z, cx.utc) - zoneOffset(cx.zone, cx.utc)) / 60, [[units.h, 1]]) : null;
    },
  ],
  ['current timestamp', /^current timestamp$/i, (_, cx) => num(Math.floor(cx.utc / 1000), [], { raw: true })],

  // calendar
  [
    'hours since midnight',
    /^(\w+) since (\uE000\d+\uE001)$/i,
    ([a, b], cx, ev) => {
      const us = unitExpr(a),
        d = ev(b);
      return d.t === 'tod' && us?.[0][0].time
        ? convert(num(((((cx.now - midnight(cx.now)) / 6e4 - d.min) % 1440) + 1440) % 1440, [[units.min, 1]]), us, cx)
        : null;
    },
  ],
  [
    '8 hours from 9am',
    /^(.+) (after|before|from|since) (.+)$/i,
    ([a, w, b], cx, ev) => {
      const us = unitExpr(a),
        d = ev(b);
      if (d.t === 'tod' && !us && /^(after|before|from)$/i.test(w)) {
        const v = ev(a);
        if (!d.min && /^b/i.test(w)) d.min = 1440;
        return isTime(v) ? plus(d, v, /^b/i.test(w) ? -1 : 1, cx) : null;
      } // 2 hours before 5pm
      need(d.t === 'date');
      if (us && us[0][0].time) {
        const [here, then] = fromNow(us, d, cx);
        w = w.toLowerCase();
        const [from, to] = w === 'before' ? inOrder(here, then) : w === 'since' ? inOrder(then, here) : [then, here];
        return unitsBetween(us, from, to, cx);
      }
      const t = ev(a);
      if (d.time && isTime(t) && t.u[0][0].f >= 86400 && /^\uE000\d+\uE001$/.test(b.trim()) && d.ms === cx.now)
        return shift(date(midnight(d.ms)), t, w.toLowerCase() === 'before' ? -1 : 1);
      return isTime(t) ? shift(d, t, w.toLowerCase() === 'before' ? -1 : 1) : null;
    },
  ],
  [
    '90 days ago',
    /^(.+) ago$/i,
    ([a], cx, ev) => {
      const v = ev(a),
        fine = isTime(v) && !v.parts?.some(([, u]) => u.f >= DAY / 1000) && v.u[0][0].f < DAY / 1000;
      return shift(fine ? date(cx.now, true) : date(midnight(cx.now)), v, -1);
    },
  ],
  [
    'days left in 2026',
    new RegExp(`^(\\w+) (?:left|remaining) in (?:(?:the|this) (year|month)|(?:${MON} ?)?((?:19|20)\\d\\d)?)$`, 'i'),
    ([a, p, m, y], cx) => {
      const us = unitExpr(a),
        d = new Date(cx.now),
        month = /month/i.test(p) ? d.getUTCMonth() : m ? monthIndex(m) : null;
      if (!us?.[0][0].time || !(p || m || y)) return null;
      let year = +y || d.getUTCFullYear();
      if (m && !y && month !== null && month < d.getUTCMonth()) year++;
      const end = date(month === null ? Date.UTC(year, 11, 31) : Date.UTC(year, month + 1, 0)); // today is not one of the days left
      if (end.ms + DAY <= cx.now) fail('already over');
      return unitsBetween(us, date(cx.now), end, cx);
    },
  ],
  [
    'years since 1990',
    /^years since ((?:19|20)\d\d)$/i,
    ([y], cx) => convert(between(date(Date.UTC(+y, 0, 1)), date(cx.now)), [[units.year, 1]], cx),
  ],
  [
    'time until March 1 2027',
    /^time (?:since|until|till) (.+)$/i,
    ([a], cx, ev) => {
      const d = ev(a);
      return d.t === 'date' ? between(date(cx.now), d) : null;
    },
  ],
  ['is 2028 a leap year', /^is ((?:1[6-9]|2\d)\d\d) an? leap year$/i, ([y]) => bool(+y % 4 === 0 && (+y % 100 !== 0 || +y % 400 === 0))],
  [
    'years to 2031',
    /^years (?:until|till|to) ((?:19|20)\d\d)$/i,
    ([y], cx) => convert(between(date(cx.now), date(Date.UTC(+y, 0, 1))), [[units.year, 1]], cx),
  ],
  [
    'days until Q4',
    /^(\w+) (?:until|till|to) (.+)$/i,
    ([a, b], cx, ev) => {
      const us = unitExpr(a),
        whole = /^time$/i.test(a);
      if (!whole && !us?.[0][0].time) return null;
      let d = ev(b);
      if (d.t === 'tod') {
        const ms = midnight(cx.now) + d.min * 6e4;
        d = date(ms < cx.now ? ms + DAY : ms, true);
      } // hours until 5pm
      if (whole) return d.t === 'date' ? between(date(cx.now, d.time), d) : null;
      return us && d.t === 'date' ? spanIn(us, ...fromNow(us, d, cx), cx) : fail();
    },
  ],
  [
    'days from Dec 28 to Jan 3',
    /^(\w+) (?:between|from) (.+?) (?:and|to|until) (.+)$/i,
    ([a, b, c], cx, ev) => {
      const us = unitExpr(a);
      if (!us?.[0][0].time) return null;
      const x = ev(b),
        y = ev(c);
      if (x.t === 'tod' && y.t === 'tod') return convert(clockSpan(x, y), us, cx);
      return x.t === 'date' && y.t === 'date' ? spanIn(us, x, y, cx) : fail();
    },
  ],
  // days in June, work hours in Q1 2027, workdays in 2026
  [
    'days in 2026',
    new RegExp(`^(\\w+) in (?:q([1-4])|${MON})?(?:,? ?((?:19|20)\\d\\d))?$`, 'i'),
    ([a, q, m, y], cx) => {
      const us = unitExpr(a);
      if (!us?.[0][0].time || !(q || m || y)) return null;
      const year = +y || new Date(cx.now).getUTCFullYear(),
        first = q ? +q * 3 - 3 : m ? monthIndex(m) : 0;
      return unitsBetween(us, date(Date.UTC(year, first, 1)), date(Date.UTC(year, first + (q ? 3 : m ? 1 : 12), 1)), cx);
    },
  ],
  [
    'week number',
    /^week (?:number|of (?:the )?year)(?: (?:on )?(.+))?$/i,
    ([a], cx, ev) => {
      const d = a ? ev(a) : date(cx.now);
      return d.t === 'date' ? num(weekNumber(d.ms)) : null;
    },
  ],
  [
    'day number on April 20, 2028',
    /^day (?:number|of (?:the )?year)(?: (?:(?:on|for) )?(.+))?$/i,
    ([a], cx, ev) => {
      const d = a ? ev(a) : date(cx.now);
      return d.t === 'date' ? num(Math.floor((d.ms - Date.UTC(new Date(d.ms).getUTCFullYear(), 0, 1)) / DAY) + 1) : null;
    },
  ],
  [
    'days this month',
    /^day of (?:the )?month(?: (?:on|for) (.+))?$/i,
    ([a], cx, ev) => {
      const d = a ? ev(a) : date(cx.now);
      return d.t === 'date' ? num(new Date(d.ms).getUTCDate()) : null;
    },
  ],
  [
    'month of March 3 2027',
    /^(month|year|quarter) of (.+)$/i,
    ([w, a], cx, ev) => {
      const d = ev(a);
      if (d.t !== 'date') return null;
      const t = new Date(d.ms);
      return /^m/i.test(w)
        ? text(cap(MONTHS[t.getUTCMonth()]))
        : num(/^y/i.test(w) ? t.getUTCFullYear() : Math.floor(t.getUTCMonth() / 3) + 1, [], { raw: true });
    },
  ],
  [
    'day of the week on July 4, 1976',
    /^(?:(?:(?:what |which )?(?:day of (?:the )?week|weekday)(?: is)?)(?: on)?|(?:what )?day (?:is|on)) (.+)$/i,
    ([a], cx, ev) => {
      const d = ev(a);
      return d.t === 'date' ? text(cap(DAYS[new Date(d.ms).getUTCDay()])) : null;
    },
  ],
  [
    'days in a year',
    /^(\S+(?: \S+)?) (?:in) (.+)$/iu,
    ([a, b], cx, ev) => {
      const us = /in /.test(a) || !/^[\p{L}°]/u.test(a) ? null : unitExpr(a);
      return us && !/\//.test(b) ? convert(ev(b), us, cx) : null;
    },
  ],

  // running pace: 8 km in 44 min
  [
    '5k in 27:30',
    /^(.*\d.*) in (.*\d.*)$/i,
    ([a, b], cx, ev) => {
      if (unitExpr(b) || / (?:in|to|as) /.test(b)) return null;
      const ran = /^(.*?)(\d+) ?(k|km|mi|miles?)$/i.exec(a),
        clock = /^(\d+):([0-5]\d)$/.exec(
          b.replace(new RegExp(HOLD), (r, i) => {
            const v = cx.vals[i];
            return v.t === 'tod' && v.plain ? `${Math.floor(v.min / 60)}:${String(v.min % 60).padStart(2, '0')}` : r;
          }),
        );
      if (ran && clock)
        return num(
          (+clock[1] + +clock[2] / 60) / +ran[2],
          [
            [units.min, 1],
            [/^k/i.test(ran[3]) ? units.km : units.mi, -1],
          ],
          { pace: true },
        ); // 5k in 27:30
      const d = ev(a),
        t = ev(b);
      return d.t === 'num' && d.n > 0 && key(dims(d.u)) === 'L1' && isTime(t)
        ? convert(t, [[units.s, 1]], cx).n < 10 * d.n
          ? combine(d, convert(t, [[units.s, 1]], cx), -1, cx)
          : num(
              convert(t, [[units.min, 1]], cx).n / d.n,
              [
                [units.min, 1],
                [d.u[0][0], -1],
              ],
              { pace: true },
            )
        : null;
    },
  ],

  // conversions, last " in / to / as " first
  [
    '0 K in C',
    /^(.+) (?:in|into|to|as) (.+?)$/i,
    ([a, w], cx, ev) => {
      const food = foodIn(a);
      if (food && !(LIQUID.test(food) && /\d ?(?:oz|ounces?)\b/i.test(a) && key(dims(unitExpr(w) || [])) === 'L3'))
        cx.density = DENSITY[food]; // 8 oz of milk is a measure, not a weight
      try {
        return toTarget(a, w, cx, ev);
      } finally {
        cx.density = undefined;
      }
    },
    true,
  ],
  [
    '9am to 5pm × 5',
    new RegExp(`^(${HOLD} (?:to|until|till|-) ${HOLD}) ?([×*/]) ?([$€£¥]?\\d[\\d.,]*|${HOLD})$`, 'i'),
    ([a, , , op, n], cx, ev) => {
      const v = ev(a),
        k = ev(n);
      return isTime(v) && v.span && isMoney(k) && op !== '/'
        ? times(convert(v, [[units.day, 1]], cx), k, 1, cx)
        : isTime(v) && !v.span && isPlain(k)
          ? times(v, k, op === '/' ? -1 : 1, cx)
          : null;
    },
  ], // 9am to 5pm × 5
  [
    '$20 to $30',
    /^(.+?) (to|through) (.+)$/i,
    ([a, w, b], cx, ev) => {
      const x = ev(a),
        y = ev(b);
      if (x.t === 'date' && y.t === 'date') {
        const [from, to] = inOrder(x, y);
        return between(from, /through/i.test(w) ? date(to.ms + DAY) : to);
      }
      if (x.t === 'tod' && y.t === 'tod') return clockSpan(x, y);
      const yr = (v: Value): v is Plain => isPlain(v) && Number.isInteger(v.n) && v.n > 1000 && v.n < 3000;
      if (yr(x) && yr(y)) return num(Math.abs(y.n - x.n), [[units.year, 1]]);
      return w.toLowerCase() === 'to' && x.t === 'num' && y.t === 'num' && isPlain(x) === isPlain(y) && !x.loose && !y.loose
        ? plus(y, x, -1, cx)
        : null; // 500 to 3000 is 2,500
    },
  ],

  // rates
  [
    '100 miles at 25 mpg at $4/gal',
    /^(.+?) (?:at|@) (.+?) (?:at|@) (.+)$/i,
    ([a, b, c], cx, ev) => {
      const v = ev(`${a} at ${b}`);
      return ev(`${hold(v, cx)} at ${c}`);
    },
  ], // 100 miles at 25 mpg at $4/gal
  [
    '59 min at 2x',
    /^(time saved )?(?:on |for |over )?(.+?) (?:at|@) (.+)$/i,
    ([saved, a, b], cx, ev) => {
      // playback speed: 1 hour at 1.5x
      const x = ev(a),
        y = ev(b);
      if (!isTime(x) || y.t !== 'mult') return null;
      need(y.n > 0);
      const n = saved ? x.n - x.n / y.n : x.n / y.n;
      return num(n, x.u, { parts: spanParts(Math.round(n * x.u[0][0].f)) });
    },
  ],
  [
    '500 W for 2 hours at $0.15/kWh',
    /^(.+?) for (.+?) (?:at|@) (.+ ?\/ ?[kMG]?Wh)$/i,
    ([a, b, c], cx, ev) => {
      const v = ev(`${a} for ${b}`);
      return ev(`${hold(v, cx)} at ${c}`);
    },
  ],
  [
    '$200/month until March 31',
    /^(.+?) (?:until|till|through) (\uE000\d+\uE001)$/i,
    ([a, b], cx, ev) => {
      if (cx.vals[+/\d+/.exec(b)![0]].t !== 'date' || unitExpr(a)) return null;
      const x = ev(a);
      return isRate(x) && isMoney({ ...x, u: x.u.slice(0, 1) }) ? ev(`${a} from ${hold(date(midnight(cx.now)), cx)} to ${b}`) : null;
    },
  ], // $200/month until Dec 31
  [
    '$200/month until March 31',
    /^(.+?) (?:from |between |)(\uE000\d+\uE001) (?:to|and|until|through) (\uE000\d+\uE001)$/i,
    ([a, b, c], cx, ev) => {
      if (unitExpr(a)) return null;
      const x = ev(a),
        t = ev(`${b} to ${c}`);
      return isRate(x) && isTime(t) ? times(x, t.span ? convert(t, [[units.day, 1]], cx) : t, 1, cx) : null;
    },
  ], // $20/day from Mar 1 to Mar 15
  [
    '500 W for 2 hours',
    /^(.+?) for (.+)$/i,
    ([a, b], cx, ev) => {
      const x = ev(a),
        y = ev(b);
      return isTime(y) && (isRate(x) || (x.t === 'num' && key(dims(x.u)) === key(units.W.dim))) ? times(x, y, 1, cx) : null;
    },
  ],
  [
    '3 beers at $6',
    /^(.+?) (?:at|@) (.+)$/i,
    ([a, b], cx, ev) => {
      const x = ev(a),
        y = ev(b);
      if ((isPlain(x) || x.u?.[0]?.[0].id === 'night') && isMoney(y)) return times(x, y, 1, cx); // 4 nights at $135
      if (isPlain(x) && isRate(y) && y.u.length === 1 && y.u[0][0].time && y.u[0][1] === -1) return times(x, y, -1, cx); // 300 pages at 30 pages per hour
      if (
        x.t === 'num' &&
        x.u.length === 1 &&
        x.u[0][1] === 1 &&
        isMoney(y) &&
        !isMoney(x) &&
        !['min', 's'].includes(x.u[0][0].id) &&
        !x.parts
      )
        return num(x.n * y.n, y.u); // 5 days at $80
      if (isRate(x) && y.t === 'num' && y.u.length === 1 && x.u.some(([u, p]) => p === -1 && sameDim([[u, 1]], y.u)))
        return times(x, y, 1, cx); // 5 mg/kg at 70 kg
      if (x.t !== 'num' || !x.u.length || !isRate(y)) return null;
      const top = y.u.filter(([, p]) => p > 0);
      const low = y.u.filter(([, p]) => p < 0),
        days =
          sameDim(
            top,
            low.map(([u, p]) => [u, -p]),
          ) && x.u[0][0] !== top[0][0]; // 30 days at 5 hours/day
      return sameDim(x.u, top) && !days ? times(x, y, -1, cx) : times(x, y, 1, cx);
    },
  ],
];
// Hours, minutes and seconds run from this moment to the start of that day; days and longer run date to date.
const fromNow = (us: Term[], d: DateValue, cx: Cx): [DateValue, DateValue] => {
  const fine = us[0][0].f < DAY / 1000;
  return [date(cx.now, fine), fine ? { ...d, time: true } : d];
};
const spanIn = (us: Term[], a: DateValue, b: DateValue, cx: Cx) => unitsBetween(us, ...inOrder(a, b), cx);
function unitsBetween(us: Term[], a: DateValue, b: DateValue, cx: Cx) {
  const d = between(a, b),
    days = () => workdays(...d.span!);
  const id = us[0][0].id;
  return id === 'workday' ? num(days(), us) : id === 'workhour' ? num(days() * dayHours, us) : convert(d, us, cx);
}
