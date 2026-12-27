import { HOLIDAY, findHoliday } from '../holidays.ts';
import { units } from '../units.ts';
import { DAYS, midnight, ymd, monthIndex, MON, CALENDAR } from './dates.ts';
import { hold, HOLD } from './placeholders.ts';
import { date, DAY, fail, num, type Value, lookup, type DateValue } from './values.ts';
import type { Rule } from './rules.ts';
import type { Cx } from './context.ts';

const HOLIDAYS = new RegExp(
  `(^\\s*|\\b(?:until|till|to|before|after|since|from|between|and|on|through)\\s+|[-+(]\\s*)(${HOLIDAY})(?:\\s+(\\d{4}))?(?=\\s*(?:$|[-+)])|\\s+(?:to|until|till|and|through|at|in|as)\\b)`,
  'gi',
);
const WEEKDAY = DAYS.join('|'),
  dayName = `(${WEEKDAY})`;
const LATER =
  '(?= ?[-+] ?\\d+ ?(?:(?:work|business )?days?|weekdays?|weeks?|months?|years?)\\b| ?[-–] ?\\d{1,2}/\\d{1,2}/\\d\\d(?!\\d)| (?:to|until|till|through) )';
const RANGE = '(\\d{1,2})(?:st|nd|rd|th)?\\s*(-|–|to|until|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?';
const POINT = '(?<=\\b(?:until|till|since|before|after)\\s+)';
const ENDS = '(?=\\s*$|\\s*[-+]\\s*[\\d\uE000]|\\s+(?:to|until|till|in|as)\\s)';

const yearNow = (cx: Cx) => new Date(cx.now).getUTCFullYear(),
  dayNow = (cx: Cx) => midnight(cx.now);
const put = (cx: Cx, v: Value | null, raw: string) => (v ? hold(v, cx) : raw);
// A date without a year is in this one, and can move to the next.
const dated = (cx: Cx, y: string, m: string, d: string) => {
  const v = ymd(y ? +y : yearNow(cx), monthIndex(m), +d);
  return v && !y ? { ...v, yearless: true } : v;
};
// A number over 12 can only be the day, whatever the usual order.
const either = (y: number, a: string, b: string, dayFirst?: boolean) =>
  dayFirst ? ymd(y, +b - 1, +a) || ymd(y, +a - 1, +b) : ymd(y, +a - 1, +b) || ymd(y, +b - 1, +a);
const short = (cx: Cx, a: string, b: string) => {
  const v = either(yearNow(cx), a, b, cx.dayFirst);
  return v && { ...v, yearless: true };
};
const from1st = (y: number, m: number, year?: string): DateValue => ({ ...date(Date.UTC(y, m, 1)), ...(!year && { yearless: true }) });
const ahead = (cx: Cx, d: string, from = dayNow(cx)) => from + ((DAYS.indexOf(d.toLowerCase()) - new Date(from).getUTCDay() + 7) % 7) * DAY;
const inWeek = (cx: Cx, d: string, k: number) =>
  hold(date(dayNow(cx) + (k * 7 + ((DAYS.indexOf(d.toLowerCase()) + 6) % 7) - ((new Date(dayNow(cx)).getUTCDay() + 6) % 7)) * DAY), cx);

export const DATES: Rule[] = [
  [
    '2026-01-10',
    /\b(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?\b/g,
    (cx, r, y, m, d, H, Mi, S) => {
      const v = ymd(+y, +m - 1, +d);
      return put(cx, v && H ? date(v.ms + ((+H * 60 + +Mi) * 60 + +(S || 0)) * 1000, true) : v, r);
    },
  ],
  [
    '3/20/2027 + 1 day',
    /(?<![\d./-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(?![\d./-])/g,
    (cx, r, a, sep, b, y) => put(cx, either(+y, a, b, cx.dayFirst || sep === '.'), r),
  ],
  [
    '2027/3/20 + 1 day',
    /(?<![\d./-])((?:19|20)\d\d)([/.-])(\d{1,2})\2(\d{1,2})(?![\d./-])/g,
    (cx, r, y, sep, m, d) => put(cx, ymd(+y, +m - 1, +d), r),
  ],
  [
    '3/4/27 + 10 days',
    new RegExp(
      `(?<![\\d./-])(\\d{1,2})/(\\d{1,2})/(\\d\\d)(?![\\d./])(?:${LATER}|(?<=(?:\\b(?:to|until|till|through|before|after|since|from|and) |\\d ?[-–] ?)\\d{1,2}/\\d{1,2}/\\d\\d))`,
      'gi',
    ),
    (cx, r, a, b, y) => put(cx, either(2000 + +y, a, b, cx.dayFirst), r),
  ],
  [
    '3/4 + 10 days',
    /(?<![\d./$€£¥])(\d{1,2})\/(\d{1,2})(?= ?[-+] ?\d+ ?(?:(?:work|business )?days?|weekdays?|weeks?|months?|years?)\b)/gi,
    (cx, r, a, b) => put(cx, short(cx, a, b), r),
  ],
  [
    'days from 3/4 to 3/20',
    /(?<=\b(?:from|between) )(\d{1,2})\/(\d{1,2}) (to|and|until|till|through) (\d{1,2})\/(\d{1,2})(?![\d/.])/gi,
    (cx, r, a, b, w, c, d) => {
      const x = short(cx, a, b),
        y = short(cx, c, d);
      return x && y ? `${hold(x, cx)} ${w} ${hold(y, cx)}` : r;
    },
  ],
  [
    '4-Mar-2027',
    new RegExp(`(?<![\\d-])(\\d{1,2})-${MON}-(\\d{4}|\\d\\d)(?![\\d-])`, 'gi'),
    (cx, r, d, m, y) => put(cx, ymd(+y < 100 ? 2000 + +y : +y, monthIndex(m), +d), r),
  ],
  [
    '2027 March 4',
    new RegExp(`(?<![\\d.,$€£¥])((?:19|20)\\d\\d) ${MON} (\\d{1,2})(?:st|nd|rd|th)?(?![\\d:.,]*\\d)`, 'gi'),
    (cx, r, y, m, d) => put(cx, ymd(+y, monthIndex(m), +d), r),
  ],
  [
    '03/2027 + 2 months',
    /(?<![\d./])(0[1-9]|1[0-2]|[1-9](?= ?[-+/\d ]*\d* ?[-+] ?\d+ (?:month|year|week|day)))\/((?:19|20)\d\d)(?![\d/])/gi,
    (cx, r, m, y) => (/^\d\//.test(r) || r[0] === '0' ? hold({ ...ymd(+y, +m - 1, 1)!, monthly: true }, cx) : r),
  ],
  // one year at the end of a range belongs to both days: Mar 1 – Mar 15 2027
  [
    'Mar 1 - Mar 15 2027',
    new RegExp(
      `\\b${MON} (\\d{1,2})(?:st|nd|rd|th)? ?(-|–|to|until|through) ?${MON} (\\d{1,2})(?:st|nd|rd|th)?,? ((?:19|20)\\d\\d)\\b`,
      'gi',
    ),
    (cx, r, m, a, w, n, b, y) => {
      const to = ymd(+y, monthIndex(n), +b),
        from = ymd(+y, monthIndex(m), +a);
      return to && from ? `${hold(from.ms > to.ms ? ymd(+y - 1, monthIndex(m), +a) || from : from, cx)} to ${hold(to, cx)}` : r;
    },
  ],
  // the third Thursday in November 2027
  [
    'third Thursday in November 2027',
    new RegExp(
      `\\b(?:the )?(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th) (${DAYS.join('|')}) (?:of|in) (?:${MON}(?:,? ((?:19|20)\\d\\d))?|(?:(this|next|last|the) )?month)\\b(?! \\d)`,
      'gi',
    ),
    (cx, r, nth, d, m, y, rel) => {
      const n = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: 0 }[nth.toLowerCase()] ?? parseInt(nth),
        k = DAYS.indexOf(d.toLowerCase()),
        now = new Date(dayNow(cx)),
        at = m
          ? Date.UTC(+y || yearNow(cx), monthIndex(m), 1)
          : Date.UTC(yearNow(cx), now.getUTCMonth() + ({ next: 1, last: -1 }[rel?.toLowerCase()] || 0), 1),
        one = new Date(at),
        end = new Date(Date.UTC(one.getUTCFullYear(), one.getUTCMonth() + 1, 0));
      const day = n ? 1 + ((k - one.getUTCDay() + 7) % 7) + (n - 1) * 7 : end.getUTCDate() - ((end.getUTCDay() - k + 7) % 7);
      return day > end.getUTCDate() ? fail('no such day') : hold({ ...date(at + (day - 1) * DAY), ...(m && !y && { yearless: true }) }, cx);
    },
  ],
  [
    'Dec 1 - 45 miles',
    new RegExp(
      `\\b${MON}\\s+${RANGE}(?:,?\\s+(\\d{4}))?(?![\\d:.,/%]*\\d|\\s*(?:%|[/×*]|${MON}|am\\b|pm\\b|(?:work|business )?days?\\b|nights?\\b|weeks?\\b|months?\\b|years?\\b|h(?:ou)?rs?\\b|min))`,
      'gi',
    ),
    (cx, r, m, a, w, b, y = '') => (+a < +b ? `${m} ${a} ${y} ${w} ${m} ${b} ${y}` : r),
  ],
  [
    '20-27 April 2027 in days',
    new RegExp(`(?<![\\d.]|${MON}\\s+)${RANGE}\\s+${MON}(?:,?\\s+(\\d{4}))?(?!\\p{L}|\\s*\\d)`, 'giu'),
    (cx, r, _, a, w, b, m, y = '') => (+a < +b ? `${m} ${a} ${y} ${w} ${m} ${b} ${y}` : r),
  ],
  [
    '13 March 23',
    new RegExp(
      `(?<![\\d.])(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\s+'?(\\d\\d)(?=\\s*(?:$|[-+)])|\\s+(?:to|until|till|and|through|at|in|as)\\b)`,
      'gi',
    ),
    (cx, r, d, m, y) => put(cx, ymd(2000 + +y, monthIndex(m), +d), r),
  ],
  [
    'March 13 23',
    new RegExp(`\\b${MON}\\s+(\\d{1,2}),?\\s+'?(\\d\\d)(?=\\s*(?:$|[-+)]\\s*(?!\\d*%)))`, 'gi'),
    (cx, r, m, d, y) => put(cx, ymd(2000 + +y, monthIndex(m), +d), r),
  ],
  [
    'June 5',
    new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?![\\d:.,]*\\d|\\s*(?:am|pm)\\b)`, 'gi'),
    (cx, r, m, d, y) => put(cx, dated(cx, y, m, d), r),
  ],
  [
    '12 March 2027',
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}(?:,?\\s+(\\d{4}))?\\b`, 'gi'),
    (cx, r, d, m, y) => put(cx, dated(cx, y, m, d), r),
  ],
  [
    'June to September',
    new RegExp(`\\b${MON}(?:,? (\\d{4}))?\\s+(to|until|till)\\s+${MON}(?:,? (\\d{4}))?\\b(?!\\s*\\d)`, 'gi'),
    (cx, r, m, y, w, m2, y2) =>
      `${hold(from1st(+(y || y2) || yearNow(cx), monthIndex(m), y || y2), cx)} ${w} ${hold(from1st(+y2 || yearNow(cx), monthIndex(m2), y2), cx)}`,
  ],
  [
    'days until April',
    new RegExp(`${POINT}${MON}(?:,? (\\d{4}))?\\b(?!\\s*\\d)`, 'gi'),
    (cx, r, m, y) => hold(from1st(+y || yearNow(cx), monthIndex(m), y), cx),
  ],
  [
    'days until Q4',
    new RegExp(`${POINT}q([1-4])(?:,? (\\d{4}))?\\b`, 'gi'),
    (cx, r, q, y) => hold(from1st(+y || yearNow(cx), +q * 3 - 3, y), cx),
  ],
  [
    'days until next year',
    new RegExp(`${POINT}(next|last|this)\\s+(week|month|quarter|year)\\b`, 'gi'),
    (cx, r, w, u) => {
      const k = lookup({ next: 1, last: -1, this: 0 }, w.toLowerCase())!,
        d = new Date(dayNow(cx)),
        m = d.getUTCMonth();
      u = u.toLowerCase();
      return hold(
        date(
          u === 'week'
            ? dayNow(cx) + (k * 7 - ((d.getUTCDay() + 6) % 7)) * DAY
            : u === 'year'
              ? Date.UTC(yearNow(cx) + k, 0, 1)
              : Date.UTC(yearNow(cx), u === 'month' ? m + k : (Math.floor(m / 3) + k) * 3, 1),
        ),
        cx,
      );
    },
  ],
  [
    'June 2013',
    new RegExp(`(?<!\\bin\\s)\\b${MON}\\s+((?:19|20)\\d\\d)\\b(?![,.]?\\d)`, 'gi'),
    (cx, r, m, y) => put(cx, { ...ymd(+y, monthIndex(m), 1)!, monthly: true }, r),
  ],
  // holiday names, only where a date belongs, so "Christmas dinner $80" stays a plain amount
  [
    'Easter 2027',
    HOLIDAYS,
    (cx, r, before, name, y) => {
      const holiday = findHoliday(name)!,
        ms = holiday(y ? +y : yearNow(cx));
      return ms === null ? r : before + hold(y ? date(ms) : { ...date(ms), yearless: true, holiday }, cx);
    },
  ],
  [
    'the day after tomorrow',
    /\b(?:the )?day (after tomorrow|before yesterday)\b/gi,
    (cx, r, w) => hold(date(dayNow(cx) + (/^a/i.test(w) ? 2 : -2) * DAY), cx),
  ],
  [
    'Friday to Monday',
    new RegExp(`^\\s*(${WEEKDAY})\\s*(to|until|till|through|-|–)\\s*(${WEEKDAY})(?=\\s*$|\\s+(?:in|as) )`, 'i'),
    (cx, r, a, w, b) =>
      `${hold(date(ahead(cx, a)), cx)} ${w === '-' || w === '–' ? 'to' : w} ${hold(date(ahead(cx, b, ahead(cx, a))), cx)}`,
  ],
  [
    'Friday after next',
    new RegExp(`\\b(${WEEKDAY}) after next\\b`, 'gi'),
    (cx, r, d) => hold(date(ahead(cx, d, dayNow(cx) + DAY) + 7 * DAY), cx),
  ],
  [
    'days until friday',
    new RegExp(`(?<=\\b(?:from|after|before|until|till|between|and)\\s+)(${WEEKDAY})\\b(?!\\s+(?:next|last|this|at|in|\\d))`, 'gi'),
    (cx, r, d) => hold(date(ahead(cx, d)), cx),
  ],
  ['days since Monday', new RegExp(`(?<=\\bsince\\s+)(${WEEKDAY})\\b`, 'gi'), (cx, r, d) => hold(date(ahead(cx, d) - 7 * DAY), cx)],
  [
    'end of month',
    /\b(?:the )?(start|beginning|first(?: day)?|end|last day|\d{1,2}(?:st|nd|rd|th)) of (?:(the|this|next|last) )?(month|quarter|year)\b/gi,
    (cx, r, at, which, u) => {
      const k = { next: 1, last: -1 }[which?.toLowerCase()] || 0,
        d = new Date(dayNow(cx)),
        y = d.getUTCFullYear(),
        n = CALENDAR[u.toLowerCase()]!,
        m = (Math.floor(d.getUTCMonth() / n) + k) * n,
        day = parseInt(at);
      if (day) {
        const v = date(Date.UTC(y, m, day));
        return n === 1 && new Date(v.ms).getUTCDate() === day ? hold(v, cx) : r;
      }
      return hold(date(/^(end|last)/i.test(at) ? Date.UTC(y, m + n, 0) : Date.UTC(y, m, 1)), cx);
    },
  ],
  [
    'end of March',
    new RegExp(`\\b(?:the )?(start|beginning|first day|end|last day) of ${MON}(?:,? (\\d{4}))?\\b(?! ?\\d)`, 'gi'),
    (cx, r, at, m, y) =>
      hold(
        date(/^(end|last)/i.test(at) ? Date.UTC(+y || yearNow(cx), monthIndex(m) + 1, 0) : Date.UTC(+y || yearNow(cx), monthIndex(m), 1)),
        cx,
      ),
  ],
  [
    'last day of February 2028',
    /\b(?:the )?(start|beginning|first day|end|last day) of \uE000(\d+)\uE001/gi,
    (cx, r, at, i) => {
      const v = cx.vals[+i];
      if (v.t !== 'date' || !v.monthly) return r;
      const d = new Date(v.ms);
      return hold(date(/^(end|last)/i.test(at) ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) : v.ms), cx);
    },
  ],
  [
    'today to',
    /\b(today|tomorrow|yesterday|now)\b/gi,
    (cx, r, w) => {
      w = w.toLowerCase();
      return w === 'now'
        ? hold(date(cx.now, true), cx)
        : hold(date(dayNow(cx) + lookup({ today: 0, tomorrow: 1, yesterday: -1 }, w)! * DAY), cx);
    },
  ],
  [
    'Friday last week 3pm + 4 days',
    new RegExp(`\\b${dayName}\\s+(next|last|this)\\s+week\\b`, 'gi'),
    (cx, r, d, w) => inWeek(cx, d, lookup({ next: 1, last: -1, this: 0 }, w.toLowerCase())!),
  ],
  ['Monday in 3 weeks', new RegExp(`\\b${dayName}\\s+in\\s+(\\d{1,3})\\s+weeks?\\b`, 'gi'), (cx, r, d, k) => inWeek(cx, d, +k)],
  [
    'sat 5pm',
    /\b(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b(?=\s+(?:at\s+)?\d{1,2}(?::\d\d)?\s*(?:am|pm)\b)/gi,
    (cx, r) => DAYS.find((d) => d.startsWith(r.toLowerCase().slice(0, 3)))!,
  ],
  [
    'sat 5pm',
    new RegExp(
      `(?<!\\b(?:next|last|this)\\s+)\\b${dayName}(?=\\s+(?:at\\s+)?\\d{1,2}(?::\\d\\d)?\\s*(?:am|pm)\\b(?!\\s*(?:-|–|to\\b)\\s*\\d))`,
      'gi',
    ),
    (cx, r, d, at, all) => {
      // on a Saturday evening, "sat 5pm" is next week's
      const [, h, m, ap] = /^\s+(?:at\s+)?(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(all.slice(+at + r.length))!;
      return `${dayNow(cx) + (((+h % 12) + (/p/i.test(ap) ? 12 : 0)) * 60 + +(m || 0)) * 6e4 < cx.now ? 'next' : 'this'} ${d}`;
    },
  ],
  [
    'days until 9/12',
    /(?<=\b(?:until|till|since|before|after)\s)(\d{1,2})\/(\d{1,2})(?![\d/.])/gi,
    (cx, r, a, b) => {
      const v = cx.dayFirst ? ymd(yearNow(cx), +b - 1, +a) : ymd(yearNow(cx), +a - 1, +b);
      return put(cx, v && { ...v, yearless: true }, r);
    },
  ],
  [
    '2 mondays from now',
    new RegExp(`\\b(\\d{1,3}) (${DAYS.join('|')})s? (?:from (?:now|today|\uE000(\\d+)\uE001)|(ago))(?![\\p{L}\\d])`, 'giu'),
    (cx, r, n, d, i, ago) => {
      const v = i ? cx.vals[+i] : date(cx.now);
      if (v.t !== 'date') return r;
      const from = midnight(v.ms),
        k = DAYS.indexOf(d.toLowerCase()) - new Date(from).getUTCDay();
      return +n ? hold(date(from + (ago ? (k < 0 ? k : k - 7) - 7 * (+n - 1) : (k > 0 ? k : k + 7) + 7 * (+n - 1)) * DAY), cx) : r;
    },
  ],
  [
    'sat 5pm',
    new RegExp(`\\b(next|last|this)\\s+(${DAYS.join('|')})\\b`, 'gi'),
    (cx, r, w, d) => {
      let k = DAYS.indexOf(d.toLowerCase()) - new Date(dayNow(cx)).getUTCDay();
      w = w.toLowerCase();
      if (w === 'last') {
        if (k >= 0) k -= 7;
      } else if (k < 0 || (w === 'next' && k === 0)) k += 7;
      return hold(date(dayNow(cx) + k * DAY), cx);
    },
  ],
  [
    'Monday + 3 days',
    new RegExp(`(?<=^\\s*|\\(\\s*)${dayName}${ENDS}`, 'i'),
    (cx, r, d) => hold(date(dayNow(cx) + ((DAYS.indexOf(d.toLowerCase()) - new Date(dayNow(cx)).getUTCDay() + 7) % 7) * DAY), cx),
  ],
  [
    'next year',
    new RegExp(`^\\s*(next|last|this)\\s+(week|month|year)${ENDS}`, 'i'),
    (cx, r, w, u) => {
      const k = lookup({ next: 1, last: -1, this: 0 }, w.toLowerCase())!,
        m = new Date(dayNow(cx)).getUTCMonth();
      u = u.toLowerCase();
      return hold(
        u === 'week'
          ? date(dayNow(cx) + 7 * k * DAY)
          : u === 'year'
            ? num(yearNow(cx) + k, [], { raw: true })
            : { ...date(Date.UTC(yearNow(cx), m + k, 1)), monthly: true },
        cx,
      );
    },
  ],
  [
    '09:05:03 P.M.',
    /\b(\d{1,2}):(\d\d):(\d\d)\s*(am|pm)\b/gi,
    (cx, r, h, m, x, ap) =>
      +h > 12 || +h < 1 ? r : hold({ t: 'tod', min: ((+h % 12) + (/pm/i.test(ap) ? 12 : 0)) * 60 + +m + +x / 60 }, cx),
  ],
  [
    'noon + 3 hours',
    /(^\s*|[-+(]\s*|\b(?:to|from|until|till|since|between|and|at|is|when|before|after)\s+|\uE001\s*)(noon|midday|midnight)\b(?=\s*(?:$|[-+)\uE000])|\s+(?:to|until|till|and|in|on|as|when|tomorrow|today)\b)/gi,
    (cx, r, before, w) => before + hold({ t: 'tod', min: /night/i.test(w) ? 0 : 720 }, cx),
  ],
  [
    '00:00:03',
    /\b(\d{1,2}):(\d\d):(\d\d(?:\.\d+)?)\b/g,
    (cx, r, h, m, x) => hold(num(+h * 3600 + +m * 60 + +x, [[units.s, 1]], { lap: true }), cx),
  ],
  [
    '4:30 pm',
    /\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b|\b(\d{1,2}):(\d\d)\b/gi,
    (cx, r, h, m, ap, H, Mi) => {
      if (ap) {
        if (+h > 12 || +h < 1) return r;
        return hold({ t: 'tod', min: ((+h % 12) + (/pm/i.test(ap) ? 12 : 0)) * 60 + +(m || 0) }, cx);
      }
      return +H < 24 ? hold({ t: 'tod', min: +H * 60 + +Mi, plain: true }, cx) : r;
    },
  ],
  [
    'sat 5pm',
    new RegExp(`${HOLD}(?:\\s+at)?\\s+${HOLD}`, 'g'),
    (cx, r, a, b) => {
      const [d, t] = [cx.vals[+a], cx.vals[+b]];
      return d.t === 'date' && !d.time && t.t === 'tod' ? hold({ ...d, ms: d.ms + t.min * 6e4, time: true }, cx) : r;
    },
  ],
];
