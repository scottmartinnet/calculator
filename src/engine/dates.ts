/* ---------- dates ---------- */
import { isPublicHoliday } from '../holidays.ts';
import { units, type Unit } from '../units.ts';
import { holidaysOff, spans } from './context.ts';
import { date, DAY, isTime, fail, num, round, type DateValue, type Num, type Part, type Value } from './values.ts';

export const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
export const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// Units that are counted on the calendar, in months.
export const CALENDAR: Record<string, number | undefined> = { month: 1, quarter: 3, year: 12, decade: 120, century: 1200 };
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const MON =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
export const monthIndex = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const ymd = (y: number, m: number, d: number) => (m >= 0 && m < 12 && d >= 1 && d <= lastDay(y, m) ? date(Date.UTC(y, m, d)) : null);
export const midnight = (ms: number) => Math.floor(ms / DAY) * DAY;
const isWork = (ms: number) => {
  const d = new Date(ms).getUTCDay();
  return d > 0 && d < 6 && !(holidaysOff && isPublicHoliday(ms));
};

export function addMonths(ms: number, k: number) {
  const d = new Date(ms),
    t = d.getUTCFullYear() * 12 + d.getUTCMonth() + k;
  const y = Math.floor(t / 12),
    m = t - y * 12;
  return Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay(y, m))) + (ms - midnight(ms));
}
export function shift(d: DateValue, dur: Value, sign: number): DateValue {
  const lengths = dur.parts || (isTime(dur) ? [[dur.n, dur.u[0][0]] as Part] : fail());
  let { ms, time } = d;
  for (const [n0, u] of lengths) {
    const n = n0 * sign,
      whole = Number.isInteger(n);
    const months = CALENDAR[u.id];
    if (months && Number.isInteger(n * months)) ms = addMonths(ms, n * months);
    else if (u.id === 'workday' && whole) {
      for (let k = Math.abs(n); k > 0;) {
        ms += Math.sign(n) * DAY;
        if (isWork(ms)) k--;
      }
    } else {
      ms += n * (u.id === 'workhour' ? 3600 : u.f) * 1000;
      if (u.f < DAY / 1000) time = true;
    }
  }
  const monthly = d.monthly && !time && lengths.every(([, u]) => /^(month|quarter|year|decade|century)$/.test(u.id));
  return { ...date(time ? ms : midnight(ms + 1), time), ...(monthly && { monthly }) };
}
// A date written without a year means the nearest one that puts a before b: "today to Jan 15" in December is next January.
export function inOrder(a: DateValue, b: DateValue): [DateValue, DateValue] {
  const move = (d: DateValue, k: number): DateValue => ({
    ...d,
    ms: d.holiday ? (d.holiday(new Date(d.ms).getUTCFullYear() + k) ?? 0) + (d.ms - midnight(d.ms)) : addMonths(d.ms, 12 * k),
  });
  const day = !a.time || !b.time,
    late = () => (day ? midnight(a.ms) > midnight(b.ms) : a.ms > b.ms);
  while (b.yearless && late()) b = move(b, 1);
  while (a.yearless && late()) a = move(a, -1);
  return [a, b];
}
export function between(a: DateValue, b: DateValue): Num {
  let [x, y] = a.ms <= b.ms ? [a.ms, b.ms] : [b.ms, a.ms];
  if (!a.time || !b.time) {
    x = midnight(x);
    y = midnight(y);
  }
  let months = 0;
  if (!['days', 'weeks'].includes(spans)) while (addMonths(x, months + 1) <= y) months++;
  let left = (y - addMonths(x, months)) / 1000;
  const parts: Part[] = [];
  const push = (n: number, id: string) => n && parts.push([n, units[id]]);
  if (spans === 'months') push(months, 'month');
  else {
    push(Math.floor(months / 12), 'year');
    push(months % 12, 'month');
  }
  for (const id of [...(['auto', 'weeks'].includes(spans) ? ['week'] : []), 'day', 'h', 'min', 's']) {
    const n = Math.floor(left / units[id].f + 1e-9);
    push(n, id);
    left -= n * units[id].f;
  }
  return num((y - x) / DAY, [[units.day, 1]], { parts: parts.length ? parts : undefined, span: [x, y] });
}
export const workdays = (x: number, y: number) => {
  let n = 0;
  for (let t = midnight(x); t < midnight(y); t += DAY) if (isWork(t)) n++;
  return n;
};
export const weekNumber = (ms: number) => {
  const d = new Date(midnight(ms));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((+d - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
};
// 3.75 hours as 3 hours 45 minutes, in units no larger than the ones given.
export function mixed(n: number, ...us: Unit[]): Part[] | undefined {
  const ids = ['week', 'day', 'h', 'min', 's'],
    at = us.map((u) => ids.indexOf(u.id));
  if (!n) return;
  if (us.every((u) => ['year', 'month'].includes(u.id))) {
    const m = round((Math.abs(n) * us[0].f) / units.month.f, 6),
      y = Math.floor(m / 12);
    if (!Number.isInteger(m)) return;
    return signed(
      (
        [
          [y, units.year],
          [m % 12, units.month],
        ] as Part[]
      ).filter(([k]) => k),
      n,
    );
  }
  if (at.includes(-1)) return;
  return signed(spanParts(Math.abs(n) * us[0].f, ids.slice(Math.min(...at, 2))), n);
}
const signed = (parts: Part[] | undefined, n: number): Part[] | undefined =>
  parts?.length ? parts.map(([k, u], i) => [n < 0 && !i ? -k : k, u]) : undefined;
export function spanParts(sec: number, ids = ['week', 'day', 'h', 'min', 's']): Part[] {
  const parts: Part[] = [];
  ids.forEach((id, k) => {
    const f = units[id].f,
      end = k === ids.length - 1;
    const n = end ? round(sec / f, 2) : Math.floor(sec / f + 1e-9);
    if (n) parts.push([n, units[id]]);
    sec -= n * f;
  });
  return parts.length ? parts : [[0, units[ids.at(-1)!]]];
}
export function twoParts(amount: number, big: Unit, small: Unit): Part[] {
  let n = Math.floor(Math.abs(amount) / big.f + 1e-9),
    rest = round((Math.abs(amount) - n * big.f) / small.f, 2);
  if (rest >= round(big.f / small.f, 2)) {
    n++;
    rest = 0;
  }
  const parts = (
    [
      [n, big],
      [rest, small],
    ] as Part[]
  )
    .filter(([x]) => x)
    .map(([x, u]): Part => [amount < 0 ? -x : x, u]);
  return parts.length ? parts : [[0, small]];
}
