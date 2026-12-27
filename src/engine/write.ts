import { fromUS, type Region } from '../numbers.ts';
import { units, CRYPTO, type Term } from '../units.ts';
import { convert, local, symbolOf, unitName } from './amounts.ts';
import { measures, type Cx, type System, type Format } from './context.ts';
import { midnight, cap, MONTHS, twoParts } from './dates.ts';
import { writeTimecode } from './timecodes.ts';
import { fail, lookup, isMoney, round, DAY, isTime, num, type Value } from './values.ts';
import type { Result } from './sheet.ts';

const TO_US: Record<string, string> = {
  km: 'mi',
  m: 'ft',
  cm: 'in',
  mm: 'in',
  kg: 'lb',
  g: 'oz',
  t: 'ton',
  L: 'gal',
  cL: 'fl oz',
  dL: 'fl oz',
  mL: 'fl oz',
  ha: 'acre',
  '°C': '°F',
};
const TO_METRIC: Record<string, string> = {
  mi: 'km',
  yd: 'm',
  ft: 'm',
  in: 'cm',
  st: 'kg',
  lb: 'kg',
  oz: 'g',
  ton: 't',
  'long ton': 't',
  gal: 'L',
  qt: 'L',
  pint: 'mL',
  'fl oz': 'mL',
  acre: 'ha',
  '°F': '°C',
};
// 3 km as 1.86 miles, unless the line says which unit it wants. Only plain measures and speeds.
export function toLocal(v: Value, body: string, system: System | undefined, cx: Cx) {
  if (v.t !== 'num' || v.asked || v.as || v.raw || v.lap || v.pace || /(?<!\d)\s(?:in|into|to|as)\s+[^\d\s]/i.test(body)) return v;
  if (!v.u.length || v.u.length > 2) return v;
  const [[u, p], per] = v.u as [Term, Term?];
  if ((per && !(per[1] === -1 && per[0].time && p === 1 && u.dim?.L === 1)) || p < 1) return v;
  if (u.dim?.K && /\S\s*[-+*/×÷−]/.test(body)) return v; // 20 °C − 5 °C is a difference, which converts another way
  const map = system === 'metric' ? TO_METRIC : TO_US,
    id = Object.keys(map).find((k) => units[k] === u || measures?.get(units[k]) === u);
  if (!id) return v;
  const to = id === 't' && system === 'imperial' ? 'long ton' : map[id];
  return { ...convert({ ...v, parts: undefined }, [[local([[units[to], 1]])[0][0], p], ...(per ? [per] : [])], cx), dp: v.dp };
}

/* ---------- display ---------- */
const group = (n: number, min: number, max: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
function plainNumber(n: number, dp?: number) {
  if (!Number.isFinite(n)) fail(Number.isNaN(n) ? '' : 'too large');
  const a = Math.abs(n);
  if (dp !== undefined) return group(n, dp, dp);
  if (a && (a >= 1e15 || a < 1e-9)) return Number(n.toPrecision(10)).toString().replace('e+', 'e');
  return group(Number(n.toPrecision(14)) || 0, 0, a < 1e-4 ? 14 : 10);
}
const measured = (n: number) => {
  const a = Math.abs(n);
  return a && (a < 0.01 || a >= 1e15) ? plainNumber(Number(n.toPrecision(3))) : group(n || 0, 0, 2);
};
const places: Record<string, number> = {};
export const minor = (code: string) =>
  (places[code] ??= CRYPTO.includes(code)
    ? 2
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits!);
const finest = (code: string) => (CRYPTO.includes(code) ? 8 : minor(code)); // 0.00002038 BTC is worth showing
// Money is worth what it shows: a line's amount is rounded to cents before anything else uses it.
export const cents = (v: Value) => {
  if (!isMoney(v) || v.u[0][1] !== 1) return v;
  const n = round(Math.abs(v.n), finest(v.u[0][0].cur!));
  return !n && v.n ? v : { ...v, n: v.n < 0 ? -n : n };
}; // $0.004 is not nothing
function money(n: number, code: string, dp: number | undefined, most = dp ?? finest(code), f?: Format) {
  const least = 10 ** -finest(code) / 2;
  if (dp === undefined && n && Math.abs(n) < least) most = Math.min(15, 1 - Math.floor(Math.log10(Math.abs(n))));
  let s = group(round(Math.abs(n), most), dp ?? minor(code), most);
  if (f?.zeros === false && dp === undefined) s = s.replace(/\.0+$/, '');
  const sym = symbolOf(code, f),
    sign = n < 0 && /[1-9]/.test(s) ? '-' : '';
  return sym ? sign + sym + s : `${sign}${s} ${code}`;
}
function fraction(n: number) {
  let [h0, k0, h, k] = [0, 1, 1, 0],
    x = Math.abs(n);
  for (let i = 0; i < 20; i++) {
    const a = Math.floor(x);
    [h0, k0, h, k] = [h, k, a * h + h0, a * k + k0];
    if (Math.abs(h / k - Math.abs(n)) < 1e-10 || k > 1e5) break;
    x = 1 / (x - a);
  }
  const whole = Math.floor(h / k),
    top = h - whole * k,
    sign = n < 0 ? '-' : '';
  if (!top) return `${sign}${whole}`;
  const glyph =
    lookup(
      {
        '1/4': '¼',
        '1/2': '½',
        '3/4': '¾',
        '1/3': '⅓',
        '2/3': '⅔',
        '1/5': '⅕',
        '2/5': '⅖',
        '3/5': '⅗',
        '4/5': '⅘',
        '1/6': '⅙',
        '5/6': '⅚',
        '1/8': '⅛',
        '3/8': '⅜',
        '5/8': '⅝',
        '7/8': '⅞',
      },
      `${top}/${k}`,
    ) || `${top}/${k}`;
  return sign + (whole ? `${whole} ${glyph}` : glyph);
}
const otherDay = (k: number) =>
  k ? lookup({ '-1': 'Yesterday, ', 1: 'Tomorrow, ' }, String(k)) || `${Math.abs(k)} days ${k < 0 ? 'earlier' : 'later'}, ` : '';
const clock = (min: number) => {
  const m = Math.floor(((round(min, 4) % 1440) + 1440) % 1440),
    h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

// f: { dp } fixes the decimal places, { exact } shows money in full, { short } writes 3,300,000 as 3.3M ('exact': only when nothing is lost)
// { commas: false } and { symbol: false } leave out the thousands separators and the currency; { codes } writes USD for $
// { cents: false } leaves money unrounded, { zeros: false } drops .00, { compound: false } writes 5.5 ft for 5 ft 6 in
export const format = (v: Value, cx: Cx, f: Format = {}) => {
  if (v.t === 'text') return v.s;
  let s = write(v, cx, f);
  const cur = v.t === 'num' && v.u[0]?.[0].cur;
  if (f.symbol === false && cur) s = s.replace(symbolOf(cur, f) || ` ${cur}`, '');
  if (f.commas === false && v.t !== 'date') s = s.replace(/(?<=\d),(?=\d{3})/g, '');
  return fromUS(s, f.region);
};
// The figure alone, in full: 2150 for $2,150.00, 5 for 5%. Dates, times and words stay as they are shown.
export const bare = (r: Result, region?: Region) => {
  const v = r.value;
  if (!v || !('n' in v) || v.as || v.lap || v.pace || v.tc) return r.text;
  return String(Number((v.t === 'pct' ? v.n * 100 : v.n).toPrecision(14))).replace('.', fromUS('0.5', region)[1]);
};
// Whether an answer is written as 3.3M: always, never, or ('exact') only when that leaves nothing out.
export function shortens(v: Value | undefined | null, short: Format['short']) {
  if (!short || v?.t !== 'num' || Math.abs(v.n) < 1e5 || Math.abs(v.n) >= 1e15 || v.as || v.raw || v.lap || (v.u.length && !v.u[0][0].cur))
    return false;
  if (short !== 'exact') return true;
  const k = 1000 ** Math.min(4, Math.floor(Math.log10(Math.abs(v.n)) / 3));
  return Math.abs(round(v.n / k, 2) * k - v.n) < 1e-4;
}
function write(v: Value, cx: Cx, f: Format): string {
  if (f.dp !== undefined && v.dp === undefined && (v.t === 'num' || v.t === 'pct') && !v.parts && !v.as && !v.raw && !v.lap)
    v = { ...v, dp: f.dp };
  if (v.t === 'num' && shortens(v, f.short)) {
    let k = Math.min(4, Math.floor(Math.log10(Math.abs(v.n)) / 3));
    if (Math.abs(round(v.n / 1000 ** k, 2)) >= 1000 && k < 4) k++;
    const cur = v.u[0]?.[0].cur,
      body = group(Math.abs(v.n) / 1000 ** k, f.dp ?? 0, f.dp ?? 2) + ' kMBT'[k];
    return (
      (v.n < 0 ? '-' : '') +
      (cur ? symbolOf(cur, f) || '' : '') +
      body +
      (cur && !symbolOf(cur, f) ? ' ' + cur : '') +
      unitName(v.u.slice(cur ? 1 : 0))
    );
  }
  switch (v.t) {
    case 'bool':
      return String(v.b);
    case 'text':
      return v.s;
    case 'pct':
      return (v.dp !== undefined ? plainNumber(v.n * 100, v.dp) : group(Number((v.n * 100).toPrecision(12)) || 0, 0, 2)) + '%';
    case 'mult':
      return group(v.n, 0, 2) + 'x';
    case 'tod':
      return v.day ? otherDay(Math.floor(round(v.min, 6) / 1440)) + clock(v.min) : clock(v.min);
    case 'list':
      return fail();
    case 'date': {
      if (v.clock) return otherDay((midnight(v.ms) - midnight(cx.now)) / DAY) + clock((v.ms - midnight(v.ms)) / 6e4);
      const d = new Date(v.ms),
        y = d.getUTCFullYear();
      if (Number.isNaN(+d)) fail();
      if (v.monthly) return `${cap(MONTHS[d.getUTCMonth()])} ${y}`;
      return `${cap(MONTHS[d.getUTCMonth()])} ${d.getUTCDate()}${y !== new Date(cx.now).getUTCFullYear() ? ', ' + y : ''}${v.time ? ', ' + clock((v.ms - midnight(v.ms)) / 6e4) : ''}`;
    }
  }
  if (!Number.isFinite(v.n)) fail(Number.isNaN(v.n) ? '' : 'too large');
  if (v.raw) return String(v.n);
  if (v.as === 'fraction') return fraction(v.n);
  if (v.as === 'sci') return Number(v.n.toPrecision(10)).toExponential().replace('e+', 'e').toUpperCase();
  if (v.as === '1in') return `1/${plainNumber(round(1 / v.n, 4))}`;
  if (typeof v.as === 'number') {
    const r = Math.trunc(Math.abs(v.n)).toString(v.as);
    return (v.n < 0 ? '-' : '') + (lookup({ 16: '0x', 2: '0b', 8: '0o' }, String(v.as)) || '') + (v.as === 16 ? r.toUpperCase() : r);
  }
  if (v.tc) return writeTimecode(v.n, v.tc);
  if (v.lap) {
    const ms = Math.round(Math.abs(v.n * v.u[0][0].f) * 1000),
      s = Math.floor(ms / 1000);
    return (
      (v.n < 0 ? '-' : '') +
      [s / 3600, (s / 60) % 60, s % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':') +
      (ms % 1000
        ? '.' +
          String(ms % 1000)
            .padStart(3, '0')
            .replace(/0+$/, '')
        : '')
    );
  }
  if (v.pace) {
    const s = Math.round(v.n * 60);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}${unitName(v.u.slice(1))}`;
  }
  if (v.parts) return v.parts.map(([n, u]) => `${measured(n)} ${Math.abs(n) === 1 ? u.one : u.many}`).join(' ');
  if (!v.u.length) return plainNumber(v.n, v.dp);
  const endless = v.u.length === 1 && Math.abs(v.n - round(v.n, 6)) > 1e-9; // a named $2,000 / 3 still reads $666.67
  if (v.u[0][0].cur && v.u[0][1] === 1)
    return (
      (((f.exact && !endless) || f.cents === false) && v.dp === undefined
        ? money(Number(v.n.toPrecision(14)), v.u[0][0].cur, undefined, 10, f)
        : money(v.n, v.u[0][0].cur, v.dp, undefined, f)) + unitName(v.u.slice(1))
    );
  if (
    f.compound !== false &&
    v.dp === undefined &&
    !v.asked &&
    v.u.length === 1 &&
    v.u[0][1] === 1 &&
    [units.lb, units.ft].includes(v.u[0][0]) &&
    !Number.isInteger(round(v.n, 6)) &&
    Math.abs(v.n) < 1e4
  )
    return write({ ...v, parts: twoParts(v.n * v.u[0][0].f, v.u[0][0], v.u[0][0] === units.lb ? units.oz : units.in) }, cx, f); // 13 lb 8 oz, 5 ft 6 in
  if (v.dp === undefined && !v.asked && isTime(v) && units.s.f < v.u[0][0].f && v.n && Math.abs(v.n) < 0.01)
    return write(num(v.n * v.u[0][0].f, [[units.s, 1]]), cx, f); // 0.18 seconds, not 0.00005 hours
  const s = v.dp !== undefined ? plainNumber(v.n, v.dp) : measured(v.n),
    u = unitName(v.u, v.n);
  return s + (/^[/°′″]/.test(u) ? '' : ' ') + u;
}
