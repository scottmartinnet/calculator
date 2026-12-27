import { findZone } from '../zones.ts';
import { findUnit } from './amounts.ts';
import { DAYS } from './dates.ts';
import type { Rule } from './rules.ts';
import { lookup } from './values.ts';

export const WORDOPS: Rule[] = [
  ['10 times 4', /\b(?:multiplied by|times)\b/gi, '×'],
  ['10 divided by 4', /\bdivided by\b/gi, '/'],
  ['five plus five', /\bplus\b/gi, '+'],
  ['50 minus 10', /\bminus\b/gi, '-'],
  ['5 to the power of 3', /\b(?:raised )?to the power(?: of)?\b/gi, '^'],
  ['2 ** 10', /\*\*/g, '^'],
  ['2 exponent 4', /\b(?:raised to|exponent)\s+(?=[\d(\uE000-])/gi, '^'],
  ['$60,000 per year per month', /\bper\b/gi, '/'],
  ['$80 less 20%', /(?<=[\d%)\uE001]\s+)less\s+(?=[\d$€£(\uE000])/gi, '- '],
  ['5 > 3 && 2 < 1', /&&/g, ' and '],
  ['3 > 2 || 5 > 6', /\|\|/g, ' or '],
  ['5 squared', /(?<=[\d%)\uE001]\s*)\bsquared\b/gi, '^2'],
  ['5 cubed', /(?<=[\d%)\uE001]\s*)\bcubed\b/gi, '^3'],
  ['5 cm squared in mm²', /(?<=\p{L})\s+squared\b/giu, '^2'],
  ['2 cm cubed', /(?<=\p{L})\s+cubed\b/giu, '^3'],
  ['100 – 20', /[−–—]/g, '-'],
  ['10 ÷ 4', /÷/g, '/'],
  ['4 · 5', /[·∙]/g, '×'],
  ['year percentage', /\b(percent|percentage)\b/gi, '%'],
];

// Units whose written form contains a number, dot or dash become one word.
export const UNIT_SPELLINGS: Rule[] = [
  ['12 work hours', /\b(?:work|working|business) (day|hour)(s?)\b/gi, 'work$1$2'],
  [
    '$60,000 per year per month',
    /(?:\bper|\ban?|\/) ?(year|month|week|day|hour) (?:per|\/) ?(year|month|week|day|hour)\s*$/gi,
    'per $1 in /$2',
  ], // $60,000 per year per month
  ['7.84 L/100km', /\b(l|lit(?:er|re)s?)(?:\/100 ?| per 100 ?)(?:km|kilomet(?:er|re)s?)\b/gi, '$1/hundredkm'],
  ['100 N·m in lb-ft', /(?<!\p{L})N[⋅·∙]m\b/gu, 'Nm'],
  ['30 pound-force per square inch in kPa', /(?<!\p{L})(?:pounds?|lbs?)[- ]?f(?:orce)? per square inch(?:es)?\b/giu, 'psi'],
  ['1 lb/in² in kPa', /(?<!\p{L})(?:lbs?|pounds?) ?\/ ?in(?:²|\^2)/giu, 'psi'],
  ['2 kilopound-force per square inch in psi', /\bkilopounds?[- ]force per square inch(?:es)?\b/gi, 'ksi'],
  ['2 megapound-force per square inch in psi', /\bmegapounds?[- ]force per square inch(?:es)?\b/gi, 'Mpsi'],
  ['50 pound-force in N', /\bpounds?[- ]force\b/gi, 'lbf'],
  ['40 ozf-in in Nm', /(?<!\p{L})ozf?[⋅·∙-]in(?!\p{L})/giu, 'ozfin'],
  ['73.76 lbf⋅ft', /(?<!\p{L})(?:lbf?[⋅·∙\- ]ft|ft[⋅·∙\- ]lb[fs]?|foot[- ]pounds?|pound[- ]f(?:oo|ee)t)(?!\p{L})/giu, 'lbfft'],
  ['60 inch-pounds in Nm', /(?<!\p{L})(?:lbf?[⋅·∙-]in|in[⋅·∙-]lb[fs]?|inch[- ]pounds?|pound[- ]inch(?:es)?)(?!\p{L})/giu, 'lbfin'],
];

export const TIME_SPELLINGS: Rule[] = [
  ['09:05:03 P.M.', /\b([ap])\.\s?m\.(?!\w)/gi, '$1m'],
  ['2h:05:40', /\b(\d+)\s?h:(\d\d?)(?:m|:(\d\d?)s?)?(?![\w:])/gi, (cx, r, h, m, x) => `${h} h ${m} min${x ? ` ${x} s` : ''}`],
  ['1:34 hour', /(?<![\d:])(\d+):([0-5]\d)\s?(?:hours?|hrs?)\b/gi, '$1 h $2 min'],
  ['2:35 min', /(?<![\d:])(\d+):([0-5]\d)\s?(?:minutes?|mins?|s|secs?)\b/gi, '$1 min $2 s'],
  ['1945h', /(?<![\d.,$€£])([01]\d|2[0-3])([0-5]\d)h\b/g, '$1:$2'],
  [
    '1900 PST to UTC',
    /(?<![\d.,$€£])([01]\d|2[0-3])([0-5]\d)(?=\s(?!AM|PM)([A-Z]{2,4})\b)/g,
    (cx, r, h, m, z) => (findZone(z) && !findUnit(z) ? `${h}:${m}` : r),
  ],
  ['2h:05:40', /(\d)\s?(?:h|hrs?|hours?)\s?(\d+)\s?m(?:ins?)?(?=\s?\d)/gi, '$1 h $2 min '],
  ['1h20m + 45m', /(\d)\s?(?:h|hrs?|hours?)\s?(\d+)\s?m(?:ins?|inutes?)?(?!\p{L})/giu, '$1 h $2 min'],
  ['2h30 / 2', /(\d)h(\d\d?)(?![\p{L}\d.:])/gu, '$1 h $2 min'],
  ['5m 20s', /(\d)\s?m\s?(?=\d+\s?s(?:ecs?|econds?)?\b)/gi, '$1 min '],
];

export const PART: Record<string, number> = {
  half: 2,
  halves: 2,
  third: 3,
  quarter: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};
export const HOW_MANY: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};
export const PARTS = new RegExp(
  `(?<![\\d\\uE001] ?|\\p{L})(?:(${Object.keys(HOW_MANY).join('|')})[ -])?(${Object.keys(PART).join('|')})s?\\s+of\\s+(?:the\\s+)?(?=[$€£]?\\d|[(\\uE000])`,
  'giu',
);
// A word written straight onto a bracket is a function; one we don't have must not fall away and leave its number.
export const NOT_FUNCTIONS =
  /^(of|on|off|mod|and|or|not|xor|in|to|as|is|per|by|x|at|for|from|if|then|else|pi|e|tau|phi|times|plus|minus|total|a|an)$/i;

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const COUNT = `(?:${[...ONES, ...Object.keys(TENS)].join('|')}|hundred|thousand|million|billion)`;
const COUNTS = new RegExp(
  `(^\\s*|[-+*/×÷(=]\\s*|\\b(?:of|to|from|by|times|plus|minus|and|is)\\s+)(${COUNT}(?:(?:[ -]|\\sand\\s)${COUNT})*)(?=\\s*(?:$|[-+*/×÷)%^])|\\s+(\\p{L}+))`,
  'giu',
);
const AFTER_COUNT = /^(percent|percentage|times|plus|minus|divided|multiplied|of|squared|cubed|to|in|as|dozen)$/i;
// "twenty five + ten", "seven days in hours"; "one coffee $5" stays a label
export const spellOut = (s: string) =>
  s.replace(COUNTS, (r, before: string, words: string, next: string) => {
    if (next && !AFTER_COUNT.test(next) && !findUnit(next)) return r;
    let sum = 0,
      part = 0;
    for (const w of words.toLowerCase().split(/[ -]+/)) {
      const one = ONES.indexOf(w),
        big = lookup({ thousand: 1e3, million: 1e6, billion: 1e9 }, w);
      if (one >= 0) {
        if (part % 10 && one) return r;
        part += one;
      } else if (TENS[w]) {
        if (part % 100) return r;
        part += TENS[w];
      } else if (w === 'hundred') part = (part || 1) * 100;
      else if (big) {
        sum += (part || 1) * big;
        part = 0;
      }
    }
    return before + (sum + part);
  });
// Amounts and times the way people say them, put into figures: half an hour, a week from today, quarter past 3.
const SPAN = 'minute|hour|day|week|fortnight|month|quarter|year|decade';
const DAYWORD = `(?:(?:next|last|this) )?(?:${DAYS.join('|')})|today|tomorrow|yesterday`;
const isUnit = (w: string) => {
  const u = findUnit(w);
  return u?.length === 1 && !u[0][0].cur;
};
const figure = (w: string) => HOW_MANY[w.toLowerCase()] ?? w;
export const PLAIN_WORDS: Rule[] = [
  ['the square root of 16', /^(?:the|calculate|compute|find) (?=\p{L}|\d)/iu, ''],
  ['how long until April 15 2027', /^how long (?:until|till|til|to) /i, 'time until '],
  ['how long from 9am to 5pm', /^how long (?:is |does |from (?=.* (?:to|until|till) ))/i, ''],
  ['how many hours are in 3 days', /^how many (\p{L}+) are (?:there )?in /iu, '$1 in '],
  ['5 km is how many miles', / (?:is|equals?|are|=) how many (\p{L}+)$/iu, ' in $1'],
  ['sqrt of 16', /\b(sq(?:uare )?r(?:oo)?t|cbrt|ln|sin|cos|tan) of (?=[\d(])/gi, (cx, r, w) => `${/^sq/i.test(w) ? 'sqrt' : w} `],
  [
    'time between 9am and 5:30pm',
    /^(?:time|duration) (?:between (.+) and|from (.+) (?:to|until|till)) (.+)$/i,
    (cx, r, a, b, c) => (/\d ?[ap]m\b|:\d\d|noon|midnight/i.test(r) && !/\b(?:at|with|adding)\b/i.test(r) ? `${a || b} to ${c}` : r),
  ],
  ['9am until 5pm', /(\d(?::[0-5]\d)? ?[ap]m|noon|midday|midnight) (?:un)?till? (?=\d|noon|midday|midnight)/gi, '$1 to '],
  [
    '9am tomorrow',
    new RegExp(`(\\d{1,2}(?::[0-5]\\d)? ?[ap]m|noon|midday|midnight) (?:on )?(${DAYWORD})\\b(?! at| \\d)`, 'gi'),
    '$2 at $1',
  ],
  [
    '9-5pm',
    /(?<![\d.:/$€£¥%]|\p{L}\p{L} )(\d{1,2})(:[0-5]\d)? ?(-|–|—|to|until|till|til) ?(\d{1,2})(:[0-5]\d)? ?([ap])m\b/giu,
    (cx, r, h, m, w, k, n, ap) => {
      if (+h < 1 || +h > 12 || +k < 1 || +k > 12) return r;
      const at = (h: string, m: string, p: boolean) => ((+h % 12) + (p ? 12 : 0)) * 60 + +(m || ':0').slice(1),
        p = /p/i.test(ap),
        same = at(h, m, p) < at(k, n, p);
      return `${h}${m || ''} ${same === p ? 'pm' : 'am'} to ${k}${n || ''} ${ap}m`;
    },
  ],
  [
    '9am to 5',
    /(\d{1,2})(:[0-5]\d)? ?([ap])m ?(-|–|—|to|until|till|til) ?(\d{1,2})(:[0-5]\d)?(?=$| ?[-+×*] ?\d| in )(?! ?[-+] ?\d+ ?[ap]m)/gi,
    (cx, r, h, m, ap, w, k, n) => {
      if (+h > 12 || +k < 1 || +k > 12 || (/^[-–—]$/.test(w) && !n && +k < 1)) return r;
      const at = (h: string, m: string, p: boolean) => ((+h % 12) + (p ? 12 : 0)) * 60 + +(m || ':0').slice(1),
        a = at(h, m, /p/i.test(ap)),
        wait = (p: boolean) => (at(k, n, p) - a + 1440) % 1440 || 1440;
      return /^[-–—]$/.test(w) && !n ? r : `${h}${m || ''} ${ap}m to ${k}${n || ''} ${wait(false) < wait(true) ? 'am' : 'pm'}`;
    },
  ],
  ['add 5, 6 and 7', /^add (.+) and (.+)$/i, 'sum of $1 and $2'],
  ['multiply 5 by 6', /^multiply (.+?) (?:by|and|with) (.+)$/i, '($1) × ($2)'],
  ['divide 10 by 4', /^divide (.+?) by (.+)$/i, '($1) / ($2)'],
  ['days left in the year', /\b(\p{L}+) left (?:in )?(?:this |the )?(month|year)$/iu, '$1 left in this $2'],
  ['days this month', /^days (?:in )?this month$/i, (cx) => 'day of month on end of month'],
  ['days this year', /^days (?:in )?this year$/i, 'day of year on end of year'],
  ['20% off of $60', /\boff of\b/gi, 'off'],
  [
    '20% discount on $80',
    /^(?:save |saving )?([$€£¥]?[\d.,]+ ?%?)(?: (?:discount|saving|savings|rebate|off))? on (?=[$€£¥]?\d)/i,
    (cx, r, a) => (/^sav|discount|sav|rebate|off/i.test(r) ? `${a} off ` : r),
  ],
  ['$20 off $80', /^([$€£¥][\d.,]+k?) off ([$€£¥][\d.,]+k?)\b/i, '$2 - $1'],
  ['$80 with $10 off', /(?<=[$€£¥][\d.,]+k?) (?:with |after |less )(?=[$€£¥][\d.,]+k? (?:off|discount)\b)/gi, ' - '],
  ['once a week in /year', /\bonce (?=(?:an?|per|every|each) )/gi, '1 times '],
  ['500 mg twice a day for 10 days', /\btwice (?=(?:an?|per|every|each) )/gi, '2 times '],
  [
    '500 mg twice a day for 10 days',
    /(\d(?: ?\p{L}{1,9})?),? (\d+) (?:times|x) (?:an?|per|every|each) (?=(?:minute|hour|day|week|month|year)\b)/giu,
    '$1 × $2/',
  ],
  ['3 times a week for 4 weeks', /^(\d+) (?:times|x) (?:an?|per|every|each) (?=(?:minute|hour|day|week|month|year)\b)/i, '$1/'],
  [
    '$120 in 4 payments',
    / in (\d+) (?:equal |monthly |weekly |annual |yearly )?(?:payments|installments|instalments|parts|shares|pieces)\b/gi,
    ' / $1',
  ],
  ['3 items, $80 each', /^(?:\p{L}+ )?(\d+) \p{L}+,? ([$€£¥][\d.,]+) (?:each|apiece)\b/iu, '$1 × $2'],
  ['$6/dozen × 3 dozen', /(?:\/ ?|\bper )dozen\b/gi, '/12'],
  [
    '$20 for 750 ml in $/L',
    /^([$€£¥][\d.,]+) for (\d[\d.,]* ?[\p{L} ]+?) ((?:in|as|to) [$€£¥\p{L}]+ ?(?:\/|per) ?\p{L}+)$/iu,
    '($1 / ($2)) $3',
  ],
  ['$12 each, qty 5', /^([$€£¥][\d.,]+) (?:each,? )?(?:qty|quantity) (\d+)$/i, '$1 × $2'],
  ['6 at $3/ea', /(?<=\d)\/ ?(?:ea|each)\b/gi, ''],
  [
    '90th day of 2027',
    /\b(\d{1,3})(?:st|nd|rd|th) day of ((?:19|20)\d\d)$|\bday (\d{1,3}) of ((?:19|20)\d\d)$/i,
    (cx, r, n, y, m, z) => `${y || z}-01-01 + ${+(n || m) - 1} days`,
  ],
  ['a hundred thousand', /\ba (?=(?:hundred|thousand|million|billion)\b)/gi, 'one '],
  ['a couple of days in hours', /\b(?:a )?couple (?:of )?(?=(\p{L}+))/giu, (cx, r, w) => (isUnit(w) ? '2 ' : r)],
  ['half a percent of 1000', /\bhalf (?:an? |of an? )?(?:percent|%)/gi, '0.5%'],
  [
    'two and a half hours in minutes',
    /\b(an?|one|two|three|four|five|six|seven|eight|nine|\d+) and a half\b/gi,
    (cx, r, n) => `${+figure(n) + 0.5}`,
  ],
  [
    'an hour and a half',
    /\b(an?|one|two|three|four|five|six|seven|eight|nine|\d+) (\p{L}+) and a (half|quarter)\b/giu,
    (cx, r, n, w, p) => (isUnit(w) ? `${+figure(n) + (p[0].toLowerCase() === 'h' ? 0.5 : 0.25)} ${w}` : r),
  ],
  ['half an hour', /(?<![\d\p{L}] ?)(?:a )?half(?: an? | |-)(?!of\b)(\p{L}+)/giu, (cx, r, w) => (isUnit(w) ? `0.5 ${w}` : r)],
  [
    'quarter pound in g',
    /(?<![\d\p{L}/] ?)(?:(a|one|two|three) )?quarters?(?: of an? | )(?!of\b)(\p{L}+)/giu,
    (cx, r, n, w) => (isUnit(w) ? `${+figure(n || 'a') / 4} ${w}` : r),
  ],
  ['half 80', /(?<![\d\p{L}] ?)half (?=[$€£¥]?\d)(?!\d+(?::|st\b|nd\b|rd\b|th\b| ?[ap]m\b))/giu, 'half of '],
  ['a week from today', new RegExp(`\\ban? (${SPAN})(?= (?:from|after|before|since)\\b)`, 'gi'), '1 $1'],
  ['Q3 2027', /\bq[1-4] (?:19|20)\d\d$/i, (cx, r, at) => (at ? r : '')],
  ['3 weeks later', /(\d+ (?:days?|weeks?|months?|years?)) (?:later|hence)$/i, '$1 from today'],
  [
    'quarter past 3',
    /\b(quarter|half|\d\d?)(?: minutes?)? past (\d\d?)(?![\d:.])/gi,
    (cx, r, m, h) => `${h}:${{ q: 15, h: 30 }[m[0].toLowerCase()] ?? m.padStart(2, '0')}`,
  ],
  [
    'quarter to 5',
    /\b(quarter|\d\d?(?= minutes?)) (?:minutes? )?to (\d\d?)(?![\d:.%]| ?\p{L}{3})/giu,
    (cx, r, m, h) => `${((+h + 10) % 12) + 1}:${60 - (/^q/i.test(m) ? 15 : +m)}`,
  ],
  ["8 o'clock + 2 hours", /\b(\d\d?) ?o['’]?clock\b/gi, '$1:00'],
  [
    '50 bps of $10000',
    /(?<=\d ?)(?:basis points?|bps)\b(?! ?(?:in|to|as) \p{L}|\/)/giu,
    (cx, r, at, all) => (/\d ?(?:[kmgt]?i?b|bytes?|s|sec|min|h)\b/i.test(all) ? r : ' basispoints'),
  ],
  ['50 bps of $10000', /(\d[\d,.]*) +basispoints/g, (cx, r, n) => `${+n.replace(/,/g, '') / 100}%`],
  ['$100 tax 8%', /(?<=[$€£¥]\d[\d,.]*) (?:with )?(tax|tip|vat|gst) ([\d.]+ ?%)/gi, ' + $2 $1'],
  [
    '12 ft by 15 ft',
    /(\d(?: ?\p{L}{1,6})?) by (?=\d)/giu,
    (cx, r, a, at, all) =>
      /\b(?:\p{L}*(?:creas|rais|reduc|lower|grow|grew|cut|divid|multipl|split|discount|shar|mark|ros|fell|drop|rais)\p{L}*|up|down|due|pay|paid)\b/iu.test(
        all,
      )
        ? r
        : `${a} × `,
  ],
];
