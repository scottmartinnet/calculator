import { units } from '../units.js';
import { findUnit, sameDim, unitAt } from './amounts.js';
import { home } from './context.js';
import { DAYS, MON } from './dates.js';
import { holdDates } from './datewords.js';
import { FUNCS } from './functions.js';
import { parse, tokenize } from './parse.js';
import { PATTERNS } from './phrases.js';
import { hold, holdVariables } from './placeholders.js';
import { timecodes } from './timecodes.js';
import { num, CalcError, date, DAY, fail, isPlain } from './values.js';
import { plainWords, spellOut, PART, TIME_SPELLINGS, UNIT_SPELLINGS, PARTS, HOW_MANY, WORDOPS, NOT_FUNCTIONS } from './words.js';
import { minor } from './write.js';

export function evaluate(src, cx) {
  src = src.replace(/\s+/g, ' ').trim().replace(/ ?\?$/, '').replace(/(?<![\p{L}\p{N}$])(?:In|IN|At|AT|Of|OF|To|TO|As|On|ON|Per|PER|For|FOR)(?![\p{L}\p{N}^²³])/gu, (w) => w.toLowerCase()).replace(/^\(([^()]+)\)$/, '$1');
  if (!cx.vars.a) src = src.replace(/^(?:(?:grade|group|team|option|room|section|part|unit|plan) )?A (?=\d[\d.,]*$)/i, '');          // A 90 in a list, not amperes
  src = src.replace(/(\p{L}) \(\d[\d.,]* ?\p{L}[^()]*\) (?=[$€£¥₹] ?\d)/gu, '$1 ').replace(/(\d) (?=\d\d?\/(\d\d?)$)/, (r, a, d, at, all) => (/^[$€£¥₹]/.test(all) && ![2, 3, 4, 5, 6, 8, 10, 12, 16, 32, 64].includes(+d) ? `${a} on ` : r)).replace(/^([$€£¥₹] ?\d[\d,.]*) on \d\d?\/\d\d?$/, '$1');
  // "Laptop – $1,299": a long dash after a word only separates
  src = src.replace(/^([^\d$€£¥₹]*\p{L}) [–—] (?=[$€£¥₹]? ?\d)/u, (r, w) => (Object.keys(cx.vars).some((n) => w.toLowerCase().endsWith(n)) ? r : `${w} `));
  // $5,000 after 30% tax
  src = src.replace(/^([$€£¥₹] ?\d[\d,.]*[kKmM]?)(?: \p{L}+)? after (?:(?:a |an )?(\d[\d.]* ?%) (?:\p{L}+ )?(?:tax(?:es)?|fees?|commission|withholding|deductions?)|(?:tax(?:es)?|fees?|commission) of (\d[\d.]* ?%))$/iu, (r, a, p, q) => `${a} - ${p || q}`).replace(/^401\(?k\)? (?=[$\d])/i, '');
  if (/\d ?h(?:ours?|rs?)?\b/i.test(src)) src = src.replace(/(\d)m\b(?!²|³|\^)/g, '$1 min').replace(/([+-] ?\d[\d.]*) m(?![\p{L}²³^/])/gu, (r, a) => (/\//.test(src) ? r : `${a} min`));
  // December 28, 5:00 pm
  src = src.replace(new RegExp(`(\\b(?:today|tomorrow|yesterday|tonight|${DAYS.join('|')}|(?:19|20)\\d\\d|\\d{1,2}(?:st|nd|rd|th)?)|${MON}),(?= ?(?:at )?\\d{1,2}(?::\\d\\d(?::\\d\\d)?(?: ?[ap]\\.?m\\b)?| ?[ap]\\.?m\\b))`, 'gi'), (r, a, mon, at, all) => (/^\d/.test(a) && !new RegExp(MON, 'i').test(all.slice(Math.max(0, at - 14), at)) && !/[-/]\d*$/.test(all.slice(0, at)) ? r : a));
  src = src.replace(/^((?:\p{L}+ )?[\d.]+) by (?=[\d.]+(?: by [\d.]+)? ?(?:ft|feet|foot|m|meters?|metres?|in|inch|inches|cm|mm|yd|yards?)\b)/iu, '$1 x ');
  const m = /^(?:(?:which|what) )?(quarter|week)(?: number)? (?:of|is) (.+)$/i.exec(src);
  if (m) try {
    const d = work(plainWords(m[2]), cx), t = new Date(d.ms);
    if (d.t === 'date' && /^q/i.test(m[1])) return num(Math.floor(t.getUTCMonth() / 3) + 1, [], { raw: true });
    if (d.t === 'date' && !/week number/i.test(src)) return work(`week number of ${hold(d, cx)}`, cx);
  } catch (e) { if (!(e instanceof CalcError)) throw e; }
  src = plainWords(src);
  let s = src.replace(/^\s*(?:what is|what's|how much is|how many(?= \w+ (?:until|till|to|since|between|from|in)\b))\s+/i, '');
  while (/\)\s*$/.test(s) && (s.match(/\)/g) || []).length > (s.match(/\(/g) || []).length) s = s.replace(/\)\s*$/, '');
  s = s.replace(/^from (\S+) to (\S+) (?:in|as) (?:an? )?(?:%|percent(?:age)?)$/i, 'percent change from $1 to $2');
  s = s.replace(/^now (?=[$€£¥₹] ?\d)/i, '').replace(/(?<![\p{L}\d.^])(\d+) ?\^ ?(\d+) (?=\p{L}{2,}(?!\p{L}))/giu, (r, a, b) => (Number.isSafeInteger(a ** b) ? `${a ** b} ` : r));
  // week 12 of 2027: its Monday
  s = s.replace(/\bweek (\d\d?)(?: of|,)? ((?:19|20)\d\d)\b/gi, (r, w, y) => { const jan4 = Date.UTC(+y, 0, 4); return +w > 0 && +w < 54 ? hold(date(jan4 + ((1 - (new Date(jan4).getUTCDay() || 7)) + 7 * (w - 1)) * DAY), cx) : r; });
  s = s.replace(/^how old is (?:someone|a person|somebody|\p{L}+)(?: who was)? born (?:on )?(.*\d.*[ /-].*\d)$/iu, '$1 to today').replace(/^(.+) in (?:days?,? )?(?:hours?,? )(?:and )?minutes?$/i, (r, a) => (/ and /.test(r) ? r : `${a} in hours and minutes`));
  // 12 x 14 ft is a size, 12 × 14 ft is a sum
  s = s.replace(/^((?:\p{L}+ )?)([\d.]+) ?(?:x|by) ?([\d.]+)(?: ?(?:x|by) ?([\d.]+))? ?(ft|feet|foot|m|meters?|metres?|in|inch|inches|cm|mm|yd|yards?)(?=$| ?[x×*/] ?[$€£¥₹\uE000])/iu, (r, w, a, b, c, u) => (b / a >= 10 ? r : `${w}${a} ${u} × ${b} ${u}${c ? ` × ${c} ${u}` : ''}`));          // but 4 x 100 m is a relay
  s = s.replace(/^([\d.]+) ?[x×*] ?([\d.]+) ?(ft|feet|foot|m|meters?|metres?|in|inch|inches|cm|mm|yd|yards?) (?=(?:in|to|as) (?:(?:sq|square) ?\p{L}+|\p{L}+(?:²|\^?2)|acres?|hectares?|sq\p{L}+)$)/iu, '$1 $3 × $2 $3 ');
  // $150 × nights Dec 28 to Jan 3
  s = s.replace(/([×*x] |\btimes )(nights|days|weeks|months) (?:from |between )?(.+? (?:to|until|till|through|and) .+)$/i, (r, x, w, span) => { try { return x + hold(work(`${w.replace(/nights/i, 'days')} from ${span}`, cx), cx); } catch (e) { if (e instanceof CalcError) return r; throw e; } });
  s = s.replace(/^(\d+) sets? (?:of|[×x*]) (\d+)(?: reps?)? (?:at|@|with|[×x*]) (?=\d)/i, '$1 × $2 × ').replace(/^([\d.,]+ ?(?:miles?|mi|km|kilomet(?:er|re)s?)) (?=[\d.]+ ?(?:mph|km\/h|kph|kmh)$)/i, '$1 / ').replace(/^([\d.]+) ?(?:lbs?|oz|kg|g|gal|gallons?|pounds?) @ (?=\d+\.\d\d$)/i, '$1 × ');
  const spelled = spellOut(s);
  if (spelled !== s) {
    const had = cx.hasInput;
    try { cx.hasInput = true; return work(spelled, cx); } catch (e) { if (!(e instanceof CalcError) || e.message) throw e; cx.hasInput = had; }
  }
  return work(s, cx);
}
function work(src, cx) {
  let s = src.replace(/(?<![$€£¥₹] ?[\d.,]*)(?<=\d) K(?![\p{L}\d])/gu, ' kelvin').replace(/(?<![\d'])"[^"]*"/g, ' ').replace(/\?\s*$/, '').replace(/(?<=\d)º|º(?=[CF]\b)/g, '°');
  s = s.replace(/(?<=\d) ?K(?= (?:in|to|as) (?:°|degrees )?(?:C|F|celsius|fahrenheit)\b)/g, ' kelvin').replace(/^(.+?) with ([\d.]+ ?% (?:sales )?(?:tax|vat|gst|tip))(?= ?[/×*÷])/i, '($1 + $2)').replace(/\bwith (?=[\d.]+ ?% (?:sales )?(?:tax|vat|gst|tip)\b)/gi, '+ ');
  s = s.replace(/(?<=\d ?)pts?(?= (?:in|to|as) (?:px|pixels?|r?em)$)|(?<=\d ?(?:px|pixels?|r?em) (?:in|to|as) )pts?$/gi, ' type point').replace(/(?<=\d) to the (\d+)(?:st|nd|rd|th)(?: power)?\b/gi, '^$1');
  s = s.replace(/(?<=\d) in in (?=\p{L})/giu, ' inches in ').replace(/\bmodulo\b/gi, 'mod').replace(/\$[-−](?=\d)/g, '-$').replace(/(^|[-+*/×÷(=]\s*)\|([^|]+)\|/g, '$1abs($2)');
  s = s.replace(/(?<![\d.,\p{L}])10\^([-−]?\d{1,2})(?=\s+\p{L})/gu, (r, k) => String(10 ** +k.replace('−', '-')));        // 5 × 10^3 m in km
  s = s.replace(/(?<=\d ?)mil(?= (?:in|to|as) (?:mm|cm|µm|um|in|inch(?:es)?|microns?|millimet(?:er|re)s?|thou)$)/i, 'thou').replace(/(?<=\d) (?:barrels?|bbls?)(?= (?:in|to|as) )|(?<=\d.* (?:in|to|as) )(?:barrels?|bbls?)$/gi, ' bbl');
  s = s.replace(/(?<![\d./,:] ?)(\d+) ?\/ ?(\d+)(?= ?(?:["″]|-?inch(?:es)?\b))/gi, (r, a, b) => (+a < +b ? String(a / b) : r)).replace(/(?<![\d./$€£¥,:] ?)(\d+)\/(\d{3,4})(?= ?(?:s|secs?|seconds?)\b)/gi, (r, a, b) => String(a / b));       // 3/4", 1/125 second
  s = s.replace(/(?<=\d)['’](\d{3})(?![\d"″])/g, '$1').replace(/π(?=\p{L})/gu, 'π × ').replace(/(?<=\p{L})π/gu, ' × π');          // 1'000, πr
  s = s.replace(/(?<=\d)(['′] ?)(\d{1,2}(?:\.\d+)?)(?![\d.'"′″]| ?(?:in|inch|inches|ft|feet)\b)/g, '$1$2"').replace(/(?<=\d['"′″]) ?[x×*] ?(?=\d)/gi, ' × ');        // 6'2, 8' x 10'
  s = s.replace(/(?<![\d:])(\d+):([0-5]\d)(?: ?min(?:ute)?s?)? ?(?:\/|per) ?(mi|miles?|km|kilomet(?:er|re)s?)\b/gi, (r, m, sec, u) => hold(num(+m + sec / 60, [[units.min, 1], [/^m/i.test(u) ? units.mi : units.km, -1]], { pace: true }), cx));          // 8:30/mile
  s = s.replace(/(?<=(?<!(?:at|@|adding|with|saving) )[$€£¥]\d[\d,.]*[km]?) (?:(dai|week|month|year|quarter|annual)ly|(?:a|per) month|every (day|week|month|year))(?= (?:for|in|to|as|over|[-+×x*/]) |$)/gi, (r, l, w) => (l || w ? `/${l ? (/^dai/i.test(l) ? 'day' : /^ann/i.test(l) ? 'year' : l) : w}` : r));       // $9.99 monthly for a year
  s = s.replace(/(?<![\d.])(\d+) ?(?:ft|foot|feet) ?(\d+(?:\.\d+)?)(?: ?(?:in|inch|inches|"))?(?=$| (?:in|to|as) |\s*[-+×*/)])/gi, '$1 ft $2 inches').replace(/(?<![\d.])(\d+) ?(?:h|hrs?|hours?) ?([0-5]?\d)(?=$| (?:in|to|as) |\s*[-+×*)])/gi, '$1 h $2 min');          // 5ft10, 1hr30
  s = s.replace(/(?<![\d.:])(\d{1,2})(?:([.:])([0-5]\d))? ?([ap])\.?m\b\.?/gi, (r, h, dot, m, ap) => (+h && +h < 13 ? `${h}${m ? ':' + m : ''} ${ap.toLowerCase()}m` : r)).replace(/(?<![\d.:])(\d{1,2}:[0-5]\d) ?([ap])(?=$|\s*[-+–]|\s+to\b)/gi, '$1 $2m').replace(/(?<=\d ?[ap]m\b.*[-+] ?\d+) ?H\b/g, ' h');
  s = s.replace(/(?<=\d ?)pct\b/gi, '%').replace(/\b(?:sqrt(?=\d)|(?<=^\s*|[-+*×/(]\s*)(?:square )?root (?:of )?(?=\d)(?!\d+ of\b))/gi, 'sqrt ').replace(/⋅(?= ?\d)/g, '×').replace(/(?<![\d.,(])\d{1,2}(?:,\d\d)+,\d{3}(?![\d,])/g, (r) => r.replace(/,/g, ''));
  // 2 hours and 30 minutes, 5 ft and 3 in: one amount, except in a list
  if (!/\b(?:between|average|avg|mean|sum|total|median|max\w*|min(?:imum)?|largest|smallest|larger|smaller|greater|lesser|difference|gcd|lcm|count|midpoint|halfway|convert)\b.*\band\b/i.test(s)) s = s.replace(/(?<=\d ?)(\p{L}+),? and (?=\d[\d.]* ?(\p{L}+))/giu, (r, a, b) => {
    const [x, y] = [findUnit(a), findUnit(b)];
    return x?.length === 1 && y?.length === 1 && !x[0][0].cur && sameDim(x, y) && x[0][0].f > y[0][0].f ? `${a} ` : r;
  });
  s = s.replace(new RegExp(`(?<![\\d:])(\\d{1,2}(?::\\d\\d)? ?[ap]m),? (?:on )?(${MON} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?|\\d{4}-\\d\\d-\\d\\d)(?![\\d:])(?! ?[ap]m)`, 'gi'), (r, t, d) => `${d} ${t}`);          // 9am Jan 1 2026
  s = s.replace(/√/g, ' sqrt ').replace(/∛/g, ' cbrt ');
  s = s.replace(/[²³¹⁰⁴-⁹]+/g, (r) => '^' + [...r].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join(''));
  s = s.replace(/(\d*)\s?([¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (r, n, f) => String(+n + { '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 }[f]));
  s = s.replace(/(?<![\d./,:])(\d+) (\d+)\/(\d+)(?![\d./])/g, (r, n, a, b) => (+a < +b ? String(+n + a / b) : r));        // 1 1/2 pounds
  s = s.replace(/(?<![\d./$€£¥,^²³] ?)(\d\d?)\/(\d\d?)(?=\s+(\p{L}+))/gu, (r, a, b, w) => (+a < +b && findUnit(w)?.length === 1 && w !== 'in' ? String(a / b) : r));      // 1/2 cup
  const quarters = (s) => s.replace(/(?<![\p{L}\d.,])([1-9]) (halves|thirds?|quarters?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?) of +(?=[$€£]?\d|[(\uE000])/giu, (r, k, w) => `${hold(num(k / PART[w.toLowerCase().replace(/(?<!halve)s$/, '')]), cx)} of `);       // three quarters of 80
  s = quarters(s);
  if (minor(home) === 2) s = s.replace(/(?<![\p{L}$€£¥₹\d.,])(\d[\d,]*(?:\.\d+)?) ?(?:cents?|¢)(?!\p{L})/giu, (r, n) => hold(num(n.replace(/,/g, '') / 100, [[units[home], 1]]), cx));
  s = s.replace(/(?<![\p{L}$€£¥₹\d.,])(\d[\d,]*(?:\.\d+)?) ?pence\b/giu, (r, n) => hold(num(n.replace(/,/g, '') / 100, [[units.GBP, 1]]), cx));
  for (const [re, w] of TIME_SPELLINGS) s = s.replace(re, w);
  if (/\d h \d+ min/.test(s)) s = s.replace(/(?<=\d)\s?m\b(?![\^/])/g, ' min');         // 1h20m + 45m
  s = s.replace(/\barc(sin|cos|tan)\b/gi, 'a$1').replace(/\bnumber of (?=(?:days|weeks|months|years|hours|minutes|seconds|workdays|weekdays) )/gi, '');
  s = s.replace(/(?<![\d.,])(\d[\d,]*(?:\.\d+)?) dozen\b/gi, (r, n) => String(n.replace(/,/g, '') * 12)).replace(/\bhalf (?:a )?dozen\b/gi, '6').replace(/^\s*(?:an? |one )?dozen\b(?! of)/i, '12');
  s = s.replace(/\$ ?(\d[\d,]*(?:\.\d+)?) ?(USD|CAD|AUD|NZD|HKD|SGD|TWD|MXN)\b/g, '$1 $2');            // $5 AUD
  for (const [re, w] of UNIT_SPELLINGS) s = s.replace(re, w);
  s = s.replace(/(?<=(?<![\d.,])(?!0x)[\d.,]*\d)\s*x\s*(?=[$€£]?\d)/gi, (r, at) => (/(^|\D)0$/.test(s.slice(0, at)) && r === 'x' ? r : ' × '));
  s = holdDates(timecodes(holdVariables(s, cx), cx), cx);
  if (/\uE001 *: *\uE000/.test(s)) fail();
  s = quarters(s).replace(/(?<![\d\p{L}] ?)half +(?=\uE000)/giu, ' 0.5 × ').replace(/\bbase +\uE000(\d+)\uE001/gi, (r, i) => (isPlain(cx.vals[i]) ? `base ${cx.vals[i].n}` : r)).replace(/(?<=\uE001) +to the (\d+)(?:st|nd|rd|th)(?: power)?\b/gi, '^$1');
  s = s.replace(/\bper (?!cent|annum|hundred|thousand|million|square|sq|cubic|cu|an? |mille)(\p{L}{3,})(?![\p{L}\d])/giu, (r, w) => (w.toLowerCase() in cx.vars || findUnit(w) || unitAt(r.slice(4) + s.slice(s.indexOf(r) + r.length, s.indexOf(r) + r.length + 12)) ? r : '')).replace(/(?<=[\p{L}\d] ?)\/ ?(?:person|people|head|guest|item|piece|page|step|seat|ticket)\b/giu, (r) => (/\p{L}+$/u.exec(r)[0].toLowerCase() in cx.vars ? r : ''));      // $200 per person × 4
  let phrased = false;
  s = s.replace(PARTS, (r, k, w) => (phrased = true) && `${hold(num((k ? HOW_MANY[k.toLowerCase()] : 1) / PART[w.toLowerCase()]), cx)} of `);        // two thirds of 90
  s = s.replace(/\b(twice|double|triple)\s+(?=[$€£]?[\d(\uE000])/gi, (r, w) => { phrased = true; return /^triple/i.test(w) ? '3 × ' : '2 × '; });
  for (const [re, r] of WORDOPS) s = s.replace(re, r);
  s = s.replace(/(?<=[\d%\uE001\p{L}])\s+x\s+(?=[\d$€£(\uE000])/giu, ' × ');
  for (let guard = 0; guard < 200; guard++) {
    const m = /\(([^()]*)\)/.exec(s);
    if (!m) break;
    const before = s.slice(0, m.index), inner = m[1].trim();
    const words = /^[\p{L} ]+$/u.test(inner) && !/^(pi|e|tau|phi|true|false)$/i.test(inner);          // Rent (June) $500
    const aside = words || /[\d%\uE001]\s*$/.test(before) && /^[a-z]/i.test(inner) && !FUNCS[/^\w+/.exec(inner)[0].toLowerCase()];
    const called = /(?<![\p{L}\d])\p{L}[\p{L}\d]*$/u.exec(before)?.[0];
    if (called && /^[\d.$€£\uE000 -]/.test(inner) && !Object.hasOwn(FUNCS, called.toLowerCase()) && !findUnit(called) && !NOT_FUNCTIONS.test(called)) fail();
    let put = ' ';
    let whole = null;
    const joined = /[-+*/×÷^]\s*$/.test(before) || /^\s*[-+*/×÷^]/.test(s.slice(m.index + m[0].length));
    if (!called && (words ? joined : /^(?:the )?\p{L}+ .*[,;]/iu.test(inner))) try { whole = run(inner, cx); } catch (e) { if (!(e instanceof CalcError)) throw e; }          // (days in a year) × 24, (average of 3, 6, 9) × 2
    if (whole) put = ` ${hold({ ...whole, group: true }, cx)} `;
    else if (!aside && inner) {
      const items = (/(?:max|min|sum|avg|average|mean|median|gcd|lcm|count)\s*$/i.test(before) && !/[;]|,\s/.test(inner) ? inner.split(',') : inner.split(/[,;](?!\d{3}(?!\d))|[,;](?=\s)/)).map((x) => run(x, cx));
      put = ` ${hold(items.length > 1 ? { t: 'list', items } : { ...items[0], group: true }, cx)} `;
    }
    s = before + put + s.slice(m.index + m[0].length);
  }
  if (/[()]/.test(s)) fail();
  cx.phrase = false;
  const v = run(s, cx);
  cx.phrase ||= phrased;
  return v;
}

function run(s, cx) {
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) fail();
  for (const [re, fn, plain] of PATTERNS) {
    const m = re.exec(s);
    if (!m) continue;
    const was = cx.phrase;
    try {
      const v = fn(m.slice(1), cx, (x) => run(x, cx));
      if (v) { cx.phrase ||= !plain; return v; }
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      if (e.message) throw e;
    }
    cx.phrase = was;
  }
  return parse(tokenize(s, cx), cx);
}
