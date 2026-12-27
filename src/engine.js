import { units, findUnit as builtIn, currencyAt, symbols, systems, CRYPTO } from './units.js';
import { findZone, zoneOffset } from './zones.js';
import { toUS, fromUS } from './numbers.js';
import { findHoliday, isPublicHoliday, HOLIDAY } from './holidays.js';

/* Values
   num   { n, u: [[unit, power]], parts?, as? }   u is empty for a plain number
   pct   { n }          0.1 is 10%
   mult  { n }          4x
   date  { ms, time }   wall-clock time held as if it were UTC, so no daylight-saving surprises
   tod   { min }        time of day
   bool  { b }, text { s }, list { items } */
class CalcError extends Error {}
const fail = (m = '') => { throw new CalcError(m); };
const num = (n, u = [], extra) => ({ t: 'num', n, u, ...extra });
const pct = (n, extra) => ({ t: 'pct', n, ...extra });
const mult = (n) => ({ t: 'mult', n });
const text = (s) => ({ t: 'text', s });
const bool = (b) => ({ t: 'bool', b });
const date = (ms, time = false) => ({ t: 'date', ms, time });
const DAY = 864e5;

/* ---------- units ---------- */
let custom = new Map();       // units defined by the sheet being calculated, set at the start of each run
let measures = null;            // the kitchen and liquid measures of the chosen system, in place of the US ones
const local = (us) => (us && measures ? us.map(([u, p]) => [measures.get(u) || u, p]) : us);
let home = 'USD';                 // the currency that $ and "dollars" mean
let yen = 'JPY';                  // the currency that ¥ means: Japanese yen or Chinese yuan
let spans = 'auto';               // how the time between two dates is broken up
const findUnit = (w) => custom.get(w.toLowerCase()) || (/^(?:dollar|buck)s?$/i.test(w) ? [[units[home], 1]] : local(builtIn(w)));
const moneyAt = (s) => { const c = currencyAt(s); return c && s[0] === '$' ? { ...c, unit: units[home] } : c && s[0] === '¥' ? { ...c, unit: units[yen] } : c; };
const symbolOf = (code, f) => (f?.codes ? undefined : code === home ? '$' : code === 'USD' ? 'US$' : code === yen ? '¥' : code === 'JPY' ? undefined : symbols[code]);
export const plural = (w) => (/[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : /(s|x|z|ch|sh)$/i.test(w) ? w + 'es' : w + 's');
function defineUnit(name, v, cx) {      // v is what one of them is worth; none for a new kind of unit
  if (v && (v.t !== 'num' || !v.u.length || !(v.n > 0) || v.u.some(([u]) => u.off !== undefined))) fail(`give ${name} a size with a unit, such as 10 lb`);
  const u = { id: name, one: name, many: plural(name), dim: v ? dims(v.u) : { ['unit ' + name.toLowerCase()]: 1 }, f: v ? v.n * total(v.u, cx) : 1 };
  for (const n of [u.one, u.many]) custom.set(n.toLowerCase(), [[u, 1]]);
}
const factor = (u, cx) => {
  if (!u.cur || u.cur === 'USD') return u.f ?? 1;
  const r = cx.rates?.[u.cur];
  return r ? 1 / r : fail(`no exchange rate for ${u.cur}`);
};
// Against hours and minutes a workday is 8 hours unless set otherwise; against weeks and months it is a fifth of a week.
const hourly = (...us) => us.some((u) => u.time && u.f < DAY / 1000 && u.id !== 'workhour');
const sized = (u, cx, byHour) => (byHour && u.id === 'workday' ? dayHours * 3600 : byHour && u.id === 'workhour' ? 3600 : factor(u, cx));
const ratio = (a, b, cx) => { const h = hourly(a, b); return a === b ? 1 : sized(a, cx, h) / sized(b, cx, h); };
// Money over time goes by the usual books: 12 months, 52 weeks or 365 days to a year, and pay by the hour is for 40 of them a week.
const PERIODS = { decade: 0.1, year: 1, quarter: 4, month: 12, fortnight: 26, week: 52, workday: 260, day: 365, night: 365 };
const payRatio = (a, b) => {          // how many b in one a; null for the plain length of time
  const hours = (u) => ({ h: 1, workhour: 1, min: 60, s: 3600 })[u.id], short = (u) => ['day', 'night', 'week', 'fortnight'].includes(u.id);
  if (short(a) && short(b)) return null;
  const every = (u, other) => PERIODS[u.id] ?? (hours(u) && (['day', 'night', 'workday'].includes(other.id) ? PERIODS[other.id] * dayHours : 260 * dayHours) * hours(u));
  if (hours(a) && hours(b)) return null;
  const x = every(a, b), y = every(b, a);
  return x && y ? y / x : null;
};
const moneyRate = (us) => us.length === 2 && !!us[0][0].cur && us[0][1] === 1 && !!us[1][0].time && us[1][1] === -1;
const dims = (us) => {
  const d = {};
  for (const [u, p] of us) for (const k in u.dim) d[k] = (d[k] || 0) + u.dim[k] * p;
  for (const k in d) if (!d[k]) delete d[k];
  return d;
};
const key = (d) => Object.keys(d).sort().map((k) => k + d[k]).join();
const sameDim = (a, b) => key(dims(a)) === key(dims(b));
const same = (a, b) => a.length === b.length && a.every(([u, p]) => b.some(([v, q]) => u === v && p === q));
const total = (us, cx, byHour) => us.reduce((f, [u, p]) => f * sized(u, cx, byHour) ** p, 1);
const isTime = (v) => v.t === 'num' && v.u.length === 1 && v.u[0][1] === 1 && v.u[0][0].time;
const isMoney = (v) => v.t === 'num' && v.u.length === 1 && !!v.u[0][0].cur;
const isPlain = (v) => v.t === 'num' && !v.u.length;
const isRate = (v) => v.t === 'num' && v.u.some(([, p]) => p < 0);

const DENSITY = { water: 1, milk: 1.03, cream: 1, butter: 0.959, 'olive oil': 0.913, oil: 0.92, honey: 1.42, nutella: 1.259, flour: 0.53, sugar: 0.85, 'brown sugar': 0.93, 'powdered sugar': 0.56, rice: 0.85, salt: 1.2, oats: 0.41, cocoa: 0.42,
  'peanut butter': 1.09, 'almond flour': 0.41, 'coconut flour': 0.47, 'whole wheat flour': 0.48, 'bread flour': 0.51, cornstarch: 0.54, cornmeal: 0.66, 'baking powder': 0.97, 'baking soda': 0.93, breadcrumbs: 0.46, 'maple syrup': 1.33, 'corn syrup': 1.39, molasses: 1.42,
  yogurt: 1.03, 'sour cream': 1.02, 'cream cheese': 0.98, parmesan: 0.42, mayonnaise: 0.93, ketchup: 1.15, vinegar: 1.01, 'lemon juice': 1.03, 'coconut oil': 0.92, 'coconut milk': 0.96, 'chocolate chips': 0.72, almonds: 0.6, walnuts: 0.49, raisins: 0.61, gasoline: 0.745 };
const LIQUID = /^(water|milk|cream|oil|olive oil|vinegar|lemon juice|coconut milk)$/;
const foodIn = (s) => Object.keys(DENSITY).sort((x, y) => y.length - x.length).find((f) => new RegExp(`\\b${f}\\b`, 'i').test(s));

function convert(v, us, cx) {
  if (v.t === 'pct') v = num(v.n);
  if (v.t !== 'num') fail();
  // Between two dates, months and years are counted on the calendar: January 1 to October 1 is 9 months.
  const each = v.span && us.length === 1 && us[0][1] === 1 && { month: 1, quarter: 3, year: 12, decade: 120, century: 1200 }[us[0][0].id];
  if (each) { const [x, y] = v.span; let k = 0; while (addMonths(x, k + 1) <= y) k++; const from = addMonths(x, k); return num((k + (y - from) / (addMonths(x, k + 1) - from)) / each, us); }
  // turns and cycles: 1000 rpm in Hz
  const turning = (list) => list.length === 2 && list[0][0].id === 'rev' && list[1][1] === -1 && list[1][0].time, cycling = (list) => list.length === 1 && /Hz$/.test(list[0][0].id);
  if ((turning(v.u) && cycling(us)) || (cycling(v.u) && turning(us))) return num(v.n * total(v.u, cx) / total(us, cx) * (cycling(us) ? 1 / units.rev.f : units.rev.f), us);
  if (v.radians && key(dims(us)) === 'R1') return convert(num(v.n, [[units.rad, 1]]), us, cx);
  if (!v.u.length && v.loose) fail();             // "3 crates in kg": the 3 is not a bare number
  if (!v.u.length) return num(v.cancelled && !key(dims(us)) ? v.n / total(us, cx) : v.n, us);   // 6 hours / 3 days as hour/day
  if (same(v.u, us)) return num(v.n, us);
  if (!sameDim(v.u, us)) {
    // "€100 in pounds", "20 pounds in dollars": the pounds are sterling
    const sterling = (list) => list.map(([u, p]) => [u === units.lb ? units.GBP : u, p]);
    if (isMoney(v) && us[0][0] === units.lb) return convert(v, sterling(us), cx);
    if (us.length === 1 && us[0][0].cur && v.u.length === 1 && v.u[0][0] === units.lb) return convert(num(v.n, sterling(v.u)), us, cx);
    // cooking: mass <-> volume through a named ingredient
    const d = cx.density, a = key(dims(v.u)), b = key(dims(us));
    if (d && a === 'M1' && b === 'L3') return num(v.n * total(v.u, cx) / (d * 1000) / total(us, cx), us);
    if (d && a === 'L3' && b === 'M1') return num(v.n * total(v.u, cx) * d * 1000 / total(us, cx), us);
    // ounces of something poured: 12 oz in ml
    const poured = (list) => list.map(([u, p]) => [u === units.oz ? findUnit('fl oz')[0][0] : u, p]);
    if (!d && a === 'M1' && b === 'L3' && v.u[0][0] === units.oz) return convert(num(v.n, poured(v.u)), us, cx);
    if (!d && a === 'L3' && b === 'M1' && us[0][0] === units.oz) return convert(v, poured(us), cx);
    // astronomy: an hour of right ascension is 15 degrees
    const sky = 15 * units['°'].f / 3600;
    const hertz = (us) => us.some(([u]) => /Hz$/.test(u.id));
    if (v.n && (a === 'T1' && hertz(us) || b === 'T1' && hertz(v.u))) return num(1 / (v.n * total(v.u, cx)) / total(us, cx), us);
    if (a === 'T1' && b === 'R1') return num(v.n * total(v.u, cx) * sky / total(us, cx), us);
    if (a === 'R1' && b === 'T1') return num(v.n * total(v.u, cx) / sky / total(us, cx), us);
    // one rate is the other upside down: mpg and L/100km, km/h and min/km
    const rate = (us) => us.some(([, p]) => p < 0) && us.some(([, p]) => p > 0);
    if (v.n && rate(v.u) && rate(us) && sameDim(v.u, us.map(([u, p]) => [u, -p]))) return num(1 / (v.n * total(v.u, cx)) / total(us, cx), us);
    fail(`can't convert ${unitName(v.u)} to ${unitName(us)}`);
  }
  if (us.length === 1 && us[0][0].off !== undefined && v.u[0][0].off !== undefined) {
    const a = v.u[0][0], b = us[0][0];
    return num((v.n * a.f + a.off - b.off) / b.f, us);
  }
  const pay = moneyRate(v.u) && moneyRate(us) && v.u[1][0] !== us[1][0] && payRatio(us[1][0], v.u[1][0]);
  if (pay) return num(v.n * factor(v.u[0][0], cx) / factor(us[0][0], cx) * pay, us);
  const h = hourly(...v.u.map(([u]) => u), ...us.map(([u]) => u));
  return num(v.n * total(v.u, cx, h) / total(us, cx, h), us);
}

// hours/day: one unit over another of its own kind, which stays as written instead of cancelling
const share = (us) => us.length === 2 && us[0][1] * us[1][1] === -1 && key(us[0][0].dim) === key(us[1][0].dim);
function combine(a, b, sign, cx) {
  if (sign > 0 && a.u.some(([u, p]) => u.cur && p > 0) && b.u.some(([u, p]) => u.cur && p > 0)) fail("can't multiply money by money");
  const hz = (v) => v.u.length === 1 && v.u[0][1] === 1 && /Hz$/.test(v.u[0][0].id), data = (v) => v.u.length === 1 && v.u[0][0].dim.B;
  if (sign > 0 && hz(a) && data(b)) [a, b] = [b, a];
  if (sign > 0 && data(a) && hz(b)) return num(a.n * b.n * b.u[0][0].f, [...a.u, [units.s, -1]]);           // 44.1 kHz × 16 bits
  if (sign < 0 && b.lap && a.u.length === 1 && a.u[0][1] === 1 && ['mi', 'km'].includes(a.u[0][0].id)) b = num(b.n / 3600, [[units.h, 1]]);          // 26.2 miles / 2:45:30
  if (sign < 0 && a.lap && b.u.length === 1 && b.u[0][1] === 1 && ['mi', 'km'].includes(b.u[0][0].id)) return num(a.n / 60 / b.n, [[units.min, 1], [b.u[0][0], -1]], { pace: true });
  let n = sign > 0 ? a.n * b.n : a.n / b.n;
  if (!b.u.length && (a.u.length || !a.cancelled) && !b.cancelled) return num(n, a.u);
  const out = a.u.map((x) => [...x]);
  const own = [...out], shared = share(b.u);
  for (const [u, p0] of [...b.u].sort(([x], [y]) => own.some(([v]) => v === y) - own.some(([v]) => v === x))) {
    const p = p0 * sign;
    // Meet the same unit first, then one it cancels: 5 hours/day × 30 days is hours, not days.
    const alike = own.filter(([v, q]) => q && key(v.dim) === key(u.dim));
    const hit = alike.find(([v]) => v === u) || (shared && p0 < 0 && sign > 0 ? null : alike.find(([, q]) => q * p < 0) || alike[0]);
    if (hit) { const spent = u !== hit[0] && u.time && hit[0].time && Math.min(u.f, hit[0].f) >= DAY / 1000 && [a, b].some((v) => moneyRate(v.u)) && payRatio(u, hit[0]); n *= (spent || ratio(u, hit[0], cx)) ** p; hit[1] += p; } else out.push([u, p]);
  }
  let us = out.filter(([, p]) => p).sort(([u], [v]) => !!v.cur - !!u.cur);            // $24/month, not 24 $/month
  const money = us.filter(([u]) => u.cur), rest = us.filter(([u]) => !u.cur);
  if (money.length === 1 && rest.length > 1 && key(dims(rest)) === 'T-1') { n *= total(rest, cx) * 3600; us = [...money, [units.h, -1]]; }         // $0.12/kWh × 1500 W is an hourly cost
  if (!money.length && rest.length > 1 && key(dims(rest)) === 'T1') { n *= total(rest, cx) / 3600; us = [[units.h, 1]]; }          // 50 kWh / 7 kW
  if (rest.length > 1 && !key(dims(rest)) && !share(rest)) { n *= total(rest, cx); us = money; }
  if (us.filter(([, p]) => p > 0).length > 1) for (const lo of us.filter(([, p]) => p === -1)) {      // 100 W × 5 hours/day
    const hi = us.find(([u, p]) => p === 1 && key(u.dim) === key(lo[0].dim));
    if (hi) { n *= ratio(hi[0], lo[0], cx); us = us.filter((x) => x !== hi && x !== lo); }
  }
  const has = (d) => us.some(([u, p]) => p === 1 && key(u.dim) === key(d));
  const made = us.length < 2 && us[0]?.[1] === 1 || us.some(([u]) => u.cur) ? null
    : us.length === 2 && has(units.N.dim) && has({ L: 1 }) ? units['N⋅m']
    : us.some(([u]) => u.dim.I) && [units.W, units.V, units.A, units.Ω, units.Ah, units.Wh, units.h].find((u) => key(u.dim) === key(dims(us)));
  // kg × m/s² is newtons, joules per second is watts
  const plainly = !made && us.length > 1 && !us.some(([u]) => u.cur) && (us.some(([u, p]) => u.id === 'kg' && p === 1) && key(dims(us)) === key(units.N.dim) ? units.N : us.length === 2 && us[0][0].id.endsWith('J') && us[1][0].id === 's' && us[1][1] === -1 ? units.W : null);
  if (plainly) { n *= total(us, cx) / plainly.f; us = [[plainly, 1]]; }
  if (made) { n *= total(us, cx) / made.f; us = [[made, 1]]; }         // volts × amps = watts
  if (us.length > 1) {
    if (us[0][0].cur && us.every(([, p]) => p > 0)) us = [us[0]];            // $30 × 4 days
    else if (us[1][0].cur && us.length === 2 && us[0][1] === 1 && us[1][1] === 1) us = [us[1]];
    else if (key(dims(us)) === key(units.kWh.dim)) { n *= total(us, cx) / units.kWh.f; us = [[units.kWh, 1]]; }
    else if (us.filter(([, p]) => p > 0).length > 1) fail(`can't multiply ${unitName(a.u)} by ${unitName(b.u)}`);
  }
  const cancelled = !us.length && (a.u.length || b.u.length || a.cancelled || b.cancelled);
  return num(n, us, cancelled ? { cancelled } : undefined);
}

/* ---------- dates ---------- */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const monthIndex = (s) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const ymd = (y, m, d) => (m >= 0 && m < 12 && d >= 1 && d <= lastDay(y, m) ? date(Date.UTC(y, m, d)) : null);
const midnight = (ms) => Math.floor(ms / DAY) * DAY;
let dayHours = 8;                 // hours in a workday
let holidaysOff = true;          // US federal holidays are not workdays, unless the setting says otherwise
const isWork = (ms) => { const d = new Date(ms).getUTCDay(); return d > 0 && d < 6 && !(holidaysOff && isPublicHoliday(ms)); };

function addMonths(ms, k) {
  const d = new Date(ms), t = d.getUTCFullYear() * 12 + d.getUTCMonth() + k;
  const y = Math.floor(t / 12), m = t - y * 12;
  return Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay(y, m))) + (ms - midnight(ms));
}
function shift(d, dur, sign) {
  if (!dur.parts && !isTime(dur)) fail();
  let { ms, time } = d;
  for (const [n0, u] of dur.parts || [[dur.n, dur.u[0][0]]]) {
    const n = n0 * sign, whole = Number.isInteger(n);
    const months = { month: 1, quarter: 3, year: 12, decade: 120, century: 1200 }[u.id];
    if (months && Number.isInteger(n * months)) ms = addMonths(ms, n * months);
    else if (u.id === 'workday' && whole) { for (let k = Math.abs(n); k > 0;) { ms += Math.sign(n) * DAY; if (isWork(ms)) k--; } }
    else { ms += n * (u.id === 'workhour' ? 3600 : u.f) * 1000; if (u.f < DAY / 1000) time = true; }
  }
  const monthly = d.monthly && !time && (dur.parts || [[0, dur.u[0][0]]]).every(([, u]) => /^(month|quarter|year|decade|century)$/.test(u.id));
  return { ...date(time ? ms : midnight(ms + 1), time), ...(monthly && { monthly }) };
}
// A date written without a year means the nearest one that puts a before b: "today to Jan 15" in December is next January.
function inOrder(a, b) {
  const move = (d, k) => ({ ...d, ms: d.holiday ? d.holiday(new Date(d.ms).getUTCFullYear() + k) + (d.ms - midnight(d.ms)) : addMonths(d.ms, 12 * k) });
  const day = !a.time || !b.time, late = () => (day ? midnight(a.ms) > midnight(b.ms) : a.ms > b.ms);
  while (b.yearless && late()) b = move(b, 1);
  while (a.yearless && late()) a = move(a, -1);
  return [a, b];
}
function between(a, b) {
  let [x, y] = a.ms <= b.ms ? [a.ms, b.ms] : [b.ms, a.ms];
  if (!a.time || !b.time) { x = midnight(x); y = midnight(y); }
  let months = 0;
  if (!['days', 'weeks'].includes(spans)) while (addMonths(x, months + 1) <= y) months++;
  let left = (y - addMonths(x, months)) / 1000;
  const parts = [];
  const push = (n, id) => n && parts.push([n, units[id]]);
  if (spans === 'months') push(months, 'month'); else { push(Math.floor(months / 12), 'year'); push(months % 12, 'month'); }
  for (const id of [...(['auto', 'weeks'].includes(spans) ? ['week'] : []), 'day', 'h', 'min', 's']) { const n = Math.floor(left / units[id].f + 1e-9); push(n, id); left -= n * units[id].f; }
  return num((y - x) / DAY, [[units.day, 1]], { parts: parts.length ? parts : undefined, span: [x, y] });
}
const workdays = (x, y) => { let n = 0; for (let t = midnight(x); t < midnight(y); t += DAY) if (isWork(t)) n++; return n; };
const weekNumber = (ms) => { const d = new Date(midnight(ms)); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1) / 7); };

/* ---------- arithmetic ---------- */
function plus(a, b, sign, cx) {
  if ((a.tc || b.tc) && a.t === 'num' && b.t === 'num') {
    const tc = a.tc || b.tc, sec = (v) => (isFrames(v) ? v.n / tc : isPlain(v) ? fail('needs a unit, such as frames or seconds') : convert(v, [[units.s, 1]], cx).n);
    return timecode(sec(a) + sign * sec(b), tc);
  }
  if (a.tc && b.t === 'pct') return timecode(a.n * (1 + sign * b.n), a.tc);
  if (b.t === 'date' && a.t === 'date' && sign < 0 && a.yearless && b.yearless && a.ms - b.ms > 183 * DAY) return between(a, shift(b, num(1, [[units.year, 1]]), 1));          // Dec 28 - Jan 3 runs into the next year
  if (b.t === 'date' && a.t === 'date') return sign < 0 ? between(...(a.yearless && !b.yearless ? inOrder(b, a) : [b, a])) : fail("can't add two dates");
  if (a.t === 'date' && isPlain(b)) b = num(b.n, [[a.time ? units.h : units.day, 1]]);          // August 5 + 5
  if (a.t === 'tod' && isPlain(b)) b = num(b.n, [[units.h, 1]]);
  if (a.t === 'date' && isTime(b)) return shift(a, b, sign);
  if (b.t === 'date' && isTime(a) && sign > 0) return shift(b, a, 1);
  if (a.t === 'tod' && b.t === 'tod') {
    // 9am - 5pm and 10pm - 6am are stretches of time; 10:45 - 9:30 takes one time from another. The shorter of the two is meant.
    if (sign < 0) { const back = a.min - b.min; return back > 0 && back < 720 ? clockSpan(b, a) : clockSpan(a, b); }
    if (!a.plain && b.plain) return { t: 'tod', min: a.min + b.min, day: true };          // 3:45 pm + 2:30
    if (!a.plain || !b.plain) fail("can't add two clock times");
    return num((a.min + b.min) / 60, [[units.h, 1]], { parts: spanParts((a.min + b.min) * 60) });      // 0:45 + 1:30
  }
  if (a.t === 'num' && isTime(a) && a.parts && b.t === 'tod' && b.plain) return plus(a, num(b.min / 60, [[units.h, 1]], { parts: spanParts(b.min * 60) }), sign, cx);         // 8:15 + 7:45 + 8:00
  if (isTime(a) && b.t === 'tod' && sign > 0) return b.plain ? plus(a, num(b.min / 60, [[units.h, 1]], { parts: spanParts(b.min * 60) }), 1, cx) : plus(b, a, 1, cx);          // 3 hours + 9:30 am
  if (a.t === 'pct' && b.t === 'num' && b.u.length && sign > 0) return plus(b, a, 1, cx);          // 20% + $50
  if (a.t === 'tod' && isTime(b)) return { t: 'tod', min: a.min + sign * b.n * b.u[0][0].f / 60, day: true };
  if (b.t === 'pct' && a.t === 'num') {
    if (b.tax && sign < 0) return { ...a, n: a.n / (1 + b.n), parts: undefined };
    return num(a.n * (1 + sign * b.n), a.u);
  }
  if (a.t === 'pct' && (b.t === 'pct' || isPlain(b))) return pct(a.n + sign * b.n);
  if (a.t === 'mult' && (b.t === 'mult' || isPlain(b))) return mult(a.n + sign * b.n);
  if (a.t !== 'num' || b.t !== 'num') fail();
  if (!a.u.length) return num(a.n + sign * b.n, b.u, !b.u.length && a.as ? { as: a.as } : undefined);
  if (!b.u.length) return num(a.n + sign * b.n, a.u);
  if (!sameDim(a.u, b.u)) fail(`can't ${sign > 0 ? 'add' : 'subtract'} ${unitName(a.u)} and ${unitName(b.u)}`);
  if (isTime(a) && isTime(b) && (a.parts || b.parts || a.u[0][0] !== b.u[0][0]) && !a.lap && !b.lap) {      // 1h20m + 45m, 2 days + 5 hours
    const n = a.n + sign * convert(b, a.u, cx).n, parts = mixed(n, a.u[0][0], b.u[0][0]);
    if (parts) return num(n, a.u, { parts });
  }
  const target = isMoney(a) || isRate(a) ? b.u : a.u;
  if (a.lap || b.lap) return num(convert(a, a.u, cx).n + sign * convert(b, a.u, cx).n, a.u, { lap: true });
  return num(convert(a, target, cx).n + sign * convert(b, target, cx).n, target);
}
function clockSpan(a, b) {
  const m = ((b.min - a.min) % 1440 + 1440) % 1440;
  return num(m / 60, [[units.h, 1]], { parts: spanParts(m * 60) });
}
function times(a, b, sign, cx) {
  if (a.tc || b.tc) { const r = times({ ...a, tc: undefined }, { ...b, tc: undefined }, sign, cx); return isTime(r) ? { ...r, tc: a.tc || b.tc } : r; }
  if (sign < 0 && b.n === 0) fail("can't divide by zero");
  const soft = (v) => v.t === 'pct' || v.t === 'mult';
  if (soft(a) && soft(b)) return a.t === 'pct' && b.t === 'pct' && sign < 0 ? num(a.n / b.n) : { t: a.t, n: sign > 0 ? a.n * b.n : a.n / b.n };
  if (soft(b) && a.t === 'num') return num(sign > 0 ? a.n * b.n : a.n / b.n, a.u);
  if (a.t === 'pct' && isPlain(b) && sign < 0) return pct(a.n / b.n);
  if (a.lap && isPlain(b)) return num(sign > 0 ? a.n * b.n : a.n / b.n, a.u, { lap: true });
  if (isTime(a) && isPlain(b) && (['h', 'min'].includes(a.u[0][0].id) || sign < 0 && ['week', 'day'].includes(a.u[0][0].id))) {              // 25 min / 12 is 2 min 5 s
    const n = sign > 0 ? a.n * b.n : a.n / b.n;
    return num(n, a.u, a.parts || !Number.isInteger(round(n, 9)) ? { parts: mixed(n, a.u[0][0]) } : undefined);
  }
  if (sign > 0 && isTime(a) && isTime(b)) { const small = a.u[0][0].f < b.u[0][0].f ? a : b; return num(a.n * b.n, small.u); }         // 5 days × 8 hours is 40 hours
  if (soft(a) && b.t === 'num') return combine(num(a.n), b, sign, cx);
  if (a.t !== 'num' || b.t !== 'num') fail();
  if (sign < 0 && isTime(b) && isMoney({ ...a, u: a.u.slice(0, 1) }) && a.u.length === 2 && a.u[1][1] === -1 && a.u[1][0].time) return num(a.n / b.n, [a.u[0], [b.u[0][0], -1]]);     // $500/month / 30 days
  return combine(a, b, sign, cx);
}
function power(a, b) {
  if (!('n' in a) || !isPlain(b)) fail();
  const u = (a.u || []).map(([x, p]) => [x, p * b.n]);
  if (u.length > 1 || (u[0] && ![1, 2, 3].includes(u[0][1]))) fail();
  return num(a.n ** b.n, u);
}
function compare(op, a, b, cx) {
  let x, y;
  if (a.t === 'bool' || b.t === 'bool') { x = a.b; y = b.b; }
  else if (a.t === 'date' && b.t === 'date') { x = a.ms; y = b.ms; }
  else if (a.t === 'tod' && b.t === 'tod') { x = a.min; y = b.min; }
  else if ('n' in a && 'n' in b) { x = a.n; y = a.u?.length && b.u?.length ? convert(b, a.u, cx).n : b.n; }
  else fail();
  const eq = x === y || Math.abs(x - y) <= 1e-12 * Math.max(Math.abs(x), Math.abs(y));
  return bool({ '==': eq, '!=': !eq, '>': x > y && !eq, '<': x < y && !eq, '>=': x > y || eq, '<=': x < y || eq }[op]);
}

const round = (n, k = 0) => (Math.abs(n) >= 1e21 ? n : Math.abs(n) * 10 ** k >= 1e20 ? Number(n.toPrecision(15)) : Number(Math.round(Number(`${Number(n.toPrecision(15))}e${k}`)) + `e${-k}`)) || 0;
const n1 = (f) => (v) => ('n' in v ? { ...v, n: f(v.n), parts: undefined } : fail());
const plainFn = (f) => (v) => (isPlain(v) || v.t === 'pct' ? num(f(v.n)) : fail());
const trig = (f) => (v, cx) => num(round(f(v.u?.length ? convert(v, [[units.rad, 1]], cx).n : v.n), 14));
const inverse = (f) => (v, cx) => {       // asin(0.5 degrees) answers in degrees
  const u = v.u?.length === 1 && v.u[0][0].dim.R && v.u;
  return u ? convert(num(round(f(v.n), 14), [[units.rad, 1]]), u, cx) : { ...plainFn(f)(v), radians: true };      // so that asin(0.5) in degrees is 30, and alone still a plain number
};
const inDegrees = (f) => (v) => (isPlain(v) ? num(round(f(v.n * Math.PI / 180), 14)) : fail());
const toDegrees = (f) => (v) => (isPlain(v) ? num(round(f(v.n) * 180 / Math.PI, 12), [[units['°'], 1]]) : fail());
const listFn = (f) => (v, cx) => {
  const xs = v.t === 'list' ? v.items : [v];
  if (!xs.every((x) => x.t === xs[0].t && 'n' in x)) fail();
  const u = xs.find((x) => x.u?.length)?.u;
  return { ...xs[0], u: u || xs[0].u, parts: undefined, n: f(xs.map((x) => (u ? convert(x, u, cx).n : x.n))) };
};
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const fact = (n) => { if (n < 0 || n > 170 || !Number.isInteger(n)) fail(); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
const root = (k) => (v) => {
  if (v.t !== 'num') fail();
  if (v.n < 0 && k === 2) fail('square root of a negative number');
  return num(k === 3 ? Math.cbrt(v.n) : v.n ** (1 / k), v.u.map(([u, p]) => (p % k ? fail() : [u, p / k])));
};
const deviation = (xs) => (xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1)) : fail());
const whole = (f) => (xs) => (xs.every((x) => Number.isInteger(x) && x >= 0) ? xs.reduce(f) : fail());
const FUNCS = {
  stdev: listFn(deviation), gcd: listFn(whole(gcd)), lcm: listFn(whole((a, b) => (a && b ? a * b / gcd(a, b) : 0))),
  sqrt: root(2), cbrt: root(3), abs: n1(Math.abs), round: n1((n) => round(n)), floor: n1(Math.floor), ceil: n1(Math.ceil), int: (v) => num(Math.trunc(v.n), v.u || []),
  sin: trig(Math.sin), cos: trig(Math.cos), tan: trig(Math.tan),
  sind: inDegrees(Math.sin), cosd: inDegrees(Math.cos), tand: inDegrees(Math.tan),
  asin: inverse(Math.asin), acos: inverse(Math.acos), atan: inverse(Math.atan), asind: toDegrees(Math.asin), acosd: toDegrees(Math.acos), atand: toDegrees(Math.atan),
  asinh: plainFn(Math.asinh), acosh: plainFn(Math.acosh), atanh: plainFn(Math.atanh), sinh: plainFn(Math.sinh), cosh: plainFn(Math.cosh), tanh: plainFn(Math.tanh),
  ln: plainFn(Math.log), log: plainFn(Math.log10), log10: plainFn(Math.log10), log2: plainFn(Math.log2), exp: plainFn(Math.exp), fact: plainFn(fact),
  min: listFn((x) => Math.min(...x)), max: listFn((x) => Math.max(...x)), sum: listFn((x) => x.reduce((a, b) => a + b, 0)),
  count: (v) => num(v.t === 'list' ? v.items.length : 1), average: listFn(mean), avg: listFn(mean), mean: listFn(mean), median: listFn(median),
  hex: (v) => ({ ...num(v.n), as: 16 }), bin: (v) => ({ ...num(v.n), as: 2 }), oct: (v) => ({ ...num(v.n), as: 8 }),
};

// Whole numbers bit by bit, at any size.
const BITS = { '&': (a, b) => a & b, '|': (a, b) => a | b, xor: (a, b) => a ^ b, '<<': (a, b) => a << b, '>>': (a, b) => a >> b };
function bitwise(op, a, b) {
  if (!isPlain(a) || !isPlain(b) || !Number.isSafeInteger(a.n) || !Number.isSafeInteger(b.n) || (/[<>]/.test(op) && (b.n < 0 || b.n > 1023))) fail();
  const n = Number(BITS[op](BigInt(a.n), BigInt(b.n)));
  if (!Number.isSafeInteger(n)) fail('too large');
  return num(n, [], a.as || b.as ? { as: a.as || b.as } : undefined);
}

/* ---------- expression text -> value ----------
   Anything already evaluated (variables, dates, brackets) is swapped for a placeholder,
   so phrase patterns can split the text without tripping over words inside names. */
const hold = (v, cx) => `\uE000${cx.vals.push(v) - 1}\uE001`;
const HOLD = '\uE000(\\d+)\uE001';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// After a slash, a name that is also a unit is the unit in 60 km/h and $20/day, and the name in a/b, 100 / h and $100 / days.
function rateUnit(before, name, cx) {
  const m = /^(.*?)(\s*)\/\s*$/.exec(before);
  if (!m || (name.length > 3 && /s$/i.test(name))) return false;
  if (/[$€£¥₹]$/.test(m[1])) return true;
  if (/[$€£¥₹]\s?[\d.,]+[kKmMbB]?$/.test(m[1])) return !m[2] && /\/$/.test(before);
  const w = /(\d\s?)?(\p{L}+)(?:\^?[23²³])?$/u.exec(m[1]);
  return !!w && !!findUnit(w[2]) && (!!w[1] || !(w[2].toLowerCase() in cx.vars));
}
function holdVariables(s, cx) {
  // cost per person, with people = 5
  s = s.replace(/^(.+?) (?:per|each) (\p{L}+)$/iu, (r, a, w) => { const v = cx.vars[a.trim().toLowerCase()], k = (/^(?:person|head)$/i.test(w) ? ['people', 'guests'] : [`${w.toLowerCase()}s`]).find((x) => cx.vars[x] && isPlain(cx.vars[x])); return k && v && isMoney(v) && !v.each ? `${a} / ${k}` : r; });
  // "2 adults at $25" counts adults, even with adults = 2
  s = s.replace(/(\d) (\p{L}{4,}s|people)(?![\p{L}\p{N}_])/giu, (r, d, n) => (n.toLowerCase() in cx.vars && isPlain(cx.vars[n.toLowerCase()]) && !findUnit(n) ? d : r));
  // "loan over years at rate", with years = 5
  s = s.replace(/\b(over|for|after|in) (years|months)( \2)?(?= (?:at|with|compound\w*)\b|$)/gi, (r, w, n) => { const v = cx.vars[n.toLowerCase()]; if (!v || !isPlain(v)) return r; cx.uses?.add(n.toLowerCase()); return `${w} ${v.n} ${n}`; });
  const names = Object.keys(cx.vars).sort((a, b) => b.length - a.length);
  // hours × rate, with hours = 6 and rate = $95/hour: the 6 are hours
  const per = /[×*]|\bx\b|\btimes\b/i.test(s) ? [...names.filter((k) => cx.vars[k].t === 'num' && new RegExp(`(?<![\\p{L}\\p{N}_])${esc(k)}(?![\\p{L}\\p{N}_])`, 'iu').test(s)).map((k) => cx.vars[k].u.find(([, p]) => p === -1)?.[0]), ...[...s.matchAll(/[$€£¥₹] ?[\d.,]+ ?(?:\/|per) ?(\p{L}+)/gu)].map((m) => findUnit(m[1])?.[0][0])].filter(Boolean) : [];
  const counted = (n) => { const v = cx.vars[n]; if (!per.length || !isPlain(v)) return v; for (const w of n.replace(/\bovertime\b/, 'hours').split(' ')) { const us = /s$/.test(w) && w.length > 3 && findUnit(w); if (us && us.length === 1 && us[0][1] === 1 && per.some((u) => key(u.dim) === key(us[0][0].dim))) return num(v.n, us); } return v; };
  for (const n of names) {
    const guard = findUnit(n) || (n.includes('/') && unitExpr(n)) ? '(?<!\\d\\s?)(?<!°\\s?)(?<!\\b(?:in|to|as|per)\\s)(?<![\\p{L}\\p{N}_])' : '(?<!°\\s?)(?<![\\p{L}_]\\d*)';
    s = s.replace(new RegExp(`${guard || '(?<![\\p{L}\\p{N}_])'}${esc(n)}(?![\\p{L}\\p{N}_])`, 'giu'), (r, ...rest) => { const at = rest.at(-2), all = rest.at(-1); const before = all.slice(0, at), unit = findUnit(n) || findUnit(r);
      if (n in FUNCS && all[at + r.length] === '(') return r;          // max(3, 4), even with max = 100
      if (unit && (rateUnit(before, n, cx) || (/\d\s?$/.test(before) && !/\uE001$/.test(before)) || /\b(?:in|to|as|per)\s$/i.test(before))) return r;
      if (unit?.[0][0].time && /^\s+(?:until|till|since|between|left|remaining)\b/i.test(all.slice(at + r.length))) return r;          // days until June 1
       cx.uses?.add(n); return ` ${hold(counted(n), cx)} `; });
  }
  return s;
}

const HOLIDAYS = new RegExp(`(^\\s*|\\b(?:until|till|to|before|after|since|from|between|and|on|through)\\s+|[-+(]\\s*)(${HOLIDAY})(?:\\s+(\\d{4}))?(?=\\s*(?:$|[-+)])|\\s+(?:to|until|till|and|through|at|in|as)\\b)`, 'gi');
function holdDates(s, cx) {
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

const WORDOPS = [
  [/\b(?:multiplied by|times)\b/gi, '×'], [/\bdivided by\b/gi, '/'], [/\bplus\b/gi, '+'], [/\bminus\b/gi, '-'],
  [/\b(?:raised )?to the power(?: of)?\b/gi, '^'], [/\*\*/g, '^'], [/\b(?:raised to|exponent)\s+(?=[\d(\uE000-])/gi, '^'], [/\bper\b/gi, '/'], [/(?<=[\d%)\uE001]\s+)less\s+(?=[\d$€£(\uE000])/gi, '- '], [/&&/g, ' and '], [/\|\|/g, ' or '],
  [/(?<=[\d%)\uE001]\s*)\bsquared\b/gi, '^2'], [/(?<=[\d%)\uE001]\s*)\bcubed\b/gi, '^3'], [/(?<=\p{L})\s+squared\b/giu, '^2'], [/(?<=\p{L})\s+cubed\b/giu, '^3'],
  [/[−–—]/g, '-'], [/÷/g, '/'], [/[·∙]/g, '×'], [/²/g, '^2'], [/³/g, '^3'], [/\b(percent|percentage)\b/gi, '%'],
];

// Units whose written form contains a number, dot or dash become one word.
const UNIT_SPELLINGS = [
  [/\b(?:work|working|business) (day|hour)(s?)\b/gi, 'work$1$2'],
  [/(?:\bper|\ban?|\/) ?(year|month|week|day|hour) (?:per|\/) ?(year|month|week|day|hour)\s*$/gi, 'per $1 in /$2'],         // $60,000 per year per month
  [/(?<=\d ?(?:ft|feet|foot|') ?)(\d+(?:\.\d+)?) in (?=(?:mm|cm|m|km|(?:centi|milli|kilo)?met(?:er|re)s?|yards?|inch(?:es)?|miles?)\b)/gi, '$1 in in '],         // 5 ft 10 in m
  [/\b(l|lit(?:er|re)s?)(?:\/100 ?| per 100 ?)(?:km|kilomet(?:er|re)s?)\b/gi, '$1/hundredkm'],
  [/(?<!\p{L})N[⋅·∙]m\b/gu, 'Nm'],
  [/(?<!\p{L})(?:pounds?|lbs?)[- ]?f(?:orce)? per square inch(?:es)?\b/giu, 'psi'],
  [/(?<!\p{L})(?:lbs?|pounds?) ?\/ ?in(?:²|\^2)/giu, 'psi'],
  [/\bkilopounds?[- ]force per square inch(?:es)?\b/gi, 'ksi'], [/\bmegapounds?[- ]force per square inch(?:es)?\b/gi, 'Mpsi'],
  [/\bpounds?[- ]force\b/gi, 'lbf'],
  [/(?<!\p{L})ozf?[⋅·∙-]in(?!\p{L})/giu, 'ozfin'],
  [/(?<!\p{L})(?:lbf?[⋅·∙\- ]ft|ft[⋅·∙\- ]lb[fs]?|foot[- ]pounds?|pound[- ]f(?:oo|ee)t)(?!\p{L})/giu, 'lbfft'],
  [/(?<!\p{L})(?:lbf?[⋅·∙-]in|in[⋅·∙-]lb[fs]?|inch[- ]pounds?|pound[- ]inch(?:es)?)(?!\p{L})/giu, 'lbfin'],
];

const TIME_SPELLINGS = [
  [/\b([ap])\.\s?m\.(?!\w)/gi, '$1m'],
  [/\b(\d+)\s?h:(\d\d?)(?:m|:(\d\d?)s?)?(?![\w:])/gi, (r, h, m, x) => `${h} h ${m} min${x ? ` ${x} s` : ''}`],
  [/(?<![\d:])(\d+):([0-5]\d)\s?(?:hours?|hrs?)\b/gi, '$1 h $2 min'],
  [/(?<![\d:])(\d+):([0-5]\d)\s?(?:minutes?|mins?|s|secs?)\b/gi, '$1 min $2 s'],
  [/(?<![\d.,$€£])([01]\d|2[0-3])([0-5]\d)h\b/g, '$1:$2'],
  [/(?<![\d.,$€£])([01]\d|2[0-3])([0-5]\d)(?=\s(?!AM|PM)([A-Z]{2,4})\b)/g, (r, h, m, z) => (findZone(z) && !findUnit(z) ? `${h}:${m}` : r)],
  [/(\d)\s?(?:h|hrs?|hours?)\s?(\d+)\s?m(?:ins?)?(?=\s?\d)/gi, '$1 h $2 min '],
  [/(\d)\s?(?:h|hrs?|hours?)\s?(\d+)\s?m(?:ins?|inutes?)?(?!\p{L})/giu, '$1 h $2 min'],
  [/(\d)h(\d\d?)(?![\p{L}\d.:])/gu, '$1 h $2 min'],
  [/(\d)\s?m\s?(?=\d+\s?s(?:ecs?|econds?)?\b)/gi, '$1 min '],
];

const PART = { half: 2, halves: 2, third: 3, quarter: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const HOW_MANY = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const PARTS = new RegExp(`(?<![\\d\\uE001] ?|\\p{L})(?:(${Object.keys(HOW_MANY).join('|')})[ -])?(${Object.keys(PART).join('|')})s?\\s+of\\s+(?:the\\s+)?(?=[$€£]?\\d|[(\\uE000])`, 'giu');
// A word written straight onto a bracket is a function; one we don't have must not fall away and leave its number.
const NOT_FUNCTIONS = /^(of|on|off|mod|and|or|not|xor|in|to|as|is|per|by|x|at|for|from|if|then|else|pi|e|tau|phi|times|plus|minus|total|a|an)$/i;

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const COUNT = `(?:${[...ONES, ...Object.keys(TENS)].join('|')}|hundred|thousand|million|billion)`;
const COUNTS = new RegExp(`(^\\s*|[-+*/×÷(=]\\s*|\\b(?:of|to|from|by|times|plus|minus|and|is)\\s+)(${COUNT}(?:(?:[ -]|\\sand\\s)${COUNT})*)(?=\\s*(?:$|[-+*/×÷)%^])|\\s+(\\p{L}+))`, 'giu');
const AFTER_COUNT = /^(percent|percentage|times|plus|minus|divided|multiplied|of|squared|cubed|to|in|as|dozen)$/i;
// "twenty five + ten", "seven days in hours"; "one coffee $5" stays a label
const spellOut = (s) => s.replace(COUNTS, (r, before, words, next) => {
  if (next && !AFTER_COUNT.test(next) && !findUnit(next)) return r;
  let sum = 0, part = 0;
  for (const w of words.toLowerCase().split(/[ -]+/)) {
    const one = ONES.indexOf(w), big = { thousand: 1e3, million: 1e6, billion: 1e9 }[w];
    if (one >= 0) { if (part % 10 && one) return r; part += one; } else if (TENS[w]) { if (part % 100) return r; part += TENS[w]; } else if (w === 'hundred') part = (part || 1) * 100; else if (big) { sum += (part || 1) * big; part = 0; }
  }
  return before + (sum + part);
});
// Amounts and times the way people say them, put into figures: half an hour, a week from today, quarter past 3.
const SPAN = 'minute|hour|day|week|fortnight|month|quarter|year|decade';
function plainWords(s) {
  const unit = (w) => { const u = findUnit(w); return u?.length === 1 && !u[0][0].cur; };
  const num = (w) => (HOW_MANY[w.toLowerCase()] ?? w);
  const DAYWORD = `(?:(?:next|last|this) )?(?:${DAYS.join('|')})|today|tomorrow|yesterday`;
  return s
    .replace(/^(?:the|calculate|compute|find) (?=\p{L}|\d)/iu, '').replace(/^how long (?:until|till|til|to) /i, 'time until ').replace(/^how long (?:is |does |from (?=.* (?:to|until|till) ))/i, '').replace(/^how many (\p{L}+) are (?:there )?in /iu, '$1 in ')
    .replace(/ (?:is|equals?|are|=) how many (\p{L}+)$/iu, ' in $1').replace(/\b(sq(?:uare )?r(?:oo)?t|cbrt|ln|sin|cos|tan) of (?=[\d(])/gi, '$1 ')
    .replace(/^(?:time|duration) (?:between (.+) and|from (.+) (?:to|until|till)) (.+)$/i, (r, a, b, c) => (/\d ?[ap]m\b|:\d\d|noon|midnight/i.test(r) && !/\b(?:at|with|adding)\b/i.test(r) ? `${a || b} to ${c}` : r))
    .replace(/(\d(?::[0-5]\d)? ?[ap]m|noon|midday|midnight) (?:un)?till? (?=\d|noon|midday|midnight)/gi, '$1 to ')
    .replace(new RegExp(`(\\d{1,2}(?::[0-5]\\d)? ?[ap]m|noon|midday|midnight) (?:on )?(${DAYWORD})\\b(?! at| \\d)`, 'gi'), '$2 at $1')
    .replace(/(?<![\d.:/$€£¥%]|\p{L}\p{L} )(\d{1,2})(:[0-5]\d)? ?(-|–|—|to|until|till|til) ?(\d{1,2})(:[0-5]\d)? ?([ap])m\b/giu, (r, h, m, w, k, n, ap) => {
      if (+h < 1 || +h > 12 || +k < 1 || +k > 12) return r;
      const at = (h, m, p) => (h % 12 + (p ? 12 : 0)) * 60 + +(m || ':0').slice(1), p = /p/i.test(ap), same = at(h, m, p) < at(k, n, p);
      return `${h}${m || ''} ${same === p ? 'pm' : 'am'} to ${k}${n || ''} ${ap}m`;
    })
    .replace(/(\d{1,2})(:[0-5]\d)? ?([ap])m ?(-|–|—|to|until|till|til) ?(\d{1,2})(:[0-5]\d)?(?=$| ?[-+×*] ?\d| in )(?! ?[-+] ?\d+ ?[ap]m)/gi, (r, h, m, ap, w, k, n) => {
      if (+h > 12 || +k < 1 || +k > 12 || (/^[-–—]$/.test(w) && !n && +k < 1)) return r;
      const at = (h, m, p) => (h % 12 + (p ? 12 : 0)) * 60 + +(m || ':0').slice(1), a = at(h, m, /p/i.test(ap)), wait = (p) => (at(k, n, p) - a + 1440) % 1440 || 1440;
      return /^[-–—]$/.test(w) && !n ? r : `${h}${m || ''} ${ap}m to ${k}${n || ''} ${wait(false) < wait(true) ? 'am' : 'pm'}`;
    })
    .replace(/^add (.+) and (.+)$/i, 'sum of $1 and $2').replace(/^multiply (.+?) (?:by|and|with) (.+)$/i, '($1) × ($2)').replace(/^divide (.+?) by (.+)$/i, '($1) / ($2)')
    .replace(/\b(\p{L}+) left (?:in )?(?:this |the )?(month|year)$/iu, '$1 left in this $2').replace(/^days (?:in )?this month$/i, () => 'day of month on end of month').replace(/^days (?:in )?this year$/i, 'day of year on end of year')
    .replace(/\boff of\b/gi, 'off').replace(/^(?:save |saving )?([$€£¥]?[\d.,]+ ?%?)(?: (?:discount|saving|savings|rebate|off))? on (?=[$€£¥]?\d)/i, (r, a) => (/^sav|discount|sav|rebate|off/i.test(r) ? `${a} off ` : r))
    .replace(/^([$€£¥][\d.,]+k?) off ([$€£¥][\d.,]+k?)\b/i, '$2 - $1').replace(/(?<=[$€£¥][\d.,]+k?) (?:with |after |less )(?=[$€£¥][\d.,]+k? (?:off|discount)\b)/gi, ' - ')
    .replace(/\bonce (?=(?:an?|per|every|each) )/gi, '1 times ').replace(/\btwice (?=(?:an?|per|every|each) )/gi, '2 times ').replace(/(\d(?: ?\p{L}{1,9})?),? (\d+) (?:times|x) (?:an?|per|every|each) (?=(?:minute|hour|day|week|month|year)\b)/giu, '$1 × $2/').replace(/^(\d+) (?:times|x) (?:an?|per|every|each) (?=(?:minute|hour|day|week|month|year)\b)/i, '$1/')
    .replace(/ in (\d+) (?:equal |monthly |weekly |annual |yearly )?(?:payments|installments|instalments|parts|shares|pieces)\b/gi, ' / $1').replace(/^(?:\p{L}+ )?(\d+) \p{L}+,? ([$€£¥][\d.,]+) (?:each|apiece)\b/iu, '$1 × $2').replace(/(?:\/ ?|\bper )dozen\b/gi, '/12').replace(/^([$€£¥][\d.,]+) for (\d[\d.,]* ?[\p{L} ]+?) ((?:in|as|to) [$€£¥\p{L}]+ ?(?:\/|per) ?\p{L}+)$/iu, '($1 / ($2)) $3').replace(/^([$€£¥][\d.,]+) (?:each,? )?(?:qty|quantity) (\d+)$/i, '$1 × $2').replace(/(?<=\d)\/ ?(?:ea|each)\b/gi, '')
    .replace(/\b(\d{1,3})(?:st|nd|rd|th) day of ((?:19|20)\d\d)$|\bday (\d{1,3}) of ((?:19|20)\d\d)$/i, (r, n, y, m, z) => `${y || z}-01-01 + ${(n || m) - 1} days`)
    .replace(/\ba (?=(?:hundred|thousand|million|billion)\b)/gi, 'one ').replace(/\b(?:a )?couple (?:of )?(?=(\p{L}+))/giu, (r, w) => (unit(w) ? '2 ' : r))
    .replace(/\bhalf (?:an? |of an? )?(?:percent|%)/gi, '0.5%')
    .replace(/\b(an?|one|two|three|four|five|six|seven|eight|nine|\d+) and a half\b/gi, (r, n) => `${+num(n) + 0.5}`)
    .replace(/\b(an?|one|two|three|four|five|six|seven|eight|nine|\d+) (\p{L}+) and a (half|quarter)\b/giu, (r, n, w, p) => (unit(w) ? `${+num(n) + (p[0].toLowerCase() === 'h' ? 0.5 : 0.25)} ${w}` : r))
    .replace(/(?<![\d\p{L}] ?)(?:a )?half(?: an? | |-)(?!of\b)(\p{L}+)/giu, (r, w) => (unit(w) ? `0.5 ${w}` : r))
    .replace(/(?<![\d\p{L}/] ?)(?:(a|one|two|three) )?quarters?(?: of an? | )(?!of\b)(\p{L}+)/giu, (r, n, w) => (unit(w) ? `${num(n || 'a') / 4} ${w}` : r))
    .replace(/(?<![\d\p{L}] ?)half (?=[$€£¥]?\d)(?!\d+(?::|st\b|nd\b|rd\b|th\b| ?[ap]m\b))/gi, 'half of ')
    .replace(new RegExp(`\\ban? (${SPAN})(?= (?:from|after|before|since)\\b)`, 'gi'), '1 $1').replace(/\bq[1-4] (?:19|20)\d\d$/i, (r, at) => (at ? r : '')).replace(/(\d+ (?:days?|weeks?|months?|years?)) (?:later|hence)$/i, '$1 from today')
    .replace(/\b(quarter|half|\d\d?)(?: minutes?)? past (\d\d?)(?![\d:.])/gi, (r, m, h) => `${h}:${{ q: 15, h: 30 }[m[0].toLowerCase()] ?? m.padStart(2, '0')}`)
    .replace(/\b(quarter|\d\d?(?= minutes?)) (?:minutes? )?to (\d\d?)(?![\d:.%]| ?\p{L}{3})/giu, (r, m, h) => `${(+h + 10) % 12 + 1}:${60 - (/^q/i.test(m) ? 15 : m)}`)
    .replace(/\b(\d\d?) ?o['’]?clock\b/gi, '$1:00')
    .replace(/(?<=\d ?)(?:basis points?|bps)\b(?! ?(?:in|to|as) \p{L}|\/)/giu, (r, at, all) => (/\d ?(?:[kmgt]?i?b|bytes?|s|sec|min|h)\b/i.test(all) ? r : ' basispoints'))
    .replace(/(\d[\d,.]*) +basispoints/g, (r, n) => `${n.replace(/,/g, '') / 100}%`)
    .replace(/(?<=[$€£¥]\d[\d,.]*) (?:with )?(tax|tip|vat|gst) ([\d.]+ ?%)/gi, ' + $2 $1')
    .replace(/(\d(?: ?\p{L}{1,6})?) by (?=\d)/giu, (r, a, at, all) => (/\b(?:\p{L}*(?:creas|rais|reduc|lower|grow|grew|cut|divid|multipl|split|discount|shar|mark|ros|fell|drop|rais)\p{L}*|up|down|due|pay|paid)\b/iu.test(all) ? r : `${a} × `))
;
}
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
/* ---------- video timecodes: hours:minutes:seconds:frames ---------- */
// Kept as seconds with the frame rate in tc. Without a rate it is the one used elsewhere in the line, the value called "frame rate", or 24.
const isFrames = (v) => v.t === 'num' && v.u.length === 1 && v.u[0][0].id === 'frame' && v.u[0][1] === 1;
const timecode = (n, tc) => num(n, [[units.s, 1]], { tc });
const frameRate = (cx) => { const v = cx.vars['frame rate'] || cx.vars.framerate; return v?.t === 'num' && v.n > 0 && (!v.u.length || v.u[0][0].id === 'frame') ? v.n : 24; };
const RATE = String.raw`\s*(?:\bat|@)\s*(\d+(?:\.\d+)?)\s*fps\b`;
const LASTS = String.raw`((?:\d[\d,]*(?:\.\d+)?k?\s*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|frames?)\b[\s,]*(?:and\s+)?)+)`;
function timecodes(s, cx) {
  if (!/frame|fps|\d:\d+:\d+[:;]\d/i.test(s)) return s;
  s = s.replace(/\bframes? ?(?:per|\/) ?(?:second|sec|s)\b/gi, 'fps').replace(new RegExp(`\\s+((?:in|to|as) (?:frames?|time ?code))${RATE}`, 'gi'), ' at $2 fps $1');
  const held = [...s.matchAll(new RegExp(HOLD, 'g'))].map((m) => cx.vals[m[1]].tc).find(Boolean), rate = +new RegExp(RATE, 'i').exec(s)?.[1] || held || frameRate(cx);
  s = s.replace(new RegExp(`(?<![\\d:.])(\\d+):(\\d\\d?):(\\d\\d?)(?:[:;](\\d+))?(?![\\d:])(${RATE})?`, 'gi'), (r, h, m, sec, f, at, own) => {
    if (f === undefined && !at) return r;
    if (m > 59 || sec > 59) fail('minutes and seconds go up to 59');
    const tc = +own || rate;
    return tc ? ` ${hold(timecode(h * 3600 + m * 60 + +sec + (f || 0) / tc, tc), cx)} ` : r;
  });
  s = s.replace(new RegExp(LASTS + RATE, 'gi'), (r, lasts, tc) => ` ${hold(timecode([...lasts.matchAll(/(\d[\d,]*(?:\.\d+)?)(k?)\s*([hmsf])/gi)].reduce((t, [, n, k, u]) => t + n.replace(/,/g, '') * (k ? 1000 : 1) * { h: 3600, m: 60, s: 1, f: 1 / tc }[u.toLowerCase()], 0), +tc), cx)} `);
  return s.replace(new RegExp(HOLD + RATE, 'gi'), (r, i, tc) => { const v = cx.vals[i]; return isFrames(v) ? hold(timecode(v.n / tc, +tc), cx) : isTime(v) ? hold(timecode(convert(v, [[units.s, 1]], cx).n, +tc), cx) : r; });
}
function writeTimecode({ n, tc }) {
  let sec = Math.floor(Math.abs(n) + 1e-9), f = Math.round((Math.abs(n) - sec) * tc + 1e-6);
  if (f >= Math.round(tc)) { sec++; f = 0; }
  return (n < 0 && (sec || f) ? '-' : '') + [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60, f].map((x) => String(x).padStart(2, '0')).join(':');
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

const UNIT_WORDS = /^(?:°?[\p{L}µ]+\d?(?:-(?:foot|feet|years?))?(?:\s[\p{L}]+){0,2}|[°'"℃℉])/u;
function unitAt(s) {
  const m = UNIT_WORDS.exec(s);
  if (!m) return null;
  for (let w = m[0]; w; w = w.includes(' ') ? w.slice(0, w.lastIndexOf(' ')) : '') {
    const us = findUnit(w);
    if (us) {
      const p = /^\s?\^\s?([23])(?!\d)/.exec(s.slice(w.length));
      return p && us.length === 1 ? { us: [[us[0][0], us[0][1] * p[1]]], len: w.length + p[0].length } : { us, len: w.length };
    }
  }
  return null;
}
// A full unit expression such as "km", "€/month" or "/ year"; null if anything is left over.
function unitExpr(s) {
  s = s.trim().replace(/^(?:a|an|the)\s/i, '');
  const out = [];
  let p = 1;
  while (s) {
    if (s[0] === '/') { if (p < 0) return null; p = -1; s = s.slice(1).trim().replace(/^(?:a|an)\s/i, ''); continue; }
    const c = moneyAt(s), u = c ? { us: [[c.unit, 1]], len: c.len } : unitAt(s);
    if (!u) return null;
    out.push(...u.us.map(([x, q]) => [x, q * p]));
    s = s.slice(u.len).trim();
    if (s && s[0] !== '/') return null;
  }
  return out.length ? out : null;
}

const ROUGHLY = { dollar: 1, euro: 1, pound: 1, cent: 0.01, half: 0.5, quarter: 0.25, tenth: 0.1, hundredth: 0.01 };
const SCALE = { MM: 1e6, k: 1e3, K: 1e3, m: 1e6, mn: 1e6, b: 1e9, t: 1e12, tn: 1e12, M: 1e6, B: 1e9, G: 1e9, bn: 1e9, T: 1e12, thousand: 1e3, mil: 1e6, million: 1e6, billion: 1e9, trillion: 1e12, hundred: 100 };
const NUMBER = /^(?:0x([\da-f_]+)|0b([01_]+)|0o([0-7]+)|(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d[\d_]*(?:\.\d+)?|\.\d+)(e[+-]?\d+)?)/i;

function tokenize(s, cx) {
  const out = [];
  const dropped = [];                             // words with no meaning to us, and what follows each
  let gap = true;
  const last = () => out[out.length - 1];
  const afterValue = () => last()?.k === 'val';
  // "$3.50/gal" is one rate, so the unit binds to the number before it rather than to the whole product.
  const perUnit = (us) => {
    out.pop();
    const t = out.at(-1);
    if (t?.k !== 'val' || t.v.t !== 'num') fail();
    const same = t.v.u.length === 1 && us.length === 1 && t.v.u[0][0] !== us[0][0] && t.v.u[0][1] === 1 && key(t.v.u[0][0].dim) === key(us[0][0].dim);
    out[out.length - 1] = { ...t, v: same ? num(t.v.n, [t.v.u[0], [us[0][0], -1]]) : combine(t.v, num(1, us), -1, cx), unitDone: true };
  };
  while (s) {
    let m;
    if (s[0] === ' ') { s = s.slice(1); gap = true; continue; }
    const tight = !gap;
    gap = false;
    if ((m = new RegExp('^' + HOLD).exec(s))) { out.push({ k: 'val', v: cx.vals[m[1]], held: true }); s = s.slice(m[0].length); }
    else if ((m = NUMBER.exec(s))) {
      const n = m[1] ? parseInt(m[1].replace(/_/g, ''), 16) : m[2] ? parseInt(m[2].replace(/_/g, ''), 2) : m[3] ? parseInt(m[3], 8) : Number(m[4].replace(/[,_]/g, '') + (m[5] || ''));
      s = s.slice(m[0].length);
      let v = num(n);
      if (last()?.k === 'cur' && (m = /^(MM|k|K|mn|m|M|bn|b|B|tn|t|T)(?![\p{L}\d])/u.exec(s))) { v.n *= SCALE[m[1]]; s = s.slice(m[0].length); }        // $5m, £12tn
      else      if ((m = /^(?:(k(?![\p{L}\d])|(?:K|M|B|G|bn|T)(?![\p{L}\d]|\/ ?\p{L}))|\s?(thousand|million|billion|trillion|mil|hundred)\b)/u.exec(s))) { v.n *= SCALE[m[1] || m[2]]; s = s.slice(m[0].length); }
      if ((m = /^x(?![\p{L}\d])/u.exec(s))) { v = mult(v.n); s = s.slice(1); }
      else if (last()?.k === 'cur' && (m = /^(K|M|B|G|bn|T)(?=\/)/.exec(s))) { v.n *= SCALE[m[1]]; s = s.slice(m[0].length); }       // $2M/year, but 5 B/s is bytes
      if (last()?.k === 'cur') { v.u = [[out.pop().unit, 1]]; }
      out.push({ k: 'val', v });
    } else if ((m = moneyAt(s))) {
      if (last()?.k === 'op' && last().op === '/' && !/^\s*[\d.]/.test(s.slice(m.len))) perUnit([[m.unit, 1]]);
      else if (afterValue() && isPlain(last().v)) last().v = num(last().v.n, [[m.unit, 1]]);
      else out.push({ k: 'cur', unit: m.unit });
      s = s.slice(m.len);
    } else if ((m = /^([A-Z]{3}) ?(?:\$ ?)?(?=\d)/.exec(s)) && !afterValue() && findUnit(m[1])?.[0][0].cur) {          // USD 50, CAD$5
      out.push({ k: 'cur', unit: findUnit(m[1])[0][0] });
      s = s.slice(m[0].length);
    } else if ((m = /^(==|!=|>=|<=|<<|>>|[-+*×/^><!%&|])/.exec(s))) {
      s = s.slice(m[0].length);
      const op = m[0] === '*' ? '×' : m[0];
      if (op === '%' && afterValue() && !/^\s*[\d.(\uE000]/.test(s) && isPlain(last().v)) last().v = pct(last().v.n / 100);
      else out.push({ k: 'op', op });
    } else {
      const v = last();
      const canTake = (v?.k === 'val' && (isPlain(v.v) && !v.unitDone)) || (v?.k === 'op' && v.op === '/' && out[out.length - 2]?.k === 'val') || v?.k === 'art';
      const u = canTake && unitAt(s);
      const inWord = u && /^in\b/.test(s) && !/^in\s*($|[-+×/*)^]|\d)/.test(s);
      if (u && !inWord) {
        if (v.k === 'val') { v.v = num(v.v.n, u.us); v.unitDone = true; }
        else if (v.k === 'art') { out.pop(); if (afterValue()) { out.push({ k: 'op', op: '/' }); perUnit(u.us); } else out.push({ k: 'val', v: num(1, u.us), unitDone: true }); }
        else perUnit(u.us);
        s = s.slice(u.len);
        continue;
      }
      if (v?.k === 'art') { out.pop(); dropped.push({ w: 'a', rest: s }); }
      m = /^[\p{L}\p{N}_'’]+/u.exec(s);
      if (!m) { s = s.slice(1); continue; }
      const w = m[0].toLowerCase();
      s = s.slice(m[0].length);
      if (w === 'a' || w === 'an') out.push({ k: 'art' });
      else if (w === 'pi' || w === 'π') out.push({ k: 'val', v: num(Math.PI), held: true });
      else if (w === 'phi') out.push({ k: 'val', v: num((1 + Math.sqrt(5)) / 2), held: true });
      else if (w === 'tau') out.push({ k: 'val', v: num(2 * Math.PI), held: true });
      else if (w === 'e' && (!s.trim() || /^\s*[-+*×/^]/.test(s) || last()?.k === 'op')) out.push({ k: 'val', v: num(Math.E), held: true });
      else if (w === 'true' || w === 'false') out.push({ k: 'val', v: bool(w === 'true') });
      else if (Object.hasOwn(FUNCS, w) && /^\s*[\d$€£.\uE000-]/.test(s)) out.push({ k: 'fn', f: FUNCS[w] });
      else if (['of', 'on', 'off', 'mod', 'and', 'or', 'not', 'xor'].includes(w)) out.push({ k: 'op', op: w, bits: { AND: '&', OR: '|' }[m[0]] });
      else if (/^[A-Z]{1,3}$/.test(m[0]) && s[0] === '$') fail(`${m[0]}$ isn't a currency I know`);
      else { dropped.push({ w, rest: s, tight: tight && v?.k === 'val' }); if (v?.k === 'val' && isPlain(v.v)) v.unitDone = true; }
    }
  }
  if (last()?.k === 'art') out.pop();
  const toks = out.filter((t) => t.k !== 'cur');
  toks.dropped = dropped;
  return toks;
}

const BP = { or: 1, and: 2, '|': 5, xor: 6, '&': 7, '<<': 8, '>>': 8, '==': 4, '!=': 4, '>': 4, '<': 4, '>=': 4, '<=': 4, '+': 10, '-': 10, '×': 20, '/': 20, of: 20, on: 20, off: 20, mod: 20, '%': 20, '^': 40 };

function parse(toks, cx) {
  // "and", "of" and "on" are usually prose; keep them only where they join two values.
  const { dropped } = toks;
  toks = toks.filter((t, i) => !(t.k === 'op' && ['of', 'on', 'off', 'and', 'or', 'mod', 'xor', '&', '|'].includes(t.op) && (toks[i - 1]?.k !== 'val' || !['val', 'fn'].includes(toks[i + 1]?.k))));
  let i = 0;
  const peek = () => toks[i];
  function primary() {
    const t = toks[i++];
    if (!t) fail();
    if (t.k === 'op' && t.op === '-') { const v = expr(30); return 'n' in v ? { ...v, n: -v.n, parts: undefined } : fail(); }
    if (t.k === 'op' && t.op === '+') return expr(30);
    if (t.k === 'op' && t.op === 'not') { const v = expr(3); return v.t === 'bool' ? bool(!v.b) : fail(); }
    if (t.k === 'fn') return t.f(primary(), cx);
    if (t.k !== 'val') fail();
    let v = t.v;
    // 5 hours 30 minutes, 6 ft 2 in
    while (peek()?.k === 'val' && !peek().held && v.t === 'num' && v.u.length === 1 && v.u[0][1] === 1 && !v.u[0][0].cur) {
      const b = peek().v, prev = (v.parts || [[0, v.u[0][0]]]).at(-1)[1];
      if (b.t !== 'num' || b.u.length !== 1 || !sameDim(v.u, b.u) || b.u[0][0].f >= prev.f) break;
      i++;
      if (b.u[0][0].id === 'night') { v = num(convert(num(v.n, v.u), b.u, cx).n + b.n, b.u); break; }      // 1 week 1 night is 8 nights
      v = num(v.n + convert(b, v.u, cx).n, v.u, { parts: [...(v.parts || [[v.n, v.u[0][0]]]), [b.n, b.u[0][0]]] });
    }
    while (peek()?.k === 'op' && peek().op === '!') { i++; v = FUNCS.fact(v); }
    return v;
  }
  function expr(min) {
    let a = primary();
    for (;;) {
      const t = peek();
      if (!t) return a;
      if (t.k === 'val' || t.k === 'fn') {
        if (!(t.held || toks[i - 1].held || t.k === 'fn')) fail();
        if (20 < min) return a;
        a = times(a, expr(21), 1, cx);
        continue;
      }
      const op = t.op, bp = BP[op];
      if (bp === undefined) fail();
      if (bp < min) return a;
      i++;
      const b = expr(op === '^' ? bp : bp + 1);
      if (op === '+') a = plus(a, b, 1, cx);
      else if (op === '-') a = plus(a, b, -1, cx);
      else if (op === '×') a = times(a, b, 1, cx);
      else if (op === '/') a = times(a, b, -1, cx);
      else if (op === 'of') a = isPlain(a) && b.t === 'pct' ? pct(a.n * b.n) : times(a, b, 1, cx);         // half of 50%
      else if ((op === 'on' || op === 'off') && a.t === 'pct' && b.t === 'pct') a = pct(b.n * (1 + (op === 'on' ? a.n : -a.n)));          // 20% off 20%
      else if (op === 'on') a = a.t === 'pct' ? plus(b, a, 1, cx) : fail();
      else if (op === 'off') a = a.t === 'pct' ? plus(b, a, -1, cx) : fail();
      else if (op === '^') a = power(a, b);
      else if (op === 'mod' || op === '%') a = 'n' in a && 'n' in b && b.n ? num(((a.n % b.n) + b.n) % b.n, a.u) : fail();
      else if (op in BITS) a = bitwise(op, a, b);
      else if (t.bits && isPlain(a) && isPlain(b)) a = bitwise(t.bits, a, b);
      else if (op === 'and') a = a.t === 'bool' && b.t === 'bool' ? bool(a.b && b.b) : fail();
      else if (op === 'or') a = a.t === 'bool' && b.t === 'bool' ? bool(a.b || b.b) : fail();
      else a = compare(op, a, b, cx);
    }
  }
  const v = expr(0);
  if (i < toks.length) fail();
  if (!dropped.length) return v;
  if (!cx.hasInput) fail();       // plain prose such as "call mum today"
  const asks = v.t === 'pct' && dropped.some((d) => /^(time|years|months|how|long)$/.test(d.w));     // "time to double at 9%", but not "tax at 8%"
  if (asks || dropped.some((d) => changes(d, v, cx))) fail();
  return isPlain(v) ? { ...v, loose: true } : v;
}
// Words that only label a line are ignored. A word that asks for something we did not understand leaves the line blank:
// a wrong answer that looks right is worse than none.
function changes({ w, rest, tight }, v, cx) {
  const next = rest.trim();
  if (tight && (w.length === 1 || /\p{L}\d|\d\p{L}/u.test(w))) return true;                                     // 5q30
  if (/^(as|cast|nearest|until|till|ago)$/.test(w)) return true;
  if (/^(fibonacci|factorial|old|twice)$/.test(w) || (/^(primes?|factors?|divisors?|multiples|reciprocal|inverse|square|cube|mode|variance|range|perimeter|area|volume|circumference|product|quotient)$/.test(w) && /^(?:of|under|below|up to) (?:the )?[$€£\d\uE000]/.test(next)) || (/^(circle|sphere|cylinder|cone)$/.test(w) && /radius|diameter/.test(next))) return true;
  if (v.parts && /^(in|at|for|after|before|to|off)$/.test(w) && /^\d/.test(next)) return true;          // "3 hours in 45 min" is not 3 hours 45
  if (/^(when|root|round|average|median|deviation|gcd|lcm|than)$/.test(w) && new RegExp(`^(?:it is |it's |(?:the |of |up |down )*)(?:${HOLD}|[\\d.]+)`).test(next)) return true;
  const last = !/[\d\uE000]/.test(next.replace(/\^[23]/g, '')) && next.split(' ');
  if (/^(to|in|into)$/.test(w) && last && (last.some((x) => findUnit(x)) || unitExpr(next))) return true;         // a conversion that was not made
  if (v.t !== 'date' && v.t !== 'tod') return false;
  if (/^(sunrise|sunset|next|last|this|week|month|year|number|difference)$/.test(w)) return true;
  return (v.t === 'tod' || v.time) && (/^(to|in|from|here|there|when)$/.test(w) || !!findZone(w));
}

/* ---------- phrases ---------- */
const PER_YEAR = { daily: 365.2425, weekly: 52.1775, monthly: 12, quarterly: 4, annually: 1, yearly: 1 };
const years = (v, cx) => (isTime(v) ? convert(v, [[units.year, 1]], cx).n : fail());
const need = (ok) => ok || fail();
const repayment = (P, y, r) => {   // per month
  need(r.t === 'pct' && (isMoney(P) || isPlain(P)) && y > 0);
  const N = y * 12, i = r.n / 12;
  return i ? P.n * i / (1 - (1 + i) ** -N) : P.n / N;
};
const EACH = '(?:\\/ ?|(?:each|every|an?) )';      // "per" has already become "/"
const period = (p, ev) => { const us = unitExpr(p), v = us ? num(1, us) : ev(p); return isTime(v) ? v : fail(); };
const plainInt = (v) => { need(isPlain(v) && Number.isInteger(v.n) && v.n >= 0); return v.n; };
const both = (a, b, cx) => [a.n, a.u?.length && b.u?.length ? convert(b, a.u, cx).n : b.n];

// What "to the nearest …" rounds to: a number, a size in words, or a unit of the same kind.
function stepOf(word, v, cx, ev) {
  const w = word.trim().toLowerCase(), size = SCALE[w] ?? ROUGHLY[w], us = !size && findUnit(w);
  if (size) return num(size);
  if (us && v.t === 'num' && v.u.length && sameDim(us, v.u)) return convert(num(1, us), v.u, cx);
  const by = ev(word);
  return by.t === 'num' && by.u.length && v.t === 'num' && v.u.length ? convert(by, v.u, cx) : by;
}
function nearest(v, by, mode) {
  need('n' in v && by.n > 0);
  const f = mode === 'up' ? Math.ceil : mode === 'down' ? Math.floor : (x) => Math.sign(x) * Math.round(Math.abs(x));
  return { ...v, n: round(f(round(v.n / by.n, 10)) * by.n, 10), parts: undefined };
}
// 3.75 hours as 3 hours 45 minutes, in units no larger than the ones given.
function mixed(n, ...us) {
  const ids = ['week', 'day', 'h', 'min', 's'], at = us.map((u) => ids.indexOf(u.id));
  if (!n) return;
  if (us.every((u) => ['year', 'month'].includes(u.id))) {
    const m = round(Math.abs(n) * us[0].f / units.month.f, 6), y = Math.floor(m / 12);
    if (!Number.isInteger(m)) return;
    return signed([[y, units.year], [m % 12, units.month]].filter(([k]) => k), n);
  }
  if (at.includes(-1)) return;
  return signed(spanParts(Math.abs(n) * us[0].f, ids.slice(Math.min(...at, 2))), n);
}
const signed = (parts, n) => (parts?.length ? parts.map(([k, u], i) => [n < 0 && !i ? -k : k, u]) : undefined);
function spanParts(sec, ids = ['week', 'day', 'h', 'min', 's']) {
  const parts = [];
  ids.forEach((id, k) => {
    const f = units[id].f, end = k === ids.length - 1;
    const n = end ? round(sec / f, 2) : Math.floor(sec / f + 1e-9);
    if (n) parts.push([n, units[id]]);
    sec -= n * f;
  });
  return parts.length ? parts : [[0, units[ids.at(-1)]]];
}
function twoParts(amount, big, small) {
  let n = Math.floor(Math.abs(amount) / big.f + 1e-9), rest = round((Math.abs(amount) - n * big.f) / small.f, 2);
  if (rest >= round(big.f / small.f, 2)) { n++; rest = 0; }
  const parts = [[n, big], [rest, small]].filter(([x]) => x).map(([x, u]) => [amount < 0 ? -x : x, u]);
  return parts.length ? parts : [[0, small]];
}
function relate(kind, prep, a, b, cx) {
  const [x, y] = both(a, b, cx);
  need(y);
  const r = prep === 'off' ? (y - x) / y : prep === 'on' ? (x - y) / y : x / y;
  return kind === 'x' ? mult(r) : pct(r);
}
const kindOf = (w) => (/^(x|multiplier|multiple)$/i.test(w) ? 'x' : '%');
// Between an instant and the local clock on that day, whose offset can differ from today's.
const wallOf = (utc, cx) => utc + zoneOffset(cx.zone, utc) * 6e4;
const utcOf = (wall, cx) => wall - zoneOffset(cx.zone, wall - zoneOffset(cx.zone, wall) * 6e4) * 6e4;
const zoneOf = (name, cx) => (/^(here|local)( time)?$/i.test(name.trim()) ? cx.zone : findZone(name.replace(/ time$/i, '')));
const atZone = (name, cx) => { const z = zoneOf(name, cx); return z ? cx.utc + zoneOffset(z, cx.utc) * 6e4 : fail(); };

// EEEE, MMM d, yyyy
function byPattern(ms, p) {
  const d = new Date(ms), h = d.getUTCHours(), pad = (n, k) => String(n).padStart(k, '0');
  return p.replace(/([a-z])\1*/gi, (r, c) => {
    const k = r.length;
    switch (c) {
      case 'y': return k === 2 ? pad(d.getUTCFullYear() % 100, 2) : pad(d.getUTCFullYear(), k);
      case 'M': return k > 2 ? cap(MONTHS[d.getUTCMonth()]).slice(0, k === 3 ? 3 : 99) : pad(d.getUTCMonth() + 1, k);
      case 'd': return pad(d.getUTCDate(), k);
      case 'E': return cap(DAYS[d.getUTCDay()]).slice(0, k < 4 ? 3 : 99);
      case 'H': return pad(h, k);
      case 'h': return pad(h % 12 || 12, k);
      case 'm': return pad(d.getUTCMinutes(), k);
      case 's': return pad(d.getUTCSeconds(), k);
      default: return h < 12 ? 'am' : 'pm';
    }
  });
}
function toTarget(a, w, cx, ev) {
  if (/^(?:(?:y+|M+|d+|E+|H+|h+|m+|s+|a)(?:[ ,./:-]+|$|(?=[yMdHms])))+$/.test(w.trim()) && !/^(?:a|days)$/.test(w.trim())) {
    let v = null;
    try { v = ev(a); } catch (e) { if (!(e instanceof CalcError)) throw e; }
    if (v?.t === 'date') return text(byPattern(v.ms, w.trim()));
  }
  if (/^°?K$/.test(w.trim())) { const v = ev(a); if (v.u?.[0]?.[0].off !== undefined) return convert(v, [[units.K, 1]], cx); }
  const t = w.trim().toLowerCase().replace(/^(?:a|an) /, '');
  let m;
  if (/^(?:pence|pennies|p)$/.test(t)) { const v = ev(a); if (isMoney(v) && v.u.length === 1) return num(round(convert(v, [[units.GBP, 1]], cx).n * 100, 6), [[units.penny, 1]]); }
  if (/^cents?$/.test(t)) { const v = ev(a); return isMoney(v) && v.u.length === 1 && minor(v.u[0][0].cur) === 2 ? num(round(v.n * 100, 6), [[units.cent, 1]]) : null; }
  if (/^(?:frames?|time ?code)$/.test(t) || /^[\d.]+ ?fps$/.test(t)) {
    const v = ev(a), tc = v.tc || frameRate(cx);
    if (isTime(v) || (isFrames(v) && !/^f/.test(t))) {
      const sec = isFrames(v) ? v.n / tc : convert(v, [[units.s, 1]], cx).n;
      return /^f/.test(t) ? num(round(sec * tc, 6), [[units.frame, 1]]) : timecode(sec, /fps/.test(t) ? parseFloat(t) : tc);
    }
  }
  const special = /^(%|x|multiplier|fraction|number|dec|decimal|hex|hexadecimal|binary|octal|base \d+|timespan|laptime|dms|sci(?:entific)?(?: not(?:ation)?)?|timestamp|iso ?8601|date|\d+ (?:dp|digits?|decimals?|decimal places?)|(?:the )?nearest .+|num|bin|hex|iso|time span|workdays|weekdays|business days)$/.exec(t);
  if (!special) {
    const pair = /^(\p{L}+)(?: and | ?& ?| )(\p{L}+)$/u.exec(t), [big, small] = pair ? [findUnit(pair[1]), findUnit(pair[2])] : [];      // pounds & ounces, hours and minutes
    if (big?.length === 1 && small?.length === 1 && big[0][1] === 1 && small[0][1] === 1 && key(big[0][0].dim) === key(small[0][0].dim) && big[0][0].f > small[0][0].f && !big[0][0].cur) {
      const v = convert(ev(a), small, cx), [B, S] = [big[0][0], small[0][0]];
      return num(v.n, small, { parts: twoParts(v.n * S.f, B, S) });
    }
    const each = /^\p{L}{3,} ?\/ ?(\p{L}+)$/u.exec(w.trim()), us = unitExpr(w) || (each && !unitExpr(w.split('/')[0]) && findUnit(each[1])?.[0][0].time ? [[findUnit(each[1])[0][0], -1]] : null);        // pages/week
    if (us) {
      const v = ev(a);
      if (v.t === 'tod' && v.plain && us.length === 1 && us[0][0].time && us[0][1] === 1) return { ...convert(num(v.min, [[units.min, 1]]), us, cx), asked: true };        // 1:30 as hours
      if (v.span && us[0][0].id === 'workhour') return num(workdays(...v.span) * dayHours, us);
      if (v.t === 'num' && v.u.length && us.every(([, p]) => p < 0) && v.u.some(([, p]) => p > 0)) return convert(v, [...v.u.filter(([, p]) => p > 0), ...us], cx);
      return { ...convert(v, us, cx), asked: true };
    }
    // clock time in another zone
    const z = zoneOf(w, cx), zm = z && new RegExp(`^${HOLD}(?: (.+))?$`).exec(a.trim());
    if (zm && ['tod', 'date'].includes(cx.vals[zm[1]].t)) {
      const v = cx.vals[zm[1]], from = zm[2] ? zoneOf(zm[2], cx) : cx.zone;
      need(from && (v.t === 'tod' || v.time));
      const wall = v.t === 'tod' ? midnight(cx.now) + v.min * 6e4 : v.ms;
      const utc = wall - zoneOffset(from, wall) * 6e4;
      const there = utc + zoneOffset(z, utc) * 6e4;
      return v.t === 'tod' ? { t: 'tod', min: there / 6e4 } : date(there, true);
    }
    return null;
  }
  let v = ev(a);
  if (/^iso/.test(t) && isPlain(v) && v.n > 1e8) return text(new Date(v.n > 1e11 ? v.n : v.n * 1000).toISOString().replace('.000', ''));
  if (/days$/.test(t)) return v.span ? num(workdays(...v.span), [[units.workday, 1]]) : convert(v, [[units.workday, 1]], cx);
  if (t === 'timestamp') return v.t === 'date' ? num(utcOf(v.ms, cx) / 1000, [], { raw: true }) : fail();
  if (/^iso/.test(t)) return v.t === 'date' ? text(new Date(v.ms).toISOString().slice(0, v.time ? 19 : 10)) : fail();
  if (t === 'date') return v.t === 'date' ? v : isPlain(v) && v.n > 1e8 ? date(wallOf(v.n > 1e11 ? v.n : v.n * 1000, cx), true) : fail();
  if (v.t === 'tod' && /^(num|number|dec|decimal)$/.test(t)) return num(v.min / 60);
  need('n' in v);
  if (/^sci/.test(t)) return isPlain(v) && !v.loose ? num(v.n, [], { as: 'sci' }) : fail();
  if (t === 'dms') {
    const total = round(Math.abs(convert(v, [[units['°'], 1]], cx).n) * 3600, 4), d = Math.floor(total / 3600), min = Math.floor((total % 3600) / 60);
    return text(`${v.n < 0 ? '-' : ''}${d}° ${min}′ ${round(total - d * 3600 - min * 60, 4)}″`);
  }
  if (/^(%|x|multiplier|fraction)$/.test(t) && v.u?.length > 1 && !key(dims(v.u))) v = num(v.n * total(v.u, cx));
  if (t === '%') return pct(v.n);
  if (t === 'x' || t === 'multiplier') return mult(v.n);
  if (t === 'fraction') return num(v.n, [], { as: 'fraction' });
  if (/^(num|number|dec|decimal)$/.test(t)) return num(v.n);
  if ((m = /^(?:hex.*|bin|binary|octal|base (\d+))$/.exec(t))) { const b = m[1] ? +m[1] : t[0] === 'h' ? 16 : t[0] === 'b' ? 2 : 8; need(b > 1 && b < 37); return num(v.n, [], { as: b }); }
  if ((m = /^(\d+) d/.exec(t))) return { ...v, n: round(v.t === 'pct' ? v.n * 100 : v.n, +m[1]) / (v.t === 'pct' ? 100 : 1), dp: +m[1], parts: undefined };
  if (/^time ?span$/.test(t)) return isTime(v) ? num(v.n, v.u, { parts: spanParts(v.n * v.u[0][0].f) }) : fail();
  if (t === 'laptime') return isTime(v) ? num(v.n * v.u[0][0].f, [[units.s, 1]], { lap: true }) : fail();
  if ((m = /nearest (\d+)(?:st|nd|rd|th)$/.exec(t))) { const near = nearest(v, num(1 / m[1])); return isPlain(v) && !/^10+$/.test(m[1]) ? { ...near, as: 'fraction' } : near; }
  if ((m = /nearest (.+)$/.exec(t))) return nearest(v, stepOf(m[1], v, cx, ev));
  return null;
}

const PCT = '[\\d.,]+ ?%|\uE000\\d+\uE001';
const TAX = '(?:VAT|GST|HST|sales tax)';
// [pattern, what it works out, plain?]: a plain one is arithmetic or a conversion, not a phrase to underline
const RATEOF = '(?:[\\d.]+ ?%|\uE000\\d+\uE001)';
const PATTERNS = [
  // conditionals
  [/^if (.+?) then (.+?)(?: else (.+))?$/i, ([c, a, b], cx, ev) => { const v = ev(c); need(v.t === 'bool'); return v.b ? ev(a) : b ? ev(b) : fail(); }],
  [/^(.+) (if|unless) (.+)$/i, ([a, w, c], cx, ev) => { const v = ev(c); need(v.t === 'bool'); const r = ev(a); return v.b === (w.toLowerCase() === 'if') ? r : r.t === 'bool' ? bool(!r.b) : fail(); }],

  // More sums after a loan, interest or rounding phrase: "$6,000 after 4 years at 3.5% - $6,000"
  [new RegExp(`^(.+? (?:after|for|over) .+? (?:at|@) ${RATEOF}(?: compound(?:ing|ed) \\w+)?|.+? (?:at|@) ${RATEOF} (?:after|for|over) (?:[\\d.]+ (?:years?|months?)|\uE000\\d+\uE001)|.+ rounded(?: up| down)?(?: to (?:the )?(?:nearest )?[$€£]?[\\w.]+)?(?: (?:dp|digits|(?:decimal )?places|decimals))?) ?([-+×*/÷]) ?(.+)$`, 'i'), ([p, o, rest], cx, ev) => {
    const r = new RegExp(`(?:at|@) \uE000(\\d+)\uE001`).exec(p);
    if ((r && cx.vals[r[1]].t !== 'pct') || (o === '/' && /^\p{L}/u.test(rest))) return null;
    return ev(`${hold(ev(p), cx)} ${o} ${rest}`);
  }],
  [/^(.+?) ([-+]) ((?:(?:daily|weekly|monthly|annual|yearly|total) (?:(?:re)?payments?|interest)|interest) (?:on|for) .+)$/i, ([a, o, p], cx, ev) => ev(`${a} ${o} ${hold(ev(p), cx)}`)],
  // salary per month, subscription yearly
  [/^(.+?) (?:(?:\/|per|each|every) ?(hour|day|week|month|year)|(hourly|daily|weekly|monthly|yearly|annually))$/i, ([a, w, ly], cx, ev) => {
    const v = ev(a), to = findUnit((w || { hourly: 'hour', daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year' }[ly.toLowerCase()]).toLowerCase())[0][0], i = v.t === 'num' ? v.u.findIndex(([u, p]) => u.time && p === -1) : -1;
    return i < 0 || !v.u[0][0].cur ? null : convert(v, v.u.map((x, k) => (k === i ? [to, -1] : x)), cx);
  }],
  [/^(.+?) (?:vs\.?|versus) (.+?) (?:as|in) (?:an? )?(?:%|percent(?:age)?)$/i, ([a, b], cx, ev) => ev(`${a} as % of ${b}`)],
  [/^(.+?) split (\d+) ?[/:-] ?(\d+)$/i, ([a, x, y], cx, ev) => { const v = ev(a); return isMoney(v) && +x + +y === 100 ? text([x, y].map((k) => format(times(v, num(k / 100), 1, cx), cx)).join(' and ')) : fail(); }],
  [/^([\d.]+ ?%) of (.+) (?:over|above) ([$€£¥₹] ?[\d.,]+[kKmM]?)$/i, ([p, a, b], cx, ev) => { const v = ev(a), w = ev(b); if (!isMoney(v) || !isMoney(w)) return null; const d = plus(v, w, -1, cx); return times(ev(p), d.n > 0 ? d : { ...d, n: 0 }, 1, cx); }],          // 6% of sales over $40,000
  [new RegExp(`^(.+?) (?:at|@) (${RATEOF}) (compound(?:ing|ed) \\w+) (?:after|for|over) (.+)$`, 'i'), ([p, r, c, t], cx, ev) => ev(`${p} after ${t} at ${r} ${c}`)],
  // a margin is a share of the price, a markup is a share of the cost
  [/^(?:(?:selling )?price )?(?:with |at )?(?:an? )?([\d.]+ ?%|\uE000\d+\uE001) (?:gross |profit )?margin on (.+)$/i, ([p, a], cx, ev) => { const r = ev(p), v = ev(a); return r.t === 'pct' && r.n < 1 && isMoney(v) ? times(v, num(1 - r.n), -1, cx) : null; }],
  [/^(.+?) (?:with|at) (?:an? )?([\d.]+ ?%|\uE000\d+\uE001) (?:gross |profit )?margin$/i, ([a, p], cx, ev) => ev(`${p} margin on ${a}`)],
  [/^(?:gross |profit )?margin (?:on|with|for) (?:a )?(.+?) cost and (?:a )?(.+?)(?: (?:selling )?price)?$/i, ([a, b], cx, ev) => { const c = ev(a), p = ev(b); if (!isMoney(c) || !isMoney(p)) return null; const d = combine(plus(p, c, -1, cx), p, -1, cx); return d.u.length ? null : { t: 'pct', n: d.n, found: true }; }],
  // net per month over 12 months
  [/^(.+?) ?(?:per|\/) ?(day|week|month|year) over (.+)$/i, ([a, w, t], cx, ev) => { const v = ev(a), k = ev(t); return isMoney(v) && isTime(k) ? times(v, convert(k, [[findUnit(w.toLowerCase())[0][0], 1]], cx), -1, cx) : null; }],
  [/^(.+?) (?:with|incl\.?|inc\.?|including) \uE000(\d+)\uE001$/i, ([a, k], cx, ev) => (cx.vals[k].t === 'pct' ? ev(`${a} + \uE000${k}\uE001`) : null)],
  [/^from (.+ (?:to|until|till|through) .+)$/i, ([a], cx, ev) => ev(a)],

  // years as dates, and units taken literally
  [/^((?:19|20)\d\d) ([-+]) (.+)$/, ([y, sign, b], cx, ev) => { const v = ev(b); return isTime(v) && v.u[0][0].id === 'year' ? num(+y + (sign === '+' ? v.n : -v.n), [], { raw: true }) : null; }, true],
  [/^((?:19|20)\d\d) ?- ?(\uE000\d+\uE001)$/, ([y, b], cx, ev) => { const d = ev(b); return d.t === 'date' ? between(...inOrder(date(Date.UTC(+y, 0, 1)), d)) : null; }],       // 1953 - today
  [/^(.+) cast (.+)$/i, ([a, b], cx, ev) => { const v = ev(a); need('n' in v); return num(v.n, unitExpr(b) || fail()); }],
  [/^(.*\d ?[A-Z]{3}) ([A-Z]{3})$/i, ([a, b], cx, ev) => { const us = findUnit(b), v = us?.[0][0].cur && ev(a); return v && isMoney(v) ? convert(v, us, cx) : null; }, true],
  // 80 EUR in USD at 1.10 USD/EUR
  [/^(.+) (?:in|to|as) (.+?) (?:at|@) (.+)$/i, ([a, b, r], cx, ev) => {
    const us = unitExpr(b);
    if (us?.length !== 1 || !us[0][0].cur) return null;
    const v = ev(a), R = ev(r), [to] = us[0];
    need(isMoney(v) && R.t === 'num' && R.n > 0);
    const from = v.u[0][0], [top, low] = [R.u.find(([, p]) => p > 0)?.[0], R.u.find(([, p]) => p < 0)?.[0]];
    if ((!top || top === to) && (!low || low === from)) return num(v.n * R.n, us);
    if (top === from && (!low || low === to)) return num(v.n / R.n, us);
    fail(`that rate isn't for ${from.cur} to ${to.cur}`);
  }],

  // 2 cm in px at 264 ppi
  [/^(.+) (?:in|to|as) (.+) (?:at|@) ([\d.]+) ?(?:ppi|dpi)$/i, ([a, b, d], cx, ev) => {
    const us = unitExpr(b) || fail(), v = ev(a), ppi = +d, px = [[units.px, 1]], inch = [[units.in, 1]];
    if (key(dims(us)) === 'PX1') return num(convert(v, inch, cx).n * ppi, us);
    return convert(num(convert(v, px, cx).n / ppi, inch), us, cx);
  }],
  // €100 in £ on Jan 10, 40 EUR to USD two years ago
  [new RegExp(`^(.+) (?:in|to|as) (\\S+(?: \\S+)??) (?:(?:on )?(${HOLD})|(\\S+ \\S+) ago)$`, 'i'), ([a, b, on, , ago], cx, ev) => {
    const us = unitExpr(b);
    if (us?.length !== 1 || !us[0][0].cur) return null;
    const v = ev(a), d = on ? ev(on) : shift(date(midnight(cx.now)), ev(ago.replace(/^(?:an?|one) /i, '1 ')), -1);
    need(isMoney(v) && d.t === 'date');
    const [then] = inOrder(d, date(cx.now));
    if (then.ms >= midnight(cx.now)) return then.ms - midnight(cx.now) < DAY ? convert(v, us, cx) : fail('no exchange rate for a day to come');
    const rates = cx.past?.(new Date(then.ms).toISOString().slice(0, 10));
    if (rates === null) fail('no exchange rate for that day');
    return rates ? convert(v, us, { ...cx, rates }) : fail();
  }],
  // how much of the year has gone
  [/^(year|month|week|day) %$/i, ([w], cx) => {
    const d = new Date(cx.now), y = d.getUTCFullYear(), m = d.getUTCMonth(), monday = midnight(cx.now) - (d.getUTCDay() + 6) % 7 * DAY;
    const [a, b] = { year: [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)], month: [Date.UTC(y, m, 1), Date.UTC(y, m + 1, 1)], week: [monday, monday + 7 * DAY], day: [midnight(cx.now), midnight(cx.now) + DAY] }[w.toLowerCase()];
    return pct((cx.now - a) / (b - a));
  }],
  // two units on their own: km m, or km in miles
  [/^([^\s\d\uE000]+) (?:(?:in|to) )?([^\s\d\uE000]+)$/, ([a, b], cx) => {
    const [x, y] = [unitExpr(a), unitExpr(b)];
    return x && y && !x[0][0].time && key(dims(x)) === key(dims(y)) && x[0][0] !== y[0][0] ? convert(num(1, x), y, cx) : null;
  }, true],
  // lists: average of 12, 20, 17 and 50
  [/^(?:the )?(average|avg|mean|median|total|sum|count|min|minimum|max|maximum|largest|smallest|standard deviation|std ?dev|gcd|lcm)(?: of)? (.+(?:[,;]| and ).+|(?:[$€£]?[\d.]+%?|\uE000\d+\uE001)(?: (?:[$€£]?[\d.]+%?|\uE000\d+\uE001))+)$/i, ([k, l], cx, ev) => {
    const items = l.split(/[,;]| and /i.test(l) ? /,? and |;|,(?=\s)|,(?!\d{3}(?!\d))/i : ' ').map((x) => ev(x));
    k = k.toLowerCase();
    if (k === 'count' && items.length > 1) return num(items.length);
    if (items.length < 2 || items.some((v) => !('n' in v))) return null;
    const f = { total: 'sum', minimum: 'min', smallest: 'min', maximum: 'max', largest: 'max' }[k] || (/^st/.test(k) ? 'stdev' : k);
    return FUNCS[f]({ t: 'list', items }, cx);
  }],

  // proportions
  [/^(.+) is to (.+) as (.+) is to what$/i, ([a, b, c], cx, ev) => { const [x, y] = both(ev(a), ev(b), cx), v = ev(c); return { ...v, n: v.n * y / x }; }],
  [/^(.+) is to (.+) as what is to (.+)$/i, ([a, b, c], cx, ev) => { const [x, y] = both(ev(a), ev(b), cx), v = ev(c); return { ...v, n: v.n * x / y }; }],
  [/^(?:if )?(.+) is (.+), what is (.+)$/i, ([a, b, c], cx, ev) => {
    const [x, y, z] = [ev(a), ev(b), ev(c)];
    if (x.t === 'pct') return pct(z.n * x.n / y.n);
    return y.t === 'pct' ? { ...x, n: x.n * z.n / y.n } : null;
  }],

  // percentages
  [/^what % is (.+) of (.+)$/i, ([a, b], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  [/^what % of (.+) is (.+)$/i, ([b, a], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  [/^(increase|decrease|raise|lower|reduce) (.+) by (.+)$/i, ([w, a, b], cx, ev) => { const v = ev(b); return v.t === 'pct' || isPlain(v) || isMoney(v) ? plus(ev(a), v, /^(i|ra)/i.test(w) ? 1 : -1, cx) : null; }],
  [/^(.+) (increased|decreased|raised|lowered|reduced) by (.+)$/i, ([a, w, b], cx, ev) => { const v = ev(b); return v.t === 'pct' || isPlain(v) || isMoney(v) ? plus(ev(a), v, /^(i|ra)/i.test(w) ? 1 : -1, cx) : null; }],
  [/^(.+) (?:is|as) (.+) (of|off|on) what$/i, ([a, b, p], cx, ev) => { const x = ev(a), r = ev(b).n; need('n' in x); return { ...x, n: x.n / { of: r, off: 1 - r, on: 1 + r }[p.toLowerCase()] }; }],
  [/^(.+) (of|off|on) what is (.+)$/i, ([b, p, a], cx, ev) => { const x = ev(a), r = ev(b); need('n' in x && r.t === 'pct'); return { ...x, n: x.n / { of: r.n, off: 1 - r.n, on: 1 + r.n }[p.toLowerCase()] }; }],
  [/^(.+) (?:is|as) (?:what |an? )?(%|x|multiplier) (of|off|on) (.+)$/i, ([a, k, p, b], cx, ev) => relate(kindOf(k), p.toLowerCase(), ev(a), ev(b), cx)],
  [/^(.+) to (.+) (?:is|as) (?:what |an? )?(%|x|multiplier)$/i, ([a, b, k], cx, ev) => relate(kindOf(k), k === '%' ? 'on' : 'of', ev(b), ev(a), cx)],
  [/^([^%]+) of ([^%]+?)(?: as %)?$/i, ([a, b], cx, ev) => {              // 3 of 4, $50 of $200
    const [, n, of] = /^(\d+)(?: (\p{L}{3,}))?$/u.exec(b) || [];
    if (/^\d+$/.test(a) && n && !(of && findUnit(of))) return +a && +n ? pct(a / n) : null;
    if (/^(?:\uE000\d+\uE001|\d+)$/.test(a.trim()) && /^(?:\uE000\d+\uE001|\d+)$/.test(b.trim())) { const x = ev(a), y = ev(b); if (isPlain(x) && isPlain(y)) return x.n >= 1 && Number.isInteger(x.n) && y.n ? pct(x.n / y.n) : null; }          // sales of target
    if (/ (?:of|in|to|as) /.test(`${a} ${b}`) || !/\d/.test(a) || !/\d/.test(b)) return null;
    const x = ev(a), y = ev(b);
    return x.t === 'num' && y.t === 'num' && x.u.length && y.u.length && y.n && sameDim(x.u, y.u) ? relate('%', 'of', x, y, cx) : null;
  }],
  [new RegExp(`^(${PCT}) (?:(more|higher|greater|bigger|larger|less|lower|fewer|smaller|cheaper) than|(above|below|over|under)) (.+)$`, 'i'), ([r, w1, w2, b], cx, ev) => { const p = ev(r), w = w1 || w2; return p.t === 'pct' ? plus(ev(b), p, /^(m|h|g|bi|la|a|o)/i.test(w) ? 1 : -1, cx) : null; }],
  [new RegExp(`^(.+?) (up|down|grew|grown|increased|raised|marked up|markup|decreased|reduced|discounted|marked down|cut|fell|dropped|rose)(?: by)? (${PCT})$`, 'i'), ([a, w, r], cx, ev) => { const p = ev(r); return p.t === 'pct' ? plus(ev(a), p, /^(u|g|i|ro|ra|marked up|markup)/i.test(w) ? 1 : -1, cx) : null; }],
  [/^(add|subtract|deduct|take|remove) (.+?) (?:to|from|off) (.+)$/i, ([w, a, b], cx, ev) => plus(ev(b), ev(a), /^a/i.test(w) ? 1 : -1, cx)],
  [new RegExp(`^(?:${TAX}|tip) on (.+) at (${PCT})$`, 'i'), ([a, r], cx, ev) => { const v = ev(a), p = ev(r); return isMoney(v) && p.t === 'pct' ? { ...v, n: v.n * p.n } : null; }],
  [/^(\d+) in (\d+) (?:as|to) (?:a )?(?:decimal|number)$/i, ([a, b]) => (+b ? num(a / b) : null)],
  [/^(grow|cut) (.+) by (.+)$/i, ([w, a, b], cx, ev) => { const p = ev(b); return p.t === 'pct' ? plus(ev(a), p, /^g/i.test(w) ? 1 : -1, cx) : null; }],
  [new RegExp(`^(.+) is (${PCT}) (more|less) than what$`, 'i'), ([a, r, w], cx, ev) => { const x = ev(a), p = ev(r); need('n' in x && p.t === 'pct'); return { ...x, n: x.n / (1 + (/^m/i.test(w) ? p.n : -p.n)), parts: undefined }; }],
  [/^(.+) is what % (more|higher|greater|less|lower) than (.+)$/i, ([a, w, b], cx, ev) => relate('%', /^[ll]/i.test(w) ? 'off' : 'on', ev(a), ev(b), cx)],
  [new RegExp(`^(.+?) (?:with|after|at|less)(?: an?)? (${PCT}) (?:off|discount)$`, 'i'), ([a, r], cx, ev) => { const p = ev(r); return p.t === 'pct' ? plus(ev(a), p, -1, cx) : null; }],
  [new RegExp(`^(?:split )?(.+?)(?: split| shared| divided)? (?:(\\d+|\uE000\\d+\uE001) ways|(?:shared |divided )?(?:between|among|by) (\\d+|\uE000\\d+\uE001)(?: people| friends)?)$`, 'i'), ([a, n, m], cx, ev) => { const v = ev(a), k = ev(n || m); return isMoney(v) && isPlain(k) ? times(v, k, -1, cx) : null; }],
  [/^(\d+)(?: \p{L}+)? (?:for|at) ([$€£¥][\d.,]+) (?:each|apiece)$/iu, ([n, p], cx, ev) => times(ev(p), num(+n), 1, cx)],
  [/^(.+) (?:in|out of) (.+) (?:is|as) (?:what |an? )?%$/i, ([a, b], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  [/^(.+) out of ((?:(?! (?:as|in|to) ).)+)$/i, ([a, b], cx, ev) => relate('%', 'of', ev(a), ev(b), cx)],
  [/^(?:what (?:is the )?)?% (?:change|increase|decrease|difference) (?:is |from |between )?(.+) (?:to|and) (.+)$/i, ([a, b], cx, ev) => relate('%', 'on', ev(b), ev(a), cx)],
  [/^(.+) is what (%|x)$/i, ([a, k], cx, ev) => (k === '%' ? pct(ev(a).n) : mult(ev(a).n))],
  [/^(.+) is 1 in what$/i, ([a], cx, ev) => num(ev(a).n, [], { as: '1in' })],
  [/^([\d.,]+ ?\/ ?[\d.,]+) %$/, ([a], cx, ev) => pct(ev(a).n), true],
  [/^(.+) is what ?\/ ?(.+)$/i, ([a, w], cx, ev) => toTarget(a, '/ ' + w, cx, ev)],

  // sales tax, using whatever rate the sheet gave it
  [new RegExp(`^${HOLD} (on|off|in|of|from) (.+)$`, 'i'), ([i, p, b], cx, ev) => {
    const r = cx.vals[i];
    if (!r.tax) return null;
    const v = ev(b), net = v.n / (1 + r.n);
    p = p.toLowerCase();
    return { ...v, n: p === 'on' ? v.n * r.n : p === 'off' ? net : v.n - net };
  }],

  // not supported: say so rather than echo the income back
  [/^(?:income tax|income after tax|tax rate) on /i, () => fail("income tax isn't supported")],

  // money over time
  [/^(\w+) from (.+ (?:at|@|with|adding) .+)$/i, ([u, rest], cx, ev) => { const us = unitExpr(u); return us?.[0][0].time ? ev(`time from ${rest} in ${u}`) : null; }],
  [/^(?:investment|deposit|capital|principal) (?:required|needed) for (.+) (?:at|@) (.+)$/i, ([a, r], cx, ev) => {
    const v = ev(a), R = ev(r);
    need(R.t === 'pct' && R.n > 0 && isMoney({ ...v, u: v.u?.slice(0, 1) || [] }) && isRate(v));
    return num(convert(v, [v.u[0], [units.year, -1]], cx).n / R.n, [v.u[0]]);
  }],
  [new RegExp(`^time to (?:(double|triple|quadruple)|([\\d.]+) ?x) (?:at|@|with) (.+?)(?: (?:growth|increase|interest))?(?: ?${EACH}(.+))?$`, 'i'), ([w, x, r, e], cx, ev) => {
    const R = ev(r), every = e ? period(e, ev) : num(1, [[units.year, 1]]), k = x ? +x : { double: 2, triple: 3, quadruple: 4 }[w.toLowerCase()];
    need(R.t === 'pct' && R.n > 0 && k >= 1);
    return num(Math.log(k) / Math.log(1 + R.n) * every.n, every.u);
  }],
  [/^(daily|weekly|monthly|annual|yearly|total) interest (?:on|for) (.+) (?:over|for) (.+) (?:at|@) (.+)$/i, ([k, p, t, r], cx, ev) => {
    const P = ev(p), y = years(ev(t), cx), interest = repayment(P, y, ev(r)) * y * 12 - P.n;
    return num(interest / { daily: 365.2425 * y, weekly: 52.1775 * y, monthly: 12 * y, annual: y, yearly: y, total: 1 }[k.toLowerCase()], P.u);
  }],
  // growth, such as 10% per month
  [new RegExp(`^(.+?) (?:after|for|over) (.+?) (?:at|@) (.+?) (?:growth |increase |interest )?${EACH}(.+)$`, 'i'), ([p, t, r, e], cx, ev) => {
    if (/payment|interest|present value|return/i.test(p)) return null;
    const P = ev(p), R = ev(r), T = ev(t);
    if (R.t !== 'pct' || !isTime(T)) return null;
    const every = period(e, ev);
    need(isMoney(P) || isPlain(P));
    return num(P.n * (1 + R.n) ** (convert(T, every.u, cx).n / every.n), P.u);
  }],
  [new RegExp(`^time (?:to get )?from (.+?) to (.+?) (?:at|@|with|adding) (.+?) (?:growth |increase |interest )?${EACH}(.+?)(?: (?:in|as) (\\w+))?$`, 'i'), ([a, b, r, e, w], cx, ev) => {
    const A = ev(a), R = ev(r), every = period(e, ev), [x, y] = both(A, ev(b), cx);
    const n = R.t === 'pct' ? Math.log(y / x) / Math.log(1 + R.n) : (y - x) / both(A, R, cx)[1];
    if (!Number.isFinite(n) || n < 0) fail('never gets there');
    const v = num(n * every.n, every.u);
    return w ? convert(v, unitExpr(w) || fail(), cx) : v;
  }],
  [new RegExp(`^growth (?:rate )?${EACH}(.+?) from (.+?) to (.+?) (?:over|in|after) (.+)$`, 'i'), ([e, a, b, t], cx, ev) => {
    const every = period(e, ev), T = ev(t), [x, y] = both(ev(a), ev(b), cx);
    need(isTime(T) && x > 0 && y > 0);
    return pct((y / x) ** (every.n / convert(T, every.u, cx).n) - 1);
  }],
  [/^(interest on )?(.+?) (?:after|for|over) (.+?) (?:at|@) (.+?)(?: compound(?:ing|ed) (\w+))?$/i, ([i, p, t, r, c], cx, ev) => {
    if (/payment|interest|present value|return/i.test(p)) return null;
    const P = ev(p), y = years(ev(t), cx), R = ev(r), n = c ? PER_YEAR[c.toLowerCase()] : 1;
    need(R.t === 'pct' && n && (isMoney(P) || isPlain(P)));
    const end = P.n * (1 + R.n / n) ** (n * y);
    return num(i ? end - P.n : end, P.u);
  }],
  [/^(.+?) (?:at|@) ([\d.]+ ?%) (?:for|over|after) (.+)$/i, ([p, r, t], cx, ev) => (/interest|payment/i.test(p) ? null : ev(`${p} after ${t} at ${r}`))],
  [/^present value of (.+) (?:after|in) (.+) (?:at|@) (.+)$/i, ([p, t, r], cx, ev) => { const P = ev(p); return num(P.n / (1 + ev(r).n) ** years(ev(t), cx), P.u); }],
  [/^((?:(?:daily|weekly|monthly|annual|yearly|total) (?:(?:re)?payments?|interest)|interest) (?:on|for) .+?) (?:at|@) ([\d.]+ ?%) (?:for|over) ([^%]+)$/i, ([p, r, t], cx, ev) => ev(`${p} for ${t} at ${r}`)],
  [/^(daily|weekly|monthly|annual|yearly|total) (?:re)?payments? (?:on|for) (.+) (?:over|for) (.+) (?:at|@) (.+)$/i, ([k, p, t, r], cx, ev) => {
    const P = ev(p), y = years(ev(t), cx), N = y * 12, m = repayment(P, y, ev(r));
    return num(m * { daily: 12 / 365.2425, weekly: 12 / 52.1775, monthly: 1, annual: 12, yearly: 12, total: N }[k.toLowerCase()], P.u);
  }],
  [/^annual return on (.+) invested,? (.+) returned after (.+)$/i, ([a, b, t], cx, ev) => { const [x, y] = both(ev(a), ev(b), cx); return pct((y / x) ** (1 / years(ev(t), cx)) - 1); }],
  [/^(.+) invested,? (.+) returned$/i, ([a, b], cx, ev) => { const [x, y] = both(ev(a), ev(b), cx); return mult((y - x) / x); }],

  // number phrases
  [/^remainder of (.+) \/ (.+)$/i, ([a, b], cx, ev) => { const [x, y] = both(ev(a), ev(b), cx); return num(x % y); }],
  [/^square root of (.+)$/i, ([a], cx, ev) => FUNCS.sqrt(ev(a))],
  [/^cube root of (.+)$/i, ([a], cx, ev) => FUNCS.cbrt(ev(a))],
  [/^(\S+?)(?:st|nd|rd|th)? root of (.+)$/i, ([k, a], cx, ev) => num(round(ev(a).n ** (1 / ev(k).n), 12))],
  [/^is (.+?)(?: a)? prime(?: number)?$/i, ([a], cx, ev) => { const n = plainInt(ev(a)); need(n < 1e14); for (let k = 2; k * k <= n; k++) if (n % k === 0) return bool(false); return bool(n > 1); }],
  [/^root (.+) of (.+)$/i, ([k, a], cx, ev) => num(ev(a).n ** (1 / ev(k).n))],
  [/^log base (.+?) of (.+)$/i, ([b, a], cx, ev) => num(round(Math.log(ev(a).n) / Math.log(ev(b).n), 12))],
  [/^log (.+) base (.+)$/i, ([a, b], cx, ev) => num(Math.log(ev(a).n) / Math.log(ev(b).n))],
  [/^(.+) is (.+?) (?:to (?:the )?what(?: power)?|\^ what)$/i, ([a, b], cx, ev) => num(round(Math.log(ev(a).n) / Math.log(ev(b).n), 12))],
  [/^(?:the )?(larger|greater|smaller|lesser|max|min|gcd|lcm|average|midpoint|halfway)(?: of| between)? (.+?) and (.+)$/i, ([k, a, b], cx, ev) => {
    const A = ev(a), C = ev(b);
    k = k.toLowerCase();
    if (A.t === 'date' && C.t === 'date') {
      const [x, y] = inOrder(A, C);
      return /mid|half/.test(k) ? date(midnight((x.ms + y.ms) / 2)) : fail();
    }
    const [x, y] = both(A, C, cx);
    if (k === 'gcd') return num(gcd(plainInt(A), plainInt(C)));
    if (k === 'lcm') return num(plainInt(A) * plainInt(C) / gcd(A.n, C.n));
    const n = /larger|greater|max/.test(k) ? Math.max(x, y) : /smaller|lesser|min/.test(k) ? Math.min(x, y) : (x + y) / 2;
    return A.t === 'pct' && C.t === 'pct' ? pct(n) : num(n, A.u || []);
  }],
  [/^(?:the )?difference between (.*[\d\uE000].*?) and (.*[\d\uE000].*)$/i, ([a, b], cx, ev) => { const x = ev(a), y = ev(b); if (x.t === 'date' && y.t === 'date') return between(...inOrder(x, y)); if (x.t === 'tod' && y.t === 'tod') return clockSpan(x, y); const d = plus(y, x, -1, cx); return d.n < 0 ? plus(x, y, -1, cx) : d; }],
  [/^half of (.+)$/i, ([a], cx, ev) => times(ev(a), num(2), -1, cx)],
  [/^(square|cube|double|reciprocal|inverse|negative|abs(?:olute(?: value)?)?|floor|ceil(?:ing)?|factorial) of (.+)$|^(factorial|negative) (.+)$|^(.+) (factorial)$/i, ([a, b, c, d, f, g], cx, ev) => {
    const w = (a || c || g).toLowerCase(), v = ev(b || d || f);
    need(v.t === 'num');
    if (w === 'square' || w === 'cube') return power(v, num(w === 'cube' ? 3 : 2));
    if (w === 'double') return times(v, num(2), 1, cx);
    if (/^(rec|inv)/.test(w)) return times(num(1), v, -1, cx);
    if (w === 'negative') return { ...v, n: -v.n, parts: undefined };
    return FUNCS[/^abs/.test(w) ? 'abs' : /^ceil/.test(w) ? 'ceil' : w === 'factorial' ? 'fact' : 'floor'](v, cx);
  }],
  [/^(product|quotient|difference|ratio|hypotenuse) of (.+?) (?:and|to) (.+)$/i, ([w, a, b], cx, ev) => {
    w = w.toLowerCase();
    const list = w === 'product' ? a.split(/,(?!\d{3}(?!\d)) ?|,(?=\s)/) : [a], all = [...list.map((x) => ev(x.trim())), ev(b)];
    if (w === 'product') return all.reduce((x, y) => times(x, y, 1, cx));
    if (w === 'difference') { if (all.some((v) => v.t !== 'num')) return null; const d = plus(all[0], all[1], -1, cx); return d.n < 0 ? plus(all[1], all[0], -1, cx) : d; }
    if (w === 'hypotenuse') { const [x, y] = both(all[0], all[1], cx); return num(Math.hypot(x, y), all[0].u); }
    return times(all[0], all[1], -1, cx);
  }],
  [/^([$€£¥]?[\d.,]+k?(?: \p{L}+)?|\uE000\d+\uE001) over (\S+(?: (?:minutes?|hours?|days?|weeks?|months?|years?))?)$/iu, ([a, b], cx, ev) => { const x = ev(a), y = ev(b); return x.t === 'num' && (isPlain(y) ? isPlain(x) || isMoney(x) : isTime(y) && x.u.length && !isTime(x)) ? times(x, y, -1, cx) : null; }],
  [/^(.+?) every (\d[\d.]* ?\p{L}+)(?: for (.+))?$/iu, ([a, b, c], cx, ev) => { const x = ev(a), y = ev(b), z = c && ev(c); if (x.t !== 'num' || !isTime(y) || (z && !isTime(z))) return null; return z ? times(x, num(convert(z, y.u, cx).n / y.n), 1, cx) : times(x, y, -1, cx); }],
  [/^([$€£¥]?[\d.,]+(?: \p{L}+)?|\uE000\d+\uE001) (more|less|fewer) than (.+)$/iu, ([a, w, b], cx, ev) => { const x = ev(a), y = ev(b); return x.t === 'num' && y.t === 'num' ? plus(y, x, /^m/i.test(w) ? 1 : -1, cx) : null; }],
  [/^(?:([\d.]+)(?: times|x)|(twice|half)) as (?:\p{L}+) as (.+)$/iu, ([n, w, b], cx, ev) => times(ev(b), num(n ? +n : /^t/i.test(w) ? 2 : 0.5), 1, cx)],
  [/^(\d+) in (\d+)$/i, ([a, b]) => (+a && +a < +b ? num(a / b, [], { as: 'fraction' }) : null)],
  [/^random(?: number)? between (.+) and (.+)$/i, ([a, b], cx, ev) => { const x = ev(a).n, y = ev(b).n; return num(x === 0 && y === 1 ? Math.random() : x + Math.floor(Math.random() * (y - x + 1))); }],
  [/^(.+) (permutation|combination|choose)s?( of)? (.+)$/i, ([a, k, of, b], cx, ev) => {
    let n = plainInt(ev(a)), r = plainInt(ev(b));
    if (of) [n, r] = [r, n];
    need(r <= n && n <= 170);
    return num(Math.round(fact(n) / fact(n - r) / (k[0].toLowerCase() === 'c' ? fact(r) : 1)));
  }],
  [/^clamp (.+) (?:between|from) (.+) (?:and|to) (.+)$/i, ([a, b, c], cx, ev) => { const v = ev(a); return { ...v, n: Math.min(Math.max(v.n, ev(b).n), ev(c).n) }; }],
  [/^round (?:(up|down) )?(.+?)(?: (up|down))?(?: to (?:the )?nearest (.+))?$/i, ([m, a, k, b], cx, ev) => {
    const mode = (m || k)?.toLowerCase();
    if (!mode && / to \d+ (?:dp|digits?|decimal)/i.test(a)) return ev(a);      // round 3.14159 to 2 digits
    if (!mode || /\b(?:to|in|as)\b/i.test(a)) return null;
    return nearest(ev(a), b ? stepOf(b, ev(a), cx, ev) : num(1), mode);
  }],
  [/^(?:round )?(.+?)(?: rounded)? to (\d+) (?:sig(?:nificant)?\.? (?:figs?|figures?|digits?)|s\.?f\.?)$/i, ([a, k], cx, ev) => { const v = ev(a); need('n' in v && k > 0 && k < 16); return { ...v, n: Number(v.n.toPrecision(+k)), parts: undefined }; }],
  [/^(.+) rounded(?: (up|down|off))? to (?:the nearest |an? |nearest )?(?:whole(?: number)?|integer)$/i, ([a, m], cx, ev) => nearest(ev(a), num(1), m?.toLowerCase())],
  [/^(.+) rounded(?: off)? to (\d+ (?:dp|d\.p\.|places|digits?|decimals?|decimal (?:places?|digits?)))$/i, ([a, w], cx, ev) => ev(`${a} to ${parseInt(w)} dp`)],
  [/^(.+) rounded(?: (up|down))?(?: to (?:the )?nearest (.+))?$/i, ([a, m, b], cx, ev) => nearest(ev(a), b ? stepOf(b, ev(a), cx, ev) : num(1), m?.toLowerCase())],

  [/^density of (.+)$/i, ([a]) => { const f = foodIn(a); return f && f === a.toLowerCase() ? num(DENSITY[f], [[units.g, 1], [units.mL, -1]]) : null; }],

  // clocks around the world
  [new RegExp(`^time in (.+?) (?:when|if|at) (?:it is |it's |it’s )?(${HOLD}) in (.+)$`, 'i'), ([to, at, , from], cx, ev) => toTarget(`${at} ${from}`, to, cx, ev)],
  [/^time in (.+?) (\d.*) (from \uE000\d+\uE001|ago)$/i, ([z, a, w], cx, ev) => ({ ...shift(date(atZone(z, cx), true), ev(a), /ago/i.test(w) ? -1 : 1), clock: true })],
  [/^(.+) (ago|from \uE000\d+\uE001) in (.+)$/i, ([a, w, z], cx, ev) => (zoneOf(z, cx) ? { ...shift(date(atZone(z, cx), true), ev(a), /ago/i.test(w) ? -1 : 1), clock: true } : null)],
  [new RegExp(`^(${HOLD}) ([^/]+? time)$`, 'i'), ([at, , from], cx, ev) => (cx.vals[/\d+/.exec(at)[0]].t === 'tod' && zoneOf(from, cx) ? toTarget(`${at} ${from}`, 'here', cx, ev) : null)],          // 3pm Tokyo time
  [new RegExp(`^(${HOLD}) in ([^/]+?) (?:to|in) (.+)$`, 'i'), ([at, , from, to], cx, ev) => (cx.vals[/\d+/.exec(at)[0]].t === 'tod' && zoneOf(from, cx) && zoneOf(to, cx) ? toTarget(`${at} ${from}`, to, cx, ev) : null)],      // 3pm in New York to Tokyo
  [/^time in (.+)$|^(.+) time$/i, ([a, b], cx) => ({ ...date(atZone(a || b, cx), true), clock: true })],
  [/^date in (.+)$/i, ([a], cx) => date(midnight(atZone(a, cx)))],
  [/^(?:time )?difference between (.+?) (?:and|&) (.+)$/i, ([a, b], cx) => num(Math.abs(atZone(a, cx) - atZone(b, cx)) / 36e5, [[units.h, 1]])],
  [/^(?:time )?diff(?:erence)?(?: (?:to|with|in|from))? (\p{L}[^\d\uE000]*)$/iu, ([a], cx) => { const z = zoneOf(a, cx); return z ? num((zoneOffset(z, cx.utc) - zoneOffset(cx.zone, cx.utc)) / 60, [[units.h, 1]]) : null; }],
  [/^current timestamp$/i, (_, cx) => num(Math.floor(cx.utc / 1000), [], { raw: true })],

  // calendar
  [/^(\w+) since (\uE000\d+\uE001)$/i, ([a, b], cx, ev) => { const us = unitExpr(a), d = ev(b); return d.t === 'tod' && us?.[0][0].time ? convert(num((((cx.now - midnight(cx.now)) / 6e4 - d.min) % 1440 + 1440) % 1440, [[units.min, 1]]), us, cx) : null; }],
  [/^(.+) (after|before|from|since) (.+)$/i, ([a, w, b], cx, ev) => {
    const us = unitExpr(a), d = ev(b);
    if (d.t === 'tod' && !us && /^(after|before|from)$/i.test(w)) { const v = ev(a); if (!d.min && /^b/i.test(w)) d.min = 1440; return isTime(v) ? plus(d, v, /^b/i.test(w) ? -1 : 1, cx) : null; }      // 2 hours before 5pm
    need(d.t === 'date');
    if (us && us[0][0].time) {
      const [here, then] = fromNow(us, d, cx);
      w = w.toLowerCase();
      return unitsBetween(us, ...(w === 'before' ? inOrder(here, then) : w === 'since' ? inOrder(then, here) : [then, here]), cx);
    }
    const t = ev(a);
    if (d.time && isTime(t) && t.u[0][0].f >= 86400 && /^\uE000\d+\uE001$/.test(b.trim()) && d.ms === cx.now) return shift(date(midnight(d.ms)), t, w.toLowerCase() === 'before' ? -1 : 1);
    return isTime(t) ? shift(d, t, w.toLowerCase() === 'before' ? -1 : 1) : null;
  }],
  [/^(.+) ago$/i, ([a], cx, ev) => { const v = ev(a), fine = isTime(v) && !v.parts?.some(([, u]) => u.f >= DAY / 1000) && v.u[0][0].f < DAY / 1000; return shift(fine ? date(cx.now, true) : date(midnight(cx.now)), v, -1); }],
  [new RegExp(`^(\\w+) (?:left|remaining) in (?:(?:the|this) (year|month)|(?:${MON} ?)?((?:19|20)\\d\\d)?)$`, 'i'), ([a, p, m, y], cx) => {
    const us = unitExpr(a), d = new Date(cx.now), month = /month/i.test(p) ? d.getUTCMonth() : m ? monthIndex(m) : null;
    if (!us?.[0][0].time || !(p || m || y)) return null;
    let year = +y || d.getUTCFullYear();
    if (m && !y && month < d.getUTCMonth()) year++;
    const end = date(month === null ? Date.UTC(year, 11, 31) : Date.UTC(year, month + 1, 0));             // today is not one of the days left
    if (end.ms + DAY <= cx.now) fail('already over');
    return unitsBetween(us, date(cx.now), end, cx);
  }],
  [/^years since ((?:19|20)\d\d)$/i, ([y], cx) => convert(between(date(Date.UTC(+y, 0, 1)), date(cx.now)), [[units.year, 1]], cx)],
  [/^time (?:since|until|till) (.+)$/i, ([a], cx, ev) => { const d = ev(a); return d.t === 'date' ? between(date(cx.now), d) : null; }],
  [/^is ((?:1[6-9]|2\d)\d\d) an? leap year$/i, ([y]) => bool(+y % 4 === 0 && (+y % 100 !== 0 || +y % 400 === 0))],
  [/^years (?:until|till|to) ((?:19|20)\d\d)$/i, ([y], cx) => convert(between(date(cx.now), date(Date.UTC(+y, 0, 1))), [[units.year, 1]], cx)],
  [/^(\w+) (?:until|till|to) (.+)$/i, ([a, b], cx, ev) => {
    const us = unitExpr(a), whole = /^time$/i.test(a);
    if (!whole && !us?.[0][0].time) return null;
    let d = ev(b);
    if (d.t === 'tod') { const ms = midnight(cx.now) + d.min * 6e4; d = date(ms < cx.now ? ms + DAY : ms, true); }      // hours until 5pm
    if (whole) return d.t === 'date' ? between(date(cx.now, d.time), d) : null;
    return spanIn(us, ...fromNow(us, d, cx), cx);
  }],
  [/^(\w+) (?:between|from) (.+?) (?:and|to|until) (.+)$/i, ([a, b, c], cx, ev) => { const us = unitExpr(a); if (!us?.[0][0].time) return null; const x = ev(b), y = ev(c); return x.t === 'tod' && y.t === 'tod' ? convert(clockSpan(x, y), us, cx) : spanIn(us, x, y, cx); }],
  // days in June, work hours in Q1 2027, workdays in 2026
  [new RegExp(`^(\\w+) in (?:q([1-4])|${MON})?(?:,? ?((?:19|20)\\d\\d))?$`, 'i'), ([a, q, m, y], cx) => {
    const us = unitExpr(a);
    if (!us?.[0][0].time || !(q || m || y)) return null;
    const year = +y || new Date(cx.now).getUTCFullYear(), first = q ? q * 3 - 3 : m ? monthIndex(m) : 0;
    return unitsBetween(us, date(Date.UTC(year, first, 1)), date(Date.UTC(year, first + (q ? 3 : m ? 1 : 12), 1)), cx);
  }],
  [/^week (?:number|of (?:the )?year)(?: (?:on )?(.+))?$/i, ([a], cx, ev) => { const d = a ? ev(a) : date(cx.now); return d.t === 'date' ? num(weekNumber(d.ms)) : null; }],
  [/^day (?:number|of (?:the )?year)(?: (?:(?:on|for) )?(.+))?$/i, ([a], cx, ev) => { const d = a ? ev(a) : date(cx.now); return d.t === 'date' ? num(Math.floor((d.ms - Date.UTC(new Date(d.ms).getUTCFullYear(), 0, 1)) / DAY) + 1) : null; }],
  [/^day of (?:the )?month(?: (?:on|for) (.+))?$/i, ([a], cx, ev) => { const d = a ? ev(a) : date(cx.now); return d.t === 'date' ? num(new Date(d.ms).getUTCDate()) : null; }],
  [/^(month|year|quarter) of (.+)$/i, ([w, a], cx, ev) => { const d = ev(a); if (d.t !== 'date') return null; const t = new Date(d.ms); return /^m/i.test(w) ? text(cap(MONTHS[t.getUTCMonth()])) : num(/^y/i.test(w) ? t.getUTCFullYear() : Math.floor(t.getUTCMonth() / 3) + 1, [], { raw: true }); }],
  [/^(?:(?:(?:what |which )?(?:day of (?:the )?week|weekday)(?: is)?)(?: on)?|(?:what )?day (?:is|on)) (.+)$/i, ([a], cx, ev) => { const d = ev(a); return d.t === 'date' ? text(cap(DAYS[new Date(d.ms).getUTCDay()])) : null; }],
  [/^(\S+(?: \S+)?) (?:in) (.+)$/iu, ([a, b], cx, ev) => { const us = /in /.test(a) || !/^[\p{L}°]/u.test(a) ? null : unitExpr(a); return us && !/\//.test(b) ? convert(ev(b), us, cx) : null; }],

  // running pace: 8 km in 44 min
  [/^(.*\d.*) in (.*\d.*)$/i, ([a, b], cx, ev) => {
    if (unitExpr(b) || / (?:in|to|as) /.test(b)) return null;
    const ran = /^(.*?)(\d+) ?(k|km|mi|miles?)$/i.exec(a), clock = /^(\d+):([0-5]\d)$/.exec(b.replace(new RegExp(HOLD), (r, i) => { const v = cx.vals[i]; return v.t === 'tod' && v.plain ? `${Math.floor(v.min / 60)}:${String(v.min % 60).padStart(2, '0')}` : r; }));
    if (ran && clock) return num((+clock[1] + clock[2] / 60) / ran[2], [[units.min, 1], [/^k/i.test(ran[3]) ? units.km : units.mi, -1]], { pace: true });          // 5k in 27:30
    const d = ev(a), t = ev(b);
    return d.t === 'num' && d.n > 0 && key(dims(d.u)) === 'L1' && isTime(t) ? convert(t, [[units.s, 1]], cx).n < 10 * d.n ? combine(d, convert(t, [[units.s, 1]], cx), -1, cx) : num(convert(t, [[units.min, 1]], cx).n / d.n, [[units.min, 1], [d.u[0][0], -1]], { pace: true }) : null;
  }],

  // conversions, last " in / to / as " first
  [/^(.+) (?:in|into|to|as) (.+?)$/i, ([a, w], cx, ev) => {
    const food = foodIn(a);
    if (food && !(LIQUID.test(food) && /\d ?(?:oz|ounces?)\b/i.test(a) && key(dims(unitExpr(w) || [])) === 'L3')) cx.density = DENSITY[food];        // 8 oz of milk is a measure, not a weight
    try { return toTarget(a, w, cx, ev); } finally { cx.density = undefined; }
  }, true],
  [new RegExp(`^(${HOLD} (?:to|until|till|-) ${HOLD}) ?([×*/]) ?([$€£¥]?\\d[\\d.,]*|${HOLD})$`, 'i'), ([a, , , op, n], cx, ev) => { const v = ev(a), k = ev(n); return isTime(v) && v.span && isMoney(k) && op !== '/' ? times(convert(v, [[units.day, 1]], cx), k, 1, cx) : isTime(v) && !v.span && isPlain(k) ? times(v, k, op === '/' ? -1 : 1, cx) : null; }],         // 9am to 5pm × 5
  [/^(.+?) (to|through) (.+)$/i, ([a, w, b], cx, ev) => {
    const x = ev(a), y = ev(b);
    if (x.t === 'date' && y.t === 'date') {
      const [from, to] = inOrder(x, y);
      return between(from, /through/i.test(w) ? date(to.ms + DAY) : to);
    }
    if (x.t === 'tod' && y.t === 'tod') return clockSpan(x, y);
    const yr = (v) => isPlain(v) && Number.isInteger(v.n) && v.n > 1000 && v.n < 3000;
    if (yr(x) && yr(y)) return num(Math.abs(y.n - x.n), [[units.year, 1]]);
    return w.toLowerCase() === 'to' && x.t === 'num' && y.t === 'num' && isPlain(x) === isPlain(y) && !x.loose && !y.loose ? plus(y, x, -1, cx) : null;        // 500 to 3000 is 2,500
  }],

  // rates
  [/^(.+?) (?:at|@) (.+?) (?:at|@) (.+)$/i, ([a, b, c], cx, ev) => { const v = ev(`${a} at ${b}`); return ev(`${hold(v, cx)} at ${c}`); }],          // 100 miles at 25 mpg at $4/gal
  [/^(time saved )?(?:on |for |over )?(.+?) (?:at|@) (.+)$/i, ([saved, a, b], cx, ev) => {       // playback speed: 1 hour at 1.5x
    const x = ev(a), y = ev(b);
    if (!isTime(x) || y.t !== 'mult') return null;
    need(y.n > 0);
    const n = saved ? x.n - x.n / y.n : x.n / y.n;
    return num(n, x.u, { parts: spanParts(Math.round(n * x.u[0][0].f)) });
  }],
  [/^(.+?) for (.+?) (?:at|@) (.+ ?\/ ?[kMG]?Wh)$/i, ([a, b, c], cx, ev) => { const v = ev(`${a} for ${b}`); return ev(`${hold(v, cx)} at ${c}`); }],
  [/^(.+?) (?:until|till|through) (\uE000\d+\uE001)$/i, ([a, b], cx, ev) => { if (cx.vals[/\d+/.exec(b)[0]].t !== 'date' || unitExpr(a)) return null; const x = ev(a); return isRate(x) && isMoney({ ...x, u: x.u.slice(0, 1) }) ? ev(`${a} from ${hold(date(midnight(cx.now)), cx)} to ${b}`) : null; }],          // $200/month until Dec 31
  [/^(.+?) (?:from |between |)(\uE000\d+\uE001) (?:to|and|until|through) (\uE000\d+\uE001)$/i, ([a, b, c], cx, ev) => { if (unitExpr(a)) return null; const x = ev(a), t = ev(`${b} to ${c}`); return isRate(x) && isTime(t) ? times(x, t.span ? convert(t, [[units.day, 1]], cx) : t, 1, cx) : null; }],          // $20/day from Mar 1 to Mar 15
  [/^(.+?) for (.+)$/i, ([a, b], cx, ev) => { const x = ev(a), y = ev(b); return isTime(y) && (isRate(x) || (x.t === 'num' && key(dims(x.u)) === key(units.W.dim))) ? times(x, y, 1, cx) : null; }],
  [/^(.+?) (?:at|@) (.+)$/i, ([a, b], cx, ev) => {
    const x = ev(a), y = ev(b);
    if ((isPlain(x) || x.u?.[0]?.[0].id === 'night') && isMoney(y)) return times(x, y, 1, cx);       // 4 nights at $135
    if (isPlain(x) && isRate(y) && y.u.length === 1 && y.u[0][0].time && y.u[0][1] === -1) return times(x, y, -1, cx);        // 300 pages at 30 pages per hour
    if (x.t === 'num' && x.u.length === 1 && x.u[0][1] === 1 && isMoney(y) && !isMoney(x) && !['min', 's'].includes(x.u[0][0].id) && !x.parts) return num(x.n * y.n, y.u);     // 5 days at $80
    if (isRate(x) && y.t === 'num' && y.u.length === 1 && x.u.some(([u, p]) => p === -1 && sameDim([[u, 1]], y.u))) return times(x, y, 1, cx);          // 5 mg/kg at 70 kg
    if (x.t !== 'num' || !x.u.length || !isRate(y)) return null;
    const top = y.u.filter(([, p]) => p > 0);
    const low = y.u.filter(([, p]) => p < 0), days = sameDim(top, low.map(([u, p]) => [u, -p])) && x.u[0][0] !== top[0][0];     // 30 days at 5 hours/day
    return sameDim(x.u, top) && !days ? times(x, y, -1, cx) : times(x, y, 1, cx);
  }],
];
// Hours, minutes and seconds run from this moment to the start of that day; days and longer run date to date.
const fromNow = (us, d, cx) => { const fine = us[0][0].f < DAY / 1000; return [date(cx.now, fine), fine ? { ...d, time: true } : d]; };
const spanIn = (us, a, b, cx) => unitsBetween(us, ...inOrder(a, b), cx);
function unitsBetween(us, a, b, cx) {
  need(a.t === 'date' && b.t === 'date');
  const d = between(a, b);
  const id = us[0][0].id;
  return id === 'workday' ? num(workdays(...d.span), us) : id === 'workhour' ? num(workdays(...d.span) * dayHours, us) : convert(d, us, cx);
}

/* ---------- local units ---------- */
const TO_US = { km: 'mi', m: 'ft', cm: 'in', mm: 'in', kg: 'lb', g: 'oz', t: 'ton', L: 'gal', cL: 'fl oz', dL: 'fl oz', mL: 'fl oz', ha: 'acre', '°C': '°F' };
const TO_METRIC = { mi: 'km', yd: 'm', ft: 'm', in: 'cm', st: 'kg', lb: 'kg', oz: 'g', ton: 't', 'long ton': 't', gal: 'L', qt: 'L', pint: 'mL', 'fl oz': 'mL', acre: 'ha', '°F': '°C' };
// 3 km as 1.86 miles, unless the line says which unit it wants. Only plain measures and speeds.
function toLocal(v, body, system, cx) {
  if (v.t !== 'num' || v.asked || v.as || v.raw || v.lap || v.pace || /(?<!\d)\s(?:in|into|to|as)\s+[^\d\s]/i.test(body)) return v;
  const [[u, p], per] = v.u.length ? v.u : [[]];
  if (!u || v.u.length > 2 || (per && !(per[1] === -1 && per[0].time && p === 1 && u.dim?.L === 1)) || p < 1) return v;
  if (u.dim?.K && /\S\s*[-+*/×÷−]/.test(body)) return v;          // 20 °C − 5 °C is a difference, which converts another way
  const map = system === 'metric' ? TO_METRIC : TO_US, id = Object.keys(map).find((k) => units[k] === u || measures?.get(units[k]) === u);
  if (!id) return v;
  const to = id === 't' && system === 'imperial' ? 'long ton' : map[id];
  return { ...convert({ ...v, parts: undefined }, [[local([[units[to], 1]])[0][0], p], ...(per ? [per] : [])], cx), dp: v.dp };
}

/* ---------- display ---------- */
const group = (n, min, max) => n.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
function plainNumber(n, dp) {
  if (!Number.isFinite(n)) fail(Number.isNaN(n) ? '' : 'too large');
  const a = Math.abs(n);
  if (dp !== undefined) return group(n, dp, dp);
  if (a && (a >= 1e15 || a < 1e-9)) return Number(n.toPrecision(10)).toString().replace('e+', 'e');
  return group(Number(n.toPrecision(14)) || 0, 0, a < 1e-4 ? 14 : 10);
}
const measured = (n) => { const a = Math.abs(n); return a && (a < 0.01 || a >= 1e15) ? plainNumber(Number(n.toPrecision(3))) : group(n || 0, 0, 2); };
const unitName = (us, n = 2) => {
  const top = us.filter(([, p]) => p > 0), low = us.filter(([, p]) => p < 0);
  if (us.length === 2 && top[0]?.[0].id === 'frame' && low[0]?.[0].id === 's' && low[0][1] === -1) return 'fps';
  const name = ([u, p], many) => (u.cur ? u.cur : many ? u.many : u.one) + ({ 2: '²', 3: '³' }[Math.abs(p)] || '');
  if (top.length === 1 && low.length === 1 && top[0][1] === 1 && low[0][1] === -1 && top[0][0].dim?.L === 1 && ['h', 's'].includes(low[0][0].id)) return top[0][0].id === 'mi' && low[0][0].id === 'h' ? 'mph' : `${name(top[0], n !== 1)}/${low[0][0].id}`;      // 60 km/h
  return top.map((x) => name(x, n !== 1)).join(' ') + low.map((x) => '/' + name(x, false)).join('');
};
const places = {};
const minor = (code) => (places[code] ??= CRYPTO.includes(code) ? 2 : new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits);
const finest = (code) => (CRYPTO.includes(code) ? 8 : minor(code));          // 0.00002038 BTC is worth showing
// Money is worth what it shows: a line's amount is rounded to cents before anything else uses it.
const cents = (v) => { if (!isMoney(v) || v.u[0][1] !== 1) return v; const n = round(Math.abs(v.n), finest(v.u[0][0].cur)); return !n && v.n ? v : { ...v, n: v.n < 0 ? -n : n }; };          // $0.004 is not nothing
function money(n, code, dp, most = dp ?? finest(code), f) {
  const least = 10 ** -finest(code) / 2;
  if (dp === undefined && n && Math.abs(n) < least) most = Math.min(15, 1 - Math.floor(Math.log10(Math.abs(n))));
  let s = group(round(Math.abs(n), most), dp ?? minor(code), most);
  if (f?.zeros === false && dp === undefined) s = s.replace(/\.0+$/, '');
  const sym = symbolOf(code, f), sign = n < 0 && /[1-9]/.test(s) ? '-' : '';
  return sym ? sign + sym + s : `${sign}${s} ${code}`;
}
function fraction(n) {
  let [h0, k0, h, k] = [0, 1, 1, 0], x = Math.abs(n);
  for (let i = 0; i < 20; i++) {
    const a = Math.floor(x);
    [h0, k0, h, k] = [h, k, a * h + h0, a * k + k0];
    if (Math.abs(h / k - Math.abs(n)) < 1e-10 || k > 1e5) break;
    x = 1 / (x - a);
  }
  const whole = Math.floor(h / k), top = h - whole * k, sign = n < 0 ? '-' : '';
  if (!top) return `${sign}${whole}`;
  const glyph = { '1/4': '¼', '1/2': '½', '3/4': '¾', '1/3': '⅓', '2/3': '⅔', '1/5': '⅕', '2/5': '⅖', '3/5': '⅗', '4/5': '⅘', '1/6': '⅙', '5/6': '⅚', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' }[`${top}/${k}`] || `${top}/${k}`;
  return sign + (whole ? `${whole} ${glyph}` : glyph);
}
const otherDay = (k) => (k ? { '-1': 'Yesterday, ', 1: 'Tomorrow, ' }[k] || `${Math.abs(k)} days ${k < 0 ? 'earlier' : 'later'}, ` : '');
const clock = (min) => { const m = Math.floor(((round(min, 4) % 1440) + 1440) % 1440), h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

// f: { dp } fixes the decimal places, { exact } shows money in full, { short } writes 3,300,000 as 3.3M ('exact': only when nothing is lost)
// { commas: false } and { symbol: false } leave out the thousands separators and the currency; { codes } writes USD for $
// { cents: false } leaves money unrounded, { zeros: false } drops .00, { compound: false } writes 5.5 ft for 5 ft 6 in
export const format = (v, cx, f = {}) => {
  if (v.t === 'text') return v.s;
  let s = write(v, cx, f);
  const cur = v.t === 'num' && v.u[0]?.[0].cur;
  if (f.symbol === false && cur) s = s.replace(symbolOf(cur, f) || ` ${cur}`, '');
  if (f.commas === false && v.t !== 'date') s = s.replace(/(?<=\d),(?=\d{3})/g, '');
  return fromUS(s, f.region);
};
// The figure alone, in full: 2150 for $2,150.00, 5 for 5%. Dates, times and words stay as they are shown.
export const bare = (r, region) => {
  const v = r.value;
  if (!v || !['num', 'pct', 'mult'].includes(v.t) || v.as || v.lap || v.pace || v.tc) return r.text;
  return String(Number((v.t === 'pct' ? v.n * 100 : v.n).toPrecision(14))).replace('.', fromUS('0.5', region)[1]);
};
// Whether an answer is written as 3.3M: always, never, or ('exact') only when that leaves nothing out.
export function shortens(v, short) {
  if (!short || v?.t !== 'num' || Math.abs(v.n) < 1e5 || Math.abs(v.n) >= 1e15 || v.as || v.raw || v.lap || (v.u.length && !v.u[0][0].cur)) return false;
  if (short !== 'exact') return true;
  const k = 1000 ** Math.min(4, Math.floor(Math.log10(Math.abs(v.n)) / 3));
  return Math.abs(round(v.n / k, 2) * k - v.n) < 1e-4;
}
function write(v, cx, f) {
  if (f.dp !== undefined && v.dp === undefined && (v.t === 'num' || v.t === 'pct') && !v.parts && !v.as && !v.raw && !v.lap) v = { ...v, dp: f.dp };
  if (shortens(v, f.short)) {
    let k = Math.min(4, Math.floor(Math.log10(Math.abs(v.n)) / 3));
    if (Math.abs(round(v.n / 1000 ** k, 2)) >= 1000 && k < 4) k++;
    const cur = v.u[0]?.[0].cur, body = group(Math.abs(v.n) / 1000 ** k, f.dp ?? 0, f.dp ?? 2) + ' kMBT'[k];
    return (v.n < 0 ? '-' : '') + (cur ? symbolOf(cur, f) || '' : '') + body + (cur && !symbolOf(cur, f) ? ' ' + cur : '') + unitName(v.u.slice(cur ? 1 : 0));
  }
  switch (v.t) {
    case 'bool': return String(v.b);
    case 'text': return v.s;
    case 'pct': return (v.dp !== undefined ? plainNumber(v.n * 100, v.dp) : group(Number((v.n * 100).toPrecision(12)) || 0, 0, 2)) + '%';
    case 'mult': return group(v.n, 0, 2) + 'x';
    case 'tod': return v.day ? otherDay(Math.floor(round(v.min, 6) / 1440)) + clock(v.min) : clock(v.min);
    case 'list': return fail();
    case 'date': {
      if (v.clock) return otherDay((midnight(v.ms) - midnight(cx.now)) / DAY) + clock((v.ms - midnight(v.ms)) / 6e4);
      const d = new Date(v.ms), y = d.getUTCFullYear();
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
  if (typeof v.as === 'number') { const r = Math.trunc(Math.abs(v.n)).toString(v.as); return (v.n < 0 ? '-' : '') + ({ 16: '0x', 2: '0b', 8: '0o' }[v.as] || '') + (v.as === 16 ? r.toUpperCase() : r); }
  if (v.tc) return writeTimecode(v);
  if (v.lap) {
    const ms = Math.round(Math.abs(v.n * v.u[0][0].f) * 1000), s = Math.floor(ms / 1000);
    return (v.n < 0 ? '-' : '') + [s / 3600, (s / 60) % 60, s % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':') + (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0').replace(/0+$/, '') : '');
  }
  if (v.pace) { const s = Math.round(v.n * 60); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}${unitName(v.u.slice(1))}`; }
  if (v.parts) return v.parts.map(([n, u]) => `${measured(n)} ${Math.abs(n) === 1 ? u.one : u.many}`).join(' ');
  if (!v.u.length) return plainNumber(v.n, v.dp);
  const endless = v.u.length === 1 && Math.abs(v.n - round(v.n, 6)) > 1e-9;           // a named $2,000 / 3 still reads $666.67
  if (v.u[0][0].cur && v.u[0][1] === 1) return ((f.exact && !endless || f.cents === false) && v.dp === undefined ? money(Number(v.n.toPrecision(14)), v.u[0][0].cur, undefined, 10, f) : money(v.n, v.u[0][0].cur, v.dp, undefined, f)) + unitName(v.u.slice(1));
  if (f.compound !== false && v.dp === undefined && !v.asked && v.u.length === 1 && v.u[0][1] === 1 && [units.lb, units.ft].includes(v.u[0][0]) && !Number.isInteger(round(v.n, 6)) && Math.abs(v.n) < 1e4) return write({ ...v, parts: twoParts(v.n * v.u[0][0].f, v.u[0][0], v.u[0][0] === units.lb ? units.oz : units.in) }, cx, f);      // 13 lb 8 oz, 5 ft 6 in
  if (v.dp === undefined && !v.asked && isTime(v) && units.s.f < v.u[0][0].f && v.n && Math.abs(v.n) < 0.01) return write(num(v.n * v.u[0][0].f, [[units.s, 1]]), cx, f);      // 0.18 seconds, not 0.00005 hours
  const s = v.dp !== undefined ? plainNumber(v.n, v.dp) : measured(v.n), u = unitName(v.u, v.n);
  return s + (/^[/°′″]/.test(u) ? '' : ' ') + u;
}

/* ---------- a sheet: statements top to bottom ---------- */
// A half-typed line: "5 +", "today to" and "2 × (3 +" keep the answer of the part that is finished.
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
  custom = new Map(opts.units);
  measures = systems[opts.system] || null;
  holidaysOff = opts.holidaysOff !== false;
  home = opts.dollar || 'USD';
  yen = opts.yen || 'JPY';
  spans = opts.spans || 'auto';
  dayHours = opts.dayHours > 0 && opts.dayHours <= 24 ? opts.dayHours : 8;
  units.workhour.f = units.workday.f / dayHours;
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
