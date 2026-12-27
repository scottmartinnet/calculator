// The many ways of writing the same sum, brought down to one.
import { units } from '../units.js';
import { findUnit, sameDim, unitAt } from './amounts.js';
import { home } from './context.js';
import { DAYS, MON } from './dates.js';
import { hold } from './placeholders.js';
import { num, date, DAY, isPlain } from './values.js';
import { PART, TIME_SPELLINGS, UNIT_SPELLINGS, PARTS, HOW_MANY, WORDOPS } from './words.js';
import { minor } from './write.js';

const QUARTERS = ['', /(?<![\p{L}\d.,])([1-9]) (halves|thirds?|quarters?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?) of +(?=[$€£]?\d|[(\uE000])/giu, (cx, r, k, w) => `${hold(num(k / PART[w.toLowerCase().replace(/(?<!halve)s$/, '')]), cx)} of `];

// The line as typed, before its words are read.
export const TYPED = [
  ['', / ?\?$/, ''],
  ['', /(?<![\p{L}\p{N}$])(?:In|IN|At|AT|Of|OF|To|TO|As|On|ON|Per|PER|For|FOR)(?![\p{L}\p{N}^²³])/gu, (cx, w) => w.toLowerCase()],
  ['', /^\(([^()]+)\)$/, '$1'],
  // A 90 in a list, not amperes
  ['A 90', (s, cx) => (cx.vars.a ? s : s.replace(/^(?:(?:grade|group|team|option|room|section|part|unit|plan) )?A (?=\d[\d.,]*$)/i, ''))],
  ['', /(\p{L}) \(\d[\d.,]* ?\p{L}[^()]*\) (?=[$€£¥₹] ?\d)/gu, '$1 '],
  ['', /(\d) (?=\d\d?\/(\d\d?)$)/, (cx, r, a, d, at, all) => (/^[$€£¥₹]/.test(all) && ![2, 3, 4, 5, 6, 8, 10, 12, 16, 32, 64].includes(+d) ? `${a} on ` : r)],
  ['', /^([$€£¥₹] ?\d[\d,.]*) on \d\d?\/\d\d?$/, '$1'],
  // "Laptop – $1,299": a long dash after a word only separates
  ['', /^([^\d$€£¥₹]*\p{L}) [–—] (?=[$€£¥₹]? ?\d)/u, (cx, r, w) => (Object.keys(cx.vars).some((n) => w.toLowerCase().endsWith(n)) ? r : `${w} `)],
  // $5,000 after 30% tax
  ['', /^([$€£¥₹] ?\d[\d,.]*[kKmM]?)(?: \p{L}+)? after (?:(?:a |an )?(\d[\d.]* ?%) (?:\p{L}+ )?(?:tax(?:es)?|fees?|commission|withholding|deductions?)|(?:tax(?:es)?|fees?|commission) of (\d[\d.]* ?%))$/iu, (cx, r, a, p, q) => `${a} - ${p || q}`],
  ['', /^401\(?k\)? (?=[$\d])/i, ''],
  ['2h - 30m', (s) => (/\d ?h(?:ours?|rs?)?\b/i.test(s) ? s.replace(/(\d)m\b(?!²|³|\^)/g, '$1 min').replace(/([+-] ?\d[\d.]*) m(?![\p{L}²³^/])/gu, (r, a) => (/\//.test(s) ? r : `${a} min`)) : s)],
  // December 28, 5:00 pm
  ['', new RegExp(`(\\b(?:today|tomorrow|yesterday|tonight|${DAYS.join('|')}|(?:19|20)\\d\\d|\\d{1,2}(?:st|nd|rd|th)?)|${MON}),(?= ?(?:at )?\\d{1,2}(?::\\d\\d(?::\\d\\d)?(?: ?[ap]\\.?m\\b)?| ?[ap]\\.?m\\b))`, 'gi'), (cx, r, a, mon, at, all) => (/^\d/.test(a) && !new RegExp(MON, 'i').test(all.slice(Math.max(0, at - 14), at)) && !/[-/]\d*$/.test(all.slice(0, at)) ? r : a)],
  ['', /^((?:\p{L}+ )?[\d.]+) by (?=[\d.]+(?: by [\d.]+)? ?(?:ft|feet|foot|m|meters?|metres?|in|inch|inches|cm|mm|yd|yards?)\b)/iu, '$1 x '],
];
// Questions and shapes of a whole line.
export const ASKED = [
  ['', /^\s*(?:what is|what's|how much is|how many(?= \w+ (?:until|till|to|since|between|from|in)\b))\s+/i, ''],
  ['5 + 3)', (s) => { while (/\)\s*$/.test(s) && (s.match(/\)/g) || []).length > (s.match(/\(/g) || []).length) s = s.replace(/\)\s*$/, ''); return s; }],
  ['', /^from (\S+) to (\S+) (?:in|as) (?:an? )?(?:%|percent(?:age)?)$/i, 'percent change from $1 to $2'],
  ['', /^now (?=[$€£¥₹] ?\d)/i, ''],
  ['', /(?<![\p{L}\d.^])(\d+) ?\^ ?(\d+) (?=\p{L}{2,}(?!\p{L}))/giu, (cx, r, a, b) => (Number.isSafeInteger(a ** b) ? `${a ** b} ` : r)],
  // week 12 of 2027: its Monday
  ['', /\bweek (\d\d?)(?: of|,)? ((?:19|20)\d\d)\b/gi, (cx, r, w, y) => { const jan4 = Date.UTC(+y, 0, 4); return +w > 0 && +w < 54 ? hold(date(jan4 + ((1 - (new Date(jan4).getUTCDay() || 7)) + 7 * (w - 1)) * DAY), cx) : r; }],
  ['', /^how old is (?:someone|a person|somebody|\p{L}+)(?: who was)? born (?:on )?(.*\d.*[ /-].*\d)$/iu, '$1 to today'],
  ['', /^(.+) in (?:days?,? )?(?:hours?,? )(?:and )?minutes?$/i, (cx, r, a) => (/ and /.test(r) ? r : `${a} in hours and minutes`)],
  // 12 x 14 ft is a size, 12 × 14 ft is a sum
  // but 4 x 100 m is a relay
  ['', /^((?:\p{L}+ )?)([\d.]+) ?(?:x|by) ?([\d.]+)(?: ?(?:x|by) ?([\d.]+))? ?(ft|feet|foot|m|meters?|metres?|in|inch|inches|cm|mm|yd|yards?)(?=$| ?[x×*/] ?[$€£¥₹\uE000])/iu, (cx, r, w, a, b, c, u) => (b / a >= 10 ? r : `${w}${a} ${u} × ${b} ${u}${c ? ` × ${c} ${u}` : ''}`)],
  ['', /^([\d.]+) ?[x×*] ?([\d.]+) ?(ft|feet|foot|m|meters?|metres?|in|inch|inches|cm|mm|yd|yards?) (?=(?:in|to|as) (?:(?:sq|square) ?\p{L}+|\p{L}+(?:²|\^?2)|acres?|hectares?|sq\p{L}+)$)/iu, '$1 $3 × $2 $3 '],
  ['', /^(\d+) sets? (?:of|[×x*]) (\d+)(?: reps?)? (?:at|@|with|[×x*]) (?=\d)/i, '$1 × $2 × '],
  ['', /^([\d.,]+ ?(?:miles?|mi|km|kilomet(?:er|re)s?)) (?=[\d.]+ ?(?:mph|km\/h|kph|kmh)$)/i, '$1 / '],
  ['', /^([\d.]+) ?(?:lbs?|oz|kg|g|gal|gallons?|pounds?) @ (?=\d+\.\d\d$)/i, '$1 × '],
];
// Signs, fractions, times and units, before names and dates are held.
export const MARKS = [
  ['', /(?<![$€£¥₹] ?[\d.,]*)(?<=\d) K(?![\p{L}\d])/gu, ' kelvin'],
  ['', /(?<![\d'])"[^"]*"/g, ' '],
  ['', /\?\s*$/, ''],
  ['', /(?<=\d)º|º(?=[CF]\b)/g, '°'],
  ['', /(?<=\d) ?K(?= (?:in|to|as) (?:°|degrees )?(?:C|F|celsius|fahrenheit)\b)/g, ' kelvin'],
  ['', /^(.+?) with ([\d.]+ ?% (?:sales )?(?:tax|vat|gst|tip))(?= ?[/×*÷])/i, '($1 + $2)'],
  ['', /\bwith (?=[\d.]+ ?% (?:sales )?(?:tax|vat|gst|tip)\b)/gi, '+ '],
  ['', /(?<=\d ?)pts?(?= (?:in|to|as) (?:px|pixels?|r?em)$)|(?<=\d ?(?:px|pixels?|r?em) (?:in|to|as) )pts?$/gi, ' type point'],
  ['', /(?<=\d) to the (\d+)(?:st|nd|rd|th)(?: power)?\b/gi, '^$1'],
  ['', /(?<=\d) in in (?=\p{L})/giu, ' inches in '],
  ['', /\bmodulo\b/gi, 'mod'],
  ['', /\$[-−](?=\d)/g, '-$'],
  ['', /(^|[-+*/×÷(=]\s*)\|([^|]+)\|/g, '$1abs($2)'],
  // 5 × 10^3 m in km
  ['', /(?<![\d.,\p{L}])10\^([-−]?\d{1,2})(?=\s+\p{L})/gu, (cx, r, k) => String(10 ** +k.replace('−', '-'))],
  ['', /(?<=\d ?)mil(?= (?:in|to|as) (?:mm|cm|µm|um|in|inch(?:es)?|microns?|millimet(?:er|re)s?|thou)$)/i, 'thou'],
  ['', /(?<=\d) (?:barrels?|bbls?)(?= (?:in|to|as) )|(?<=\d.* (?:in|to|as) )(?:barrels?|bbls?)$/gi, ' bbl'],
  // 3/4", 1/125 second
  ['', /(?<![\d./,:] ?)(\d+) ?\/ ?(\d+)(?= ?(?:["″]|-?inch(?:es)?\b))/gi, (cx, r, a, b) => (+a < +b ? String(a / b) : r)],
  ['', /(?<![\d./$€£¥,:] ?)(\d+)\/(\d{3,4})(?= ?(?:s|secs?|seconds?)\b)/gi, (cx, r, a, b) => String(a / b)],
  // 1'000, πr
  ['', /(?<=\d)['’](\d{3})(?![\d"″])/g, '$1'],
  ['', /π(?=\p{L})/gu, 'π × '],
  ['', /(?<=\p{L})π/gu, ' × π'],
  // 6'2, 8' x 10'
  ['', /(?<=\d)(['′] ?)(\d{1,2}(?:\.\d+)?)(?![\d.'"′″]| ?(?:in|inch|inches|ft|feet)\b)/g, '$1$2"'],
  ['', /(?<=\d['"′″]) ?[x×*] ?(?=\d)/gi, ' × '],
  // 8:30/mile
  ['', /(?<![\d:])(\d+):([0-5]\d)(?: ?min(?:ute)?s?)? ?(?:\/|per) ?(mi|miles?|km|kilomet(?:er|re)s?)\b/gi, (cx, r, m, sec, u) => hold(num(+m + sec / 60, [[units.min, 1], [/^m/i.test(u) ? units.mi : units.km, -1]], { pace: true }), cx)],
  // $9.99 monthly for a year
  ['', /(?<=(?<!(?:at|@|adding|with|saving) )[$€£¥]\d[\d,.]*[km]?) (?:(dai|week|month|year|quarter|annual)ly|(?:a|per) month|every (day|week|month|year))(?= (?:for|in|to|as|over|[-+×x*/]) |$)/gi, (cx, r, l, w) => (l || w ? `/${l ? (/^dai/i.test(l) ? 'day' : /^ann/i.test(l) ? 'year' : l) : w}` : r)],
  // 5ft10, 1hr30
  ['', /(?<![\d.])(\d+) ?(?:ft|foot|feet) ?(\d+(?:\.\d+)?)(?: ?(?:in|inch|inches|"))?(?=$| (?:in|to|as) |\s*[-+×*/)])/gi, '$1 ft $2 inches'],
  ['', /(?<![\d.])(\d+) ?(?:h|hrs?|hours?) ?([0-5]?\d)(?=$| (?:in|to|as) |\s*[-+×*)])/gi, '$1 h $2 min'],
  ['', /(?<![\d.:])(\d{1,2})(?:([.:])([0-5]\d))? ?([ap])\.?m\b\.?/gi, (cx, r, h, dot, m, ap) => (+h && +h < 13 ? `${h}${m ? ':' + m : ''} ${ap.toLowerCase()}m` : r)],
  ['', /(?<![\d.:])(\d{1,2}:[0-5]\d) ?([ap])(?=$|\s*[-+–]|\s+to\b)/gi, '$1 $2m'],
  ['', /(?<=\d ?[ap]m\b.*[-+] ?\d+) ?H\b/g, ' h'],
  ['', /(?<=\d ?)pct\b/gi, '%'],
  ['', /\b(?:sqrt(?=\d)|(?<=^\s*|[-+*×/(]\s*)(?:square )?root (?:of )?(?=\d)(?!\d+ of\b))/gi, 'sqrt '],
  ['', /⋅(?= ?\d)/g, '×'],
  ['', /(?<![\d.,(])\d{1,2}(?:,\d\d)+,\d{3}(?![\d,])/g, (cx, r) => r.replace(/,/g, '')],
  // 2 hours and 30 minutes, 5 ft and 3 in: one amount, except in a list
  ['2 hours and 30 minutes in minutes', (s) => (/\b(?:between|average|avg|mean|sum|total|median|max\w*|min(?:imum)?|largest|smallest|larger|smaller|greater|lesser|difference|gcd|lcm|count|midpoint|halfway|convert)\b.*\band\b/i.test(s) ? s : s.replace(/(?<=\d ?)(\p{L}+),? and (?=\d[\d.]* ?(\p{L}+))/giu, (r, a, b) => {
    const [x, y] = [findUnit(a), findUnit(b)];
    return x?.length === 1 && y?.length === 1 && !x[0][0].cur && sameDim(x, y) && x[0][0].f > y[0][0].f ? `${a} ` : r;
  }))],
  // 9am Jan 1 2026
  ['', new RegExp(`(?<![\\d:])(\\d{1,2}(?::\\d\\d)? ?[ap]m),? (?:on )?(${MON} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?|\\d{4}-\\d\\d-\\d\\d)(?![\\d:])(?! ?[ap]m)`, 'gi'), (cx, r, t, d) => `${d} ${t}`],
  ['', /√/g, ' sqrt '],
  ['', /∛/g, ' cbrt '],
  ['', /[²³¹⁰⁴-⁹]+/g, (cx, r) => '^' + [...r].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join('')],
  ['', /(\d*)\s?([¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (cx, r, n, f) => String(+n + { '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 }[f])],
  // 1 1/2 pounds
  ['', /(?<![\d./,:])(\d+) (\d+)\/(\d+)(?![\d./])/g, (cx, r, n, a, b) => (+a < +b ? String(+n + a / b) : r)],
  // 1/2 cup
  ['', /(?<![\d./$€£¥,^²³] ?)(\d\d?)\/(\d\d?)(?=\s+(\p{L}+))/gu, (cx, r, a, b, w) => (+a < +b && findUnit(w)?.length === 1 && w !== 'in' ? String(a / b) : r)],
  QUARTERS,
  ['', /(?<![\p{L}$€£¥₹\d.,])(\d[\d,]*(?:\.\d+)?) ?(?:cents?|¢)(?!\p{L})/giu, (cx, r, n) => (minor(home) === 2 ? hold(num(n.replace(/,/g, '') / 100, [[units[home], 1]]), cx) : r)],
  ['', /(?<![\p{L}$€£¥₹\d.,])(\d[\d,]*(?:\.\d+)?) ?pence\b/giu, (cx, r, n) => hold(num(n.replace(/,/g, '') / 100, [[units.GBP, 1]]), cx)],
  ...TIME_SPELLINGS,
  // 1h20m + 45m
  ['1h20m + 45m', (s) => (/\d h \d+ min/.test(s) ? s.replace(/(?<=\d)\s?m\b(?![\^/])/g, ' min') : s)],
  ['', /\barc(sin|cos|tan)\b/gi, 'a$1'],
  ['', /\bnumber of (?=(?:days|weeks|months|years|hours|minutes|seconds|workdays|weekdays) )/gi, ''],
  ['', /(?<![\d.,])(\d[\d,]*(?:\.\d+)?) dozen\b/gi, (cx, r, n) => String(n.replace(/,/g, '') * 12)],
  ['', /\bhalf (?:a )?dozen\b/gi, '6'],
  ['', /^\s*(?:an? |one )?dozen\b(?! of)/i, '12'],
  // $5 AUD
  ['', /\$ ?(\d[\d,]*(?:\.\d+)?) ?(USD|CAD|AUD|NZD|HKD|SGD|TWD|MXN)\b/g, '$1 $2'],
  ...UNIT_SPELLINGS,
  ['', /(?<=(?<![\d.,])(?!0x)[\d.,]*\d)\s*x\s*(?=[$€£]?\d)/gi, (cx, r, at, all) => (/(^|\D)0$/.test(all.slice(0, at)) && r === 'x' ? r : ' × ')],
];
// Words that stand for a sum, once names and dates are held.
export const SUMS = [
  QUARTERS,
  ['', /(?<![\d\p{L}] ?)half +(?=\uE000)/giu, ' 0.5 × '],
  ['', /\bbase +\uE000(\d+)\uE001/gi, (cx, r, i) => (isPlain(cx.vals[i]) ? `base ${cx.vals[i].n}` : r)],
  ['', /(?<=\uE001) +to the (\d+)(?:st|nd|rd|th)(?: power)?\b/gi, '^$1'],
  // $200 per person × 4
  ['', /\bper (?!cent|annum|hundred|thousand|million|square|sq|cubic|cu|an? |mille)(\p{L}{3,})(?![\p{L}\d])/giu, (cx, r, w, at, all) => (w.toLowerCase() in cx.vars || findUnit(w) || unitAt(all.slice(at + 4, at + r.length + 12)) ? r : '')],
  ['', /(?<=[\p{L}\d] ?)\/ ?(?:person|people|head|guest|item|piece|page|step|seat|ticket)\b/giu, (cx, r) => (/\p{L}+$/u.exec(r)[0].toLowerCase() in cx.vars ? r : '')],
  // two thirds of 90
  ['', PARTS, (cx, r, k, w) => (cx.phrased = true) && `${hold(num((k ? HOW_MANY[k.toLowerCase()] : 1) / PART[w.toLowerCase()]), cx)} of `],
  ['', /\b(twice|double|triple)\s+(?=[$€£]?[\d(\uE000])/gi, (cx, r, w) => { cx.phrased = true; return /^triple/i.test(w) ? '3 × ' : '2 × '; }],
  ...WORDOPS,
  ['', /(?<=[\d%\uE001\p{L}])\s+x\s+(?=[\d$€£(\uE000])/giu, ' × '],
];
