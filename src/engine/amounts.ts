import { units, findUnit as builtIn, currencyAt, symbols, type Dim, type Term, type Unit } from '../units.ts';
import { measures, custom, home, yen, dayHours, type Cx, type Format } from './context.ts';
import { addMonths, CALENDAR } from './dates.ts';
import { fail, lookup, DAY, num, isMoney, type Num, type Value } from './values.ts';

// The measures of the chosen system in place of the US ones.
export function local(us: Term[]): Term[];
export function local(us: Term[] | undefined): Term[] | undefined;
export function local(us: Term[] | undefined) {
  return us && measures ? us.map(([u, p]): Term => [measures!.get(u) || u, p]) : us;
}
export const findUnit = (w: string): Term[] | undefined =>
  custom.get(w.toLowerCase()) || (/^(?:dollar|buck)s?$/i.test(w) ? [[units[home], 1]] : local(builtIn(w)));
export const moneyAt = (s: string) => {
  const c = currencyAt(s);
  return c && s[0] === '$' ? { ...c, unit: units[home] } : c && s[0] === '¥' ? { ...c, unit: units[yen] } : c;
};
export const symbolOf = (code: string, f?: Format) =>
  f?.codes ? undefined : code === home ? '$' : code === 'USD' ? 'US$' : code === yen ? '¥' : code === 'JPY' ? undefined : symbols[code];
export const plural = (w: string) => (/[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : /(s|x|z|ch|sh)$/i.test(w) ? w + 'es' : w + 's');
export function defineUnit(name: string, v: Value | null, cx: Cx) {
  // v is what one of them is worth; none for a new kind of unit
  if (v && (v.t !== 'num' || !v.u.length || !(v.n > 0) || v.u.some(([u]) => u.off !== undefined)))
    fail(`give ${name} a size with a unit, such as 10 lb`);
  const u = {
    id: name,
    one: name,
    many: plural(name),
    dim: v ? dims(v.u) : { ['unit ' + name.toLowerCase()]: 1 },
    f: v ? v.n * total(v.u, cx) : 1,
  };
  for (const n of [u.one, u.many]) custom.set(n.toLowerCase(), [[u, 1]]);
}
const factor = (u: Unit, cx: Cx) => {
  if (!u.cur || u.cur === 'USD') return u.f ?? 1;
  const r = cx.rates?.[u.cur];
  return r ? 1 / r : fail(`no exchange rate for ${u.cur}`);
};
// Against hours and minutes a workday is 8 hours unless set otherwise; against weeks and months it is a fifth of a week.
const hourly = (...us: Unit[]) => us.some((u) => u.time && u.f < DAY / 1000 && u.id !== 'workhour');
const sized = (u: Unit, cx: Cx, byHour?: boolean) =>
  byHour && u.id === 'workday' ? dayHours * 3600 : byHour && u.id === 'workhour' ? 3600 : factor(u, cx);
const ratio = (a: Unit, b: Unit, cx: Cx) => {
  const h = hourly(a, b);
  return a === b ? 1 : sized(a, cx, h) / sized(b, cx, h);
};
// Money over time goes by the usual books: 12 months, 52 weeks or 365 days to a year, and pay by the hour is for 40 of them a week.
const PERIODS: Record<string, number> = {
  decade: 0.1,
  year: 1,
  quarter: 4,
  month: 12,
  fortnight: 26,
  week: 52,
  workday: 260,
  day: 365,
  night: 365,
};
const payRatio = (a: Unit, b: Unit) => {
  // how many b in one a; null for the plain length of time
  const hours = (u: Unit) => lookup({ h: 1, workhour: 1, min: 60, s: 3600 }, u.id),
    short = (u: Unit) => ['day', 'night', 'week', 'fortnight'].includes(u.id);
  if (short(a) && short(b)) return null;
  const every = (u: Unit, other: Unit) =>
    PERIODS[u.id] ??
    (hours(u) && (['day', 'night', 'workday'].includes(other.id) ? PERIODS[other.id] * dayHours : 260 * dayHours) * hours(u)!);
  if (hours(a) && hours(b)) return null;
  const x = every(a, b),
    y = every(b, a);
  return x && y ? y / x : null;
};
const moneyRate = (us: Term[]) => us.length === 2 && !!us[0][0].cur && us[0][1] === 1 && !!us[1][0].time && us[1][1] === -1;
export const dims = (us: Term[]) => {
  const d: Dim = {};
  for (const [u, p] of us) for (const k in u.dim) d[k] = (d[k] || 0) + u.dim[k] * p;
  for (const k in d) if (!d[k]) delete d[k];
  return d;
};
export const key = (d: Dim) =>
  Object.keys(d)
    .sort()
    .map((k) => k + d[k])
    .join();
export const sameDim = (a: Term[], b: Term[]) => key(dims(a)) === key(dims(b));
const same = (a: Term[], b: Term[]) => a.length === b.length && a.every(([u, p]) => b.some(([v, q]) => u === v && p === q));
export const total = (us: Term[], cx: Cx, byHour?: boolean) => us.reduce((f, [u, p]) => f * sized(u, cx, byHour) ** p, 1);
export const DENSITY: Record<string, number> = {
  water: 1,
  milk: 1.03,
  cream: 1,
  butter: 0.959,
  'olive oil': 0.913,
  oil: 0.92,
  honey: 1.42,
  nutella: 1.259,
  flour: 0.53,
  sugar: 0.85,
  'brown sugar': 0.93,
  'powdered sugar': 0.56,
  rice: 0.85,
  salt: 1.2,
  oats: 0.41,
  cocoa: 0.42,
  'peanut butter': 1.09,
  'almond flour': 0.41,
  'coconut flour': 0.47,
  'whole wheat flour': 0.48,
  'bread flour': 0.51,
  cornstarch: 0.54,
  cornmeal: 0.66,
  'baking powder': 0.97,
  'baking soda': 0.93,
  breadcrumbs: 0.46,
  'maple syrup': 1.33,
  'corn syrup': 1.39,
  molasses: 1.42,
  yogurt: 1.03,
  'sour cream': 1.02,
  'cream cheese': 0.98,
  parmesan: 0.42,
  mayonnaise: 0.93,
  ketchup: 1.15,
  vinegar: 1.01,
  'lemon juice': 1.03,
  'coconut oil': 0.92,
  'coconut milk': 0.96,
  'chocolate chips': 0.72,
  almonds: 0.6,
  walnuts: 0.49,
  raisins: 0.61,
  gasoline: 0.745,
};
export const LIQUID = /^(water|milk|cream|oil|olive oil|vinegar|lemon juice|coconut milk)$/;
export const foodIn = (s: string) =>
  Object.keys(DENSITY)
    .sort((x, y) => y.length - x.length)
    .find((f) => new RegExp(`\\b${f}\\b`, 'i').test(s));

export function convert(v: Value, us: Term[], cx: Cx) {
  if (v.t === 'pct') v = num(v.n);
  if (v.t !== 'num') fail();
  // Between two dates, months and years are counted on the calendar: January 1 to October 1 is 9 months.
  const each = us.length === 1 && us[0][1] === 1 && CALENDAR[us[0][0].id];
  if (v.span && each) {
    const [x, y] = v.span;
    let k = 0;
    while (addMonths(x, k + 1) <= y) k++;
    const from = addMonths(x, k);
    return num((k + (y - from) / (addMonths(x, k + 1) - from)) / each, us);
  }
  // turns and cycles: 1000 rpm in Hz
  const turning = (list: Term[]) => list.length === 2 && list[0][0].id === 'rev' && list[1][1] === -1 && list[1][0].time,
    cycling = (list: Term[]) => list.length === 1 && /Hz$/.test(list[0][0].id);
  if ((turning(v.u) && cycling(us)) || (cycling(v.u) && turning(us)))
    return num(((v.n * total(v.u, cx)) / total(us, cx)) * (cycling(us) ? 1 / units.rev.f : units.rev.f), us);
  if (v.radians && key(dims(us)) === 'R1') return convert(num(v.n, [[units.rad, 1]]), us, cx);
  if (!v.u.length && v.loose) fail(); // "3 crates in kg": the 3 is not a bare number
  if (!v.u.length) return num(v.cancelled && !key(dims(us)) ? v.n / total(us, cx) : v.n, us); // 6 hours / 3 days as hour/day
  if (same(v.u, us)) return num(v.n, us);
  if (!sameDim(v.u, us)) {
    // "€100 in pounds", "20 pounds in dollars": the pounds are sterling
    const sterling = (list: Term[]) => list.map(([u, p]): Term => [u === units.lb ? units.GBP : u, p]);
    if (isMoney(v) && us[0][0] === units.lb) return convert(v, sterling(us), cx);
    if (us.length === 1 && us[0][0].cur && v.u.length === 1 && v.u[0][0] === units.lb) return convert(num(v.n, sterling(v.u)), us, cx);
    // cooking: mass <-> volume through a named ingredient
    const d = cx.density,
      a = key(dims(v.u)),
      b = key(dims(us));
    if (d && a === 'M1' && b === 'L3') return num((v.n * total(v.u, cx)) / (d * 1000) / total(us, cx), us);
    if (d && a === 'L3' && b === 'M1') return num((v.n * total(v.u, cx) * d * 1000) / total(us, cx), us);
    // ounces of something poured: 12 oz in ml
    const poured = (list: Term[]) => list.map(([u, p]): Term => [u === units.oz ? findUnit('fl oz')![0][0] : u, p]);
    if (!d && a === 'M1' && b === 'L3' && v.u[0][0] === units.oz) return convert(num(v.n, poured(v.u)), us, cx);
    if (!d && a === 'L3' && b === 'M1' && us[0][0] === units.oz) return convert(v, poured(us), cx);
    // astronomy: an hour of right ascension is 15 degrees
    const sky = (15 * units['°'].f) / 3600;
    const hertz = (us: Term[]) => us.some(([u]) => /Hz$/.test(u.id));
    if (v.n && ((a === 'T1' && hertz(us)) || (b === 'T1' && hertz(v.u)))) return num(1 / (v.n * total(v.u, cx)) / total(us, cx), us);
    if (a === 'T1' && b === 'R1') return num((v.n * total(v.u, cx) * sky) / total(us, cx), us);
    if (a === 'R1' && b === 'T1') return num((v.n * total(v.u, cx)) / sky / total(us, cx), us);
    // one rate is the other upside down: mpg and L/100km, km/h and min/km
    const rate = (us: Term[]) => us.some(([, p]) => p < 0) && us.some(([, p]) => p > 0);
    if (
      v.n &&
      rate(v.u) &&
      rate(us) &&
      sameDim(
        v.u,
        us.map(([u, p]) => [u, -p]),
      )
    )
      return num(1 / (v.n * total(v.u, cx)) / total(us, cx), us);
    fail(`can't convert ${unitName(v.u)} to ${unitName(us)}`);
  }
  const from = v.u[0][0],
    to = us.length === 1 ? us[0][0] : null;
  if (to?.off !== undefined && from.off !== undefined) {
    return num((v.n * from.f + from.off - to.off) / to.f, us);
  }
  const pay = moneyRate(v.u) && moneyRate(us) && v.u[1][0] !== us[1][0] && payRatio(us[1][0], v.u[1][0]);
  if (pay) return num(((v.n * factor(v.u[0][0], cx)) / factor(us[0][0], cx)) * pay, us);
  const h = hourly(...v.u.map(([u]) => u), ...us.map(([u]) => u));
  return num((v.n * total(v.u, cx, h)) / total(us, cx, h), us);
}

// hours/day: one unit over another of its own kind, which stays as written instead of cancelling
const share = (us: Term[]) => us.length === 2 && us[0][1] * us[1][1] === -1 && key(us[0][0].dim) === key(us[1][0].dim);
export function combine(a: Num, b: Num, sign: number, cx: Cx): Num {
  if (sign > 0 && a.u.some(([u, p]) => u.cur && p > 0) && b.u.some(([u, p]) => u.cur && p > 0)) fail("can't multiply money by money");
  const hz = (v: Num) => v.u.length === 1 && v.u[0][1] === 1 && /Hz$/.test(v.u[0][0].id),
    data = (v: Num) => v.u.length === 1 && v.u[0][0].dim.B;
  if (sign > 0 && hz(a) && data(b)) [a, b] = [b, a];
  if (sign > 0 && data(a) && hz(b)) return num(a.n * b.n * b.u[0][0].f, [...a.u, [units.s, -1]]); // 44.1 kHz × 16 bits
  if (sign < 0 && b.lap && a.u.length === 1 && a.u[0][1] === 1 && ['mi', 'km'].includes(a.u[0][0].id)) b = num(b.n / 3600, [[units.h, 1]]); // 26.2 miles / 2:45:30
  if (sign < 0 && a.lap && b.u.length === 1 && b.u[0][1] === 1 && ['mi', 'km'].includes(b.u[0][0].id))
    return num(
      a.n / 60 / b.n,
      [
        [units.min, 1],
        [b.u[0][0], -1],
      ],
      { pace: true },
    );
  let n = sign > 0 ? a.n * b.n : a.n / b.n;
  if (!b.u.length && (a.u.length || !a.cancelled) && !b.cancelled) return num(n, a.u);
  const out = a.u.map(([u, p]): Term => [u, p]);
  const own = [...out],
    shared = share(b.u);
  for (const [u, p0] of [...b.u].sort(([x], [y]) => +own.some(([v]) => v === y) - +own.some(([v]) => v === x))) {
    const p = p0 * sign;
    // Meet the same unit first, then one it cancels: 5 hours/day × 30 days is hours, not days.
    const alike = own.filter(([v, q]) => q && key(v.dim) === key(u.dim));
    const hit = alike.find(([v]) => v === u) || (shared && p0 < 0 && sign > 0 ? null : alike.find(([, q]) => q * p < 0) || alike[0]);
    if (hit) {
      const spent =
        u !== hit[0] &&
        u.time &&
        hit[0].time &&
        Math.min(u.f, hit[0].f) >= DAY / 1000 &&
        [a, b].some((v) => moneyRate(v.u)) &&
        payRatio(u, hit[0]);
      n *= (spent || ratio(u, hit[0], cx)) ** p;
      hit[1] += p;
    } else out.push([u, p]);
  }
  let us = out.filter(([, p]) => p).sort(([u], [v]) => +!!v.cur - +!!u.cur); // $24/month, not 24 $/month
  const money = us.filter(([u]) => u.cur),
    rest = us.filter(([u]) => !u.cur);
  if (money.length === 1 && rest.length > 1 && key(dims(rest)) === 'T-1') {
    n *= total(rest, cx) * 3600;
    us = [...money, [units.h, -1]];
  } // $0.12/kWh × 1500 W is an hourly cost
  if (!money.length && rest.length > 1 && key(dims(rest)) === 'T1') {
    n *= total(rest, cx) / 3600;
    us = [[units.h, 1]];
  } // 50 kWh / 7 kW
  if (rest.length > 1 && !key(dims(rest)) && !share(rest)) {
    n *= total(rest, cx);
    us = money;
  }
  if (us.filter(([, p]) => p > 0).length > 1)
    for (const lo of us.filter(([, p]) => p === -1)) {
      // 100 W × 5 hours/day
      const hi = us.find(([u, p]) => p === 1 && key(u.dim) === key(lo[0].dim));
      if (hi) {
        n *= ratio(hi[0], lo[0], cx);
        us = us.filter((x) => x !== hi && x !== lo);
      }
    }
  const has = (d: Dim) => us.some(([u, p]) => p === 1 && key(u.dim) === key(d));
  const made =
    (us.length < 2 && us[0]?.[1] === 1) || us.some(([u]) => u.cur)
      ? null
      : us.length === 2 && has(units.N.dim) && has({ L: 1 })
        ? units['N⋅m']
        : us.some(([u]) => u.dim.I) &&
          [units.W, units.V, units.A, units.Ω, units.Ah, units.Wh, units.h].find((u) => key(u.dim) === key(dims(us)));
  // kg × m/s² is newtons, joules per second is watts
  const plainly =
    !made &&
    us.length > 1 &&
    !us.some(([u]) => u.cur) &&
    (us.some(([u, p]) => u.id === 'kg' && p === 1) && key(dims(us)) === key(units.N.dim)
      ? units.N
      : us.length === 2 && us[0][0].id.endsWith('J') && us[1][0].id === 's' && us[1][1] === -1
        ? units.W
        : null);
  if (plainly) {
    n *= total(us, cx) / plainly.f;
    us = [[plainly, 1]];
  }
  if (made) {
    n *= total(us, cx) / made.f;
    us = [[made, 1]];
  } // volts × amps = watts
  if (us.length > 1) {
    if (us[0][0].cur && us.every(([, p]) => p > 0))
      us = [us[0]]; // $30 × 4 days
    else if (us[1][0].cur && us.length === 2 && us[0][1] === 1 && us[1][1] === 1) us = [us[1]];
    else if (key(dims(us)) === key(units.kWh.dim)) {
      n *= total(us, cx) / units.kWh.f;
      us = [[units.kWh, 1]];
    } else if (us.filter(([, p]) => p > 0).length > 1) fail(`can't multiply ${unitName(a.u)} by ${unitName(b.u)}`);
  }
  const cancelled = !us.length && !!(a.u.length || b.u.length || a.cancelled || b.cancelled);
  return num(n, us, cancelled ? { cancelled } : undefined);
}
const UNIT_WORDS = /^(?:°?[\p{L}µ]+\d?(?:-(?:foot|feet|years?))?(?:\s[\p{L}]+){0,2}|[°'"℃℉])/u;
export function unitAt(s: string) {
  const m = UNIT_WORDS.exec(s);
  if (!m) return null;
  for (let w = m[0]; w; w = w.includes(' ') ? w.slice(0, w.lastIndexOf(' ')) : '') {
    const us = findUnit(w);
    if (us) {
      const p = /^\s?\^\s?([23])(?!\d)/.exec(s.slice(w.length));
      return p && us.length === 1 ? { us: [[us[0][0], us[0][1] * +p[1]]] as Term[], len: w.length + p[0].length } : { us, len: w.length };
    }
  }
  return null;
}
// A full unit expression such as "km", "€/month" or "/ year"; null if anything is left over.
export function unitExpr(s: string): Term[] | null {
  s = s.trim().replace(/^(?:a|an|the)\s/i, '');
  const out: Term[] = [];
  let p = 1;
  while (s) {
    if (s[0] === '/') {
      if (p < 0) return null;
      p = -1;
      s = s
        .slice(1)
        .trim()
        .replace(/^(?:a|an)\s/i, '');
      continue;
    }
    const c = moneyAt(s),
      u = c ? { us: [[c.unit, 1]] as Term[], len: c.len } : unitAt(s);
    if (!u) return null;
    out.push(...u.us.map(([x, q]): Term => [x, q * p]));
    s = s.slice(u.len).trim();
    if (s && s[0] !== '/') return null;
  }
  return out.length ? out : null;
}

export const ROUGHLY: Record<string, number> = {
  dollar: 1,
  euro: 1,
  pound: 1,
  cent: 0.01,
  half: 0.5,
  quarter: 0.25,
  tenth: 0.1,
  hundredth: 0.01,
};
export const SCALE: Record<string, number> = {
  MM: 1e6,
  k: 1e3,
  K: 1e3,
  m: 1e6,
  mn: 1e6,
  b: 1e9,
  t: 1e12,
  tn: 1e12,
  M: 1e6,
  B: 1e9,
  G: 1e9,
  bn: 1e9,
  T: 1e12,
  thousand: 1e3,
  mil: 1e6,
  million: 1e6,
  billion: 1e9,
  trillion: 1e12,
  hundred: 100,
};
export const unitName = (us: Term[], n = 2) => {
  const top = us.filter(([, p]) => p > 0),
    low = us.filter(([, p]) => p < 0);
  if (us.length === 2 && top[0]?.[0].id === 'frame' && low[0]?.[0].id === 's' && low[0][1] === -1) return 'fps';
  const name = ([u, p]: Term, many: boolean) =>
    (u.cur ? u.cur : many ? u.many : u.one) + (lookup({ 2: '²', 3: '³' }, String(Math.abs(p))) || '');
  if (
    top.length === 1 &&
    low.length === 1 &&
    top[0][1] === 1 &&
    low[0][1] === -1 &&
    top[0][0].dim?.L === 1 &&
    ['h', 's'].includes(low[0][0].id)
  )
    return top[0][0].id === 'mi' && low[0][0].id === 'h' ? 'mph' : `${name(top[0], n !== 1)}/${low[0][0].id}`; // 60 km/h
  return top.map((x) => name(x, n !== 1)).join(' ') + low.map((x) => '/' + name(x, false)).join('');
};
