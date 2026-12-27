import { HOLIDAY, findHoliday } from '../holidays.js';
import { units } from '../units.js';
import { midnight, ymd, monthIndex, MON, DAYS } from './dates.js';
import { hold, HOLD } from './placeholders.js';
import { date, fail, DAY, num } from './values.js';

const HOLIDAYS = new RegExp(`(^\\s*|\\b(?:until|till|to|before|after|since|from|between|and|on|through)\\s+|[-+(]\\s*)(${HOLIDAY})(?:\\s+(\\d{4}))?(?=\\s*(?:$|[-+)])|\\s+(?:to|until|till|and|through|at|in|as)\\b)`, 'gi');
export function holdDates(s, cx) {
  const now = cx.now, y0 = new Date(now).getUTCFullYear(), today = midnight(now);
  const put = (v, raw) => (v ? hold(v, cx) : raw);
  const dated = (y, m, d) => { const v = ymd(y ? +y : y0, monthIndex(m), +d); return v && !y ? { ...v, yearless: true } : v; };
  s = s.replace(/\b(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?\b/g, (r, y, m, d, H, Mi, S) => {
    const v = ymd(+y, m - 1, +d);
    return put(v && H ? date(v.ms + ((+H * 60 + +Mi) * 60 + +(S || 0)) * 1000, true) : v, r);
  });
  // A number over 12 can only be the day, whatever the usual order.
  const either = (y, a, b, dayFirst) => (dayFirst ? ymd(y, b - 1, +a) || ymd(y, a - 1, +b) : ymd(y, a - 1, +b) || ymd(y, b - 1, +a));
  s = s.replace(/(?<![\d./-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(?![\d./-])/g, (r, a, sep, b, y) => put(either(+y, a, b, cx.dayFirst || sep === '.'), r));
  s = s.replace(/(?<![\d./-])((?:19|20)\d\d)([/.-])(\d{1,2})\2(\d{1,2})(?![\d./-])/g, (r, y, sep, m, d) => put(ymd(+y, m - 1, +d), r));
  const LATER = '(?= ?[-+] ?\\d+ ?(?:(?:work|business )?days?|weekdays?|weeks?|months?|years?)\\b| ?[-–] ?\\d{1,2}/\\d{1,2}/\\d\\d(?!\\d)| (?:to|until|till|through) )';
  s = s.replace(new RegExp(`(?<![\\d./-])(\\d{1,2})/(\\d{1,2})/(\\d\\d)(?![\\d./])(?:${LATER}|(?<=(?:\\b(?:to|until|till|through|before|after|since|from|and) |\\d ?[-–] ?)\\d{1,2}/\\d{1,2}/\\d\\d))`, 'gi'), (r, a, b, y) => (put(either(2000 + +y, a, b, cx.dayFirst), r)));
  const short = (a, b) => { const v = either(y0, a, b, cx.dayFirst); return v && { ...v, yearless: true }; };
  s = s.replace(/(?<![\d./$€£¥])(\d{1,2})\/(\d{1,2})(?= ?[-+] ?\d+ ?(?:(?:work|business )?days?|weekdays?|weeks?|months?|years?)\b)/gi, (r, a, b) => put(short(a, b), r));
  s = s.replace(/(?<=\b(?:from|between) )(\d{1,2})\/(\d{1,2}) (to|and|until|till|through) (\d{1,2})\/(\d{1,2})(?![\d/.])/gi, (r, a, b, w, c, d) => { const x = short(a, b), y = short(c, d); return x && y ? `${hold(x, cx)} ${w} ${hold(y, cx)}` : r; });
  s = s.replace(new RegExp(`(?<![\\d-])(\\d{1,2})-${MON}-(\\d{4}|\\d\\d)(?![\\d-])`, 'gi'), (r, d, m, y) => put(ymd(+y < 100 ? 2000 + +y : +y, monthIndex(m), +d), r));
  s = s.replace(new RegExp(`(?<![\\d.,$€£¥])((?:19|20)\\d\\d) ${MON} (\\d{1,2})(?:st|nd|rd|th)?(?![\\d:.,]*\\d)`, 'gi'), (r, y, m, d) => put(ymd(+y, monthIndex(m), +d), r));
  s = s.replace(/(?<![\d./])(0[1-9]|1[0-2]|[1-9](?= ?[-+/\d ]*\d* ?[-+] ?\d+ (?:month|year|week|day)))\/((?:19|20)\d\d)(?![\d/])/gi, (r, m, y) => (/^\d\//.test(r) || r[0] === '0' ? hold({ ...ymd(+y, m - 1, 1), monthly: true }, cx) : r));
  if (/\bq[1-4] (?:19|20)\d\d ?[-+] ?\d/i.test(s)) fail();
  // one year at the end of a range belongs to both days: Mar 1 – Mar 15 2027
  s = s.replace(new RegExp(`\\b${MON} (\\d{1,2})(?:st|nd|rd|th)? ?(-|–|to|until|through) ?${MON} (\\d{1,2})(?:st|nd|rd|th)?,? ((?:19|20)\\d\\d)\\b`, 'gi'), (r, m, a, w, n, b, y) => { const to = ymd(+y, monthIndex(n), +b), from = ymd(+y, monthIndex(m), +a); return to && from ? `${hold(from.ms > to.ms ? ymd(y - 1, monthIndex(m), +a) || from : from, cx)} to ${hold(to, cx)}` : r; });
  // the third Thursday in November 2027
  s = s.replace(new RegExp(`\\b(?:the )?(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th) (${DAYS.join('|')}) (?:of|in) (?:${MON}(?:,? ((?:19|20)\\d\\d))?|(?:(this|next|last|the) )?month)\\b(?! \\d)`, 'gi'), (r, nth, d, m, y, rel) => {
    const n = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: 0 }[nth.toLowerCase()] ?? parseInt(nth), k = DAYS.indexOf(d.toLowerCase()), now = new Date(today), at = m ? Date.UTC(+y || y0, monthIndex(m), 1) : Date.UTC(y0, now.getUTCMonth() + ({ next: 1, last: -1 }[rel?.toLowerCase()] || 0), 1), one = new Date(at), end = new Date(Date.UTC(one.getUTCFullYear(), one.getUTCMonth() + 1, 0));
    const day = n ? 1 + (k - one.getUTCDay() + 7) % 7 + (n - 1) * 7 : end.getUTCDate() - (end.getUTCDay() - k + 7) % 7;
    return day > end.getUTCDate() ? fail('no such day') : hold({ ...date(at + (day - 1) * DAY), ...(m && !y && { yearless: true }) }, cx);
  });
  // April 20 to 27, 20-27 April: the month belongs to both days
  const RANGE = '(\\d{1,2})(?:st|nd|rd|th)?\\s*(-|–|to|until|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?';
  s = s.replace(new RegExp(`\\b${MON}\\s+${RANGE}(?:,?\\s+(\\d{4}))?(?![\\d:.,/%]*\\d|\\s*(?:%|[/×*]|${MON}|am\\b|pm\\b|(?:work|business )?days?\\b|nights?\\b|weeks?\\b|months?\\b|years?\\b|h(?:ou)?rs?\\b|min))`, 'gi'), (r, m, a, w, b, y = '') => (+a < +b ? `${m} ${a} ${y} ${w} ${m} ${b} ${y}` : r));
  s = s.replace(new RegExp(`(?<![\\d.]|${MON}\\s+)${RANGE}\\s+${MON}(?:,?\\s+(\\d{4}))?(?!\\p{L}|\\s*\\d)`, 'giu'), (r, _, a, w, b, m, y = '') => (+a < +b ? `${m} ${a} ${y} ${w} ${m} ${b} ${y}` : r));
  s = s.replace(new RegExp(`(?<![\\d.])(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\s+'?(\\d\\d)(?=\\s*(?:$|[-+)])|\\s+(?:to|until|till|and|through|at|in|as)\\b)`, 'gi'), (r, d, m, y) => put(ymd(2000 + +y, monthIndex(m), +d), r));      // 13 March 23
  s = s.replace(new RegExp(`\\b${MON}\\s+(\\d{1,2}),?\\s+'?(\\d\\d)(?=\\s*(?:$|[-+)]\\s*(?!\\d*%)))`, 'gi'), (r, m, d, y) => put(ymd(2000 + +y, monthIndex(m), +d), r));
  s = s.replace(new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?![\\d:.,]*\\d|\\s*(?:am|pm)\\b)`, 'gi'), (r, m, d, y) => put(dated(y, m, d), r));
  s = s.replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}(?:,?\\s+(\\d{4}))?\\b`, 'gi'), (r, d, m, y) => put(dated(y, m, d), r));
  // whole months, quarters and years: June to September, days until April, days until next quarter
  const from1st = (y, m, year) => ({ ...date(Date.UTC(y, m, 1)), ...(!year && { yearless: true }) });
  s = s.replace(new RegExp(`\\b${MON}(?:,? (\\d{4}))?\\s+(to|until|till)\\s+${MON}(?:,? (\\d{4}))?\\b(?!\\s*\\d)`, 'gi'), (r, m, y, w, m2, y2) => `${hold(from1st(+(y || y2) || y0, monthIndex(m), y || y2), cx)} ${w} ${hold(from1st(+y2 || y0, monthIndex(m2), y2), cx)}`);
  const POINT = '(?<=\\b(?:until|till|since|before|after)\\s+)';
  s = s.replace(new RegExp(`${POINT}${MON}(?:,? (\\d{4}))?\\b(?!\\s*\\d)`, 'gi'), (r, m, y) => hold(from1st(+y || y0, monthIndex(m), y), cx));
  s = s.replace(new RegExp(`${POINT}q([1-4])(?:,? (\\d{4}))?\\b`, 'gi'), (r, q, y) => hold(from1st(+y || y0, q * 3 - 3, y), cx));
  s = s.replace(new RegExp(`${POINT}(next|last|this)\\s+(week|month|quarter|year)\\b`, 'gi'), (r, w, u) => {
    const k = { next: 1, last: -1, this: 0 }[w.toLowerCase()], d = new Date(today), m = d.getUTCMonth();
    u = u.toLowerCase();
    return hold(date(u === 'week' ? today + (k * 7 - (d.getUTCDay() + 6) % 7) * DAY : u === 'year' ? Date.UTC(y0 + k, 0, 1) : Date.UTC(y0, u === 'month' ? m + k : (Math.floor(m / 3) + k) * 3, 1)), cx);
  });
  s = s.replace(new RegExp(`(?<!\\bin\\s)\\b${MON}\\s+((?:19|20)\\d\\d)\\b(?![,.]?\\d)`, 'gi'), (r, m, y) => put({ ...ymd(+y, monthIndex(m), 1), monthly: true }, r));
  // holiday names, only where a date belongs, so "Christmas dinner $80" stays a plain amount
  s = s.replace(HOLIDAYS, (r, before, name, y) => {
    const holiday = findHoliday(name), ms = holiday(y ? +y : y0);
    return ms === null ? r : before + hold(y ? date(ms) : { ...date(ms), yearless: true, holiday }, cx);
  });
  s = s.replace(/\b(?:the )?day (after tomorrow|before yesterday)\b/gi, (r, w) => hold(date(today + (/^a/i.test(w) ? 2 : -2) * DAY), cx));
  const WEEKDAY = DAYS.join('|'), ahead = (d, from = today) => from + (DAYS.indexOf(d.toLowerCase()) - new Date(from).getUTCDay() + 7) % 7 * DAY;
  s = s.replace(new RegExp(`^\\s*(${WEEKDAY})\\s*(to|until|till|through|-|–)\\s*(${WEEKDAY})(?=\\s*$|\\s+(?:in|as) )`, 'i'), (r, a, w, b) => `${hold(date(ahead(a)), cx)} ${w === '-' || w === '–' ? 'to' : w} ${hold(date(ahead(b, ahead(a))), cx)}`);          // Friday to Monday
  s = s.replace(new RegExp(`\\b(${WEEKDAY}) after next\\b`, 'gi'), (r, d) => hold(date(ahead(d, today + DAY) + 7 * DAY), cx));
  s = s.replace(new RegExp(`(?<=\\b(?:from|after|before|until|till|between|and)\\s+)(${WEEKDAY})\\b(?!\\s+(?:next|last|this|at|in|\\d))`, 'gi'), (r, d) => hold(date(ahead(d)), cx)).replace(new RegExp(`(?<=\\bsince\\s+)(${WEEKDAY})\\b`, 'gi'), (r, d) => hold(date(ahead(d) - 7 * DAY), cx));
  s = s.replace(/\b(?:the )?(start|beginning|first(?: day)?|end|last day|\d{1,2}(?:st|nd|rd|th)) of (?:(the|this|next|last) )?(month|quarter|year)\b/gi, (r, at, which, u) => {
    const k = { next: 1, last: -1 }[which?.toLowerCase()] || 0, d = new Date(today), y = d.getUTCFullYear(), n = { month: 1, quarter: 3, year: 12 }[u.toLowerCase()], m = (Math.floor(d.getUTCMonth() / n) + k) * n, day = parseInt(at);
    if (day) { const v = date(Date.UTC(y, m, day)); return n === 1 && new Date(v.ms).getUTCDate() === day ? hold(v, cx) : r; }
    return hold(date(/^(end|last)/i.test(at) ? Date.UTC(y, m + n, 0) : Date.UTC(y, m, 1)), cx);
  });
  s = s.replace(new RegExp(`\\b(?:the )?(start|beginning|first day|end|last day) of ${MON}(?:,? (\\d{4}))?\\b(?! ?\\d)`, 'gi'), (r, at, m, y) => hold(date(/^(end|last)/i.test(at) ? Date.UTC(+y || y0, monthIndex(m) + 1, 0) : Date.UTC(+y || y0, monthIndex(m), 1)), cx));
  s = s.replace(/\b(?:the )?(start|beginning|first day|end|last day) of \uE000(\d+)\uE001/gi, (r, at, i) => { const v = cx.vals[i], d = new Date(v.ms); return v.monthly ? hold(date(/^(end|last)/i.test(at) ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) : v.ms), cx) : r; });
  s = s.replace(/\b(today|tomorrow|yesterday|now)\b/gi, (r, w) => {
    w = w.toLowerCase();
    return w === 'now' ? hold(date(now, true), cx) : hold(date(today + { today: 0, tomorrow: 1, yesterday: -1 }[w] * DAY), cx);
  });
  const dayName = `(${DAYS.join('|')})`, inWeek = (d, k) => hold(date(today + (k * 7 + (DAYS.indexOf(d.toLowerCase()) + 6) % 7 - (new Date(today).getUTCDay() + 6) % 7) * DAY), cx);
  s = s.replace(new RegExp(`\\b${dayName}\\s+(next|last|this)\\s+week\\b`, 'gi'), (r, d, w) => inWeek(d, { next: 1, last: -1, this: 0 }[w.toLowerCase()]));
  s = s.replace(new RegExp(`\\b${dayName}\\s+in\\s+(\\d{1,3})\\s+weeks?\\b`, 'gi'), (r, d, k) => inWeek(d, +k));
  s = s.replace(/\b(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b(?=\s+(?:at\s+)?\d{1,2}(?::\d\d)?\s*(?:am|pm)\b)/gi, (r) => DAYS.find((d) => d.startsWith(r.toLowerCase().slice(0, 3))));
  s = s.replace(new RegExp(`(?<!\\b(?:next|last|this)\\s+)\\b${dayName}(?=\\s+(?:at\\s+)?\\d{1,2}(?::\\d\\d)?\\s*(?:am|pm)\\b(?!\\s*(?:-|–|to\\b)\\s*\\d))`, 'gi'), (r, d, at, all) => {      // on a Saturday evening, "sat 5pm" is next week's
    const [, h, m, ap] = /^\s+(?:at\s+)?(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(all.slice(at + r.length));
    return `${today + ((h % 12 + (/p/i.test(ap) ? 12 : 0)) * 60 + +(m || 0)) * 6e4 < now ? 'next' : 'this'} ${d}`;
  });
  s = s.replace(/(?<=\b(?:until|till|since|before|after)\s)(\d{1,2})\/(\d{1,2})(?![\d/.])/gi, (r, a, b) => { const v = cx.dayFirst ? ymd(y0, b - 1, +a) : ymd(y0, a - 1, +b); return put(v && { ...v, yearless: true }, r); });
  // 2 mondays from now
  s = s.replace(new RegExp(`\\b(\\d{1,3}) (${DAYS.join('|')})s? (?:from (?:now|today|\uE000(\\d+)\uE001)|(ago))(?![\\p{L}\\d])`, 'giu'), (r, n, d, i, ago) => { if (i && cx.vals[i].t !== 'date') return r; const from = i ? midnight(cx.vals[i].ms) : today, k = DAYS.indexOf(d.toLowerCase()) - new Date(from).getUTCDay(); return +n ? hold(date(from + (ago ? (k < 0 ? k : k - 7) - 7 * (n - 1) : (k > 0 ? k : k + 7) + 7 * (n - 1)) * DAY), cx) : r; });
  s = s.replace(new RegExp(`\\b(next|last|this)\\s+(${DAYS.join('|')})\\b`, 'gi'), (r, w, d) => {
    let k = DAYS.indexOf(d.toLowerCase()) - new Date(today).getUTCDay();
    w = w.toLowerCase();
    if (w === 'last') { if (k >= 0) k -= 7; } else if (k < 0 || (w === 'next' && k === 0)) k += 7;
    return hold(date(today + k * DAY), cx);
  });
  // a day or period on its own, or with something added: Monday + 3 days, next month
  const ENDS = '(?=\\s*$|\\s*[-+]\\s*[\\d\uE000]|\\s+(?:to|until|till|in|as)\\s)';
  s = s.replace(new RegExp(`(?<=^\\s*|\\(\\s*)${dayName}${ENDS}`, 'i'), (r, d) => hold(date(today + (DAYS.indexOf(d.toLowerCase()) - new Date(today).getUTCDay() + 7) % 7 * DAY), cx));
  s = s.replace(new RegExp(`^\\s*(next|last|this)\\s+(week|month|year)${ENDS}`, 'i'), (r, w, u) => {
    const k = { next: 1, last: -1, this: 0 }[w.toLowerCase()], m = new Date(today).getUTCMonth();
    u = u.toLowerCase();
    return hold(u === 'week' ? date(today + 7 * k * DAY) : u === 'year' ? num(y0 + k, [], { raw: true }) : { ...date(Date.UTC(y0, m + k, 1)), monthly: true }, cx);
  });
  s = s.replace(/\b(\d{1,2}):(\d\d):(\d\d)\s*(am|pm)\b/gi, (r, h, m, x, ap) => (+h > 12 || +h < 1 ? r : hold({ t: 'tod', min: ((+h % 12) + (/pm/i.test(ap) ? 12 : 0)) * 60 + +m + x / 60 }, cx)));
  s = s.replace(/(^\s*|[-+(]\s*|\b(?:to|from|until|till|since|between|and|at|is|when|before|after)\s+|\uE001\s*)(noon|midday|midnight)\b(?=\s*(?:$|[-+)\uE000])|\s+(?:to|until|till|and|in|on|as|when|tomorrow|today)\b)/gi, (r, before, w) => before + hold({ t: 'tod', min: /night/i.test(w) ? 0 : 720 }, cx));
  s = s.replace(/\b(\d{1,2}):(\d\d):(\d\d(?:\.\d+)?)\b/g, (r, h, m, x) => hold(num(+h * 3600 + +m * 60 + +x, [[units.s, 1]], { lap: true }), cx));
  s = s.replace(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b|\b(\d{1,2}):(\d\d)\b/gi, (r, h, m, ap, H, Mi) => {
    if (ap) { if (+h > 12 || +h < 1) return r; return hold({ t: 'tod', min: ((+h % 12) + (/pm/i.test(ap) ? 12 : 0)) * 60 + +(m || 0) }, cx); }
    return +H < 24 ? hold({ t: 'tod', min: +H * 60 + +Mi, plain: true }, cx) : r;
  });
  return s.replace(new RegExp(`${HOLD}(?:\\s+at)?\\s+${HOLD}`, 'g'), (r, a, b) => {
    const [d, t] = [cx.vals[a], cx.vals[b]];
    return d.t === 'date' && !d.time && t.t === 'tod' ? hold({ ...d, ms: d.ms + t.min * 6e4, time: true }, cx) : r;
  });
}
