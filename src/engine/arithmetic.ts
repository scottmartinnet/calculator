import { units, type Term } from '../units.ts';
import { convert, sameDim, unitName, combine } from './amounts.ts';
import { between, shift, inOrder, spanParts, mixed } from './dates.ts';
import { isFrames, timecode } from './timecodes.ts';
import {
  isPlain,
  fail,
  DAY,
  num,
  isTime,
  pct,
  mult,
  isMoney,
  isRate,
  round,
  bool,
  type Num,
  type Value,
  type Mult,
  type Pct,
  type TimeOfDay,
} from './values.ts';
import type { Cx } from './context.ts';

export function plus(a: Value, b: Value, sign: number, cx: Cx): Value {
  const tc = a.tc || b.tc;
  if (tc && a.t === 'num' && b.t === 'num') {
    const sec = (v: Num) =>
      isFrames(v) ? v.n / tc : isPlain(v) ? fail('needs a unit, such as frames or seconds') : convert(v, [[units.s, 1]], cx).n;
    return timecode(sec(a) + sign * sec(b), tc);
  }
  if (a.tc && a.t === 'num' && b.t === 'pct') return timecode(a.n * (1 + sign * b.n), a.tc);
  if (b.t === 'date' && a.t === 'date' && sign < 0 && a.yearless && b.yearless && a.ms - b.ms > 183 * DAY)
    return between(a, shift(b, num(1, [[units.year, 1]]), 1)); // Dec 28 - Jan 3 runs into the next year
  if (b.t === 'date' && a.t === 'date') {
    if (sign > 0) fail("can't add two dates");
    return a.yearless && !b.yearless ? between(...inOrder(b, a)) : between(b, a);
  }
  if (a.t === 'date' && isPlain(b)) b = num(b.n, [[a.time ? units.h : units.day, 1]]); // August 5 + 5
  if (a.t === 'tod' && isPlain(b)) b = num(b.n, [[units.h, 1]]);
  if (a.t === 'date' && isTime(b)) return shift(a, b, sign);
  if (b.t === 'date' && isTime(a) && sign > 0) return shift(b, a, 1);
  if (a.t === 'tod' && b.t === 'tod') {
    // 9am - 5pm and 10pm - 6am are stretches of time; 10:45 - 9:30 takes one time from another. The shorter of the two is meant.
    if (sign < 0) {
      const back = a.min - b.min;
      return back > 0 && back < 720 ? clockSpan(b, a) : clockSpan(a, b);
    }
    if (!a.plain && b.plain) return { t: 'tod', min: a.min + b.min, day: true }; // 3:45 pm + 2:30
    if (!a.plain || !b.plain) fail("can't add two clock times");
    return num((a.min + b.min) / 60, [[units.h, 1]], { parts: spanParts((a.min + b.min) * 60) }); // 0:45 + 1:30
  }
  if (a.t === 'num' && isTime(a) && a.parts && b.t === 'tod' && b.plain)
    return plus(a, num(b.min / 60, [[units.h, 1]], { parts: spanParts(b.min * 60) }), sign, cx); // 8:15 + 7:45 + 8:00
  if (isTime(a) && b.t === 'tod' && sign > 0)
    return b.plain ? plus(a, num(b.min / 60, [[units.h, 1]], { parts: spanParts(b.min * 60) }), 1, cx) : plus(b, a, 1, cx); // 3 hours + 9:30 am
  if (a.t === 'pct' && b.t === 'num' && b.u.length && sign > 0) return plus(b, a, 1, cx); // 20% + $50
  if (a.t === 'tod' && isTime(b)) return { t: 'tod', min: a.min + (sign * b.n * b.u[0][0].f) / 60, day: true };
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
  if (isTime(a) && isTime(b) && (a.parts || b.parts || a.u[0][0] !== b.u[0][0]) && !a.lap && !b.lap) {
    // 1h20m + 45m, 2 days + 5 hours
    const n = a.n + sign * convert(b, a.u, cx).n,
      parts = mixed(n, a.u[0][0], b.u[0][0]);
    if (parts) return num(n, a.u, { parts });
  }
  const target = isMoney(a) || isRate(a) ? b.u : a.u;
  if (a.lap || b.lap) return num(convert(a, a.u, cx).n + sign * convert(b, a.u, cx).n, a.u, { lap: true });
  return num(convert(a, target, cx).n + sign * convert(b, target, cx).n, target);
}
export function clockSpan(a: TimeOfDay, b: TimeOfDay) {
  const m = (((b.min - a.min) % 1440) + 1440) % 1440;
  return num(m / 60, [[units.h, 1]], { parts: spanParts(m * 60) });
}
export function times(a: Value, b: Value, sign: number, cx: Cx): Value {
  if (a.tc || b.tc) {
    const r = times({ ...a, tc: undefined }, { ...b, tc: undefined }, sign, cx);
    return isTime(r) ? { ...r, tc: a.tc || b.tc } : r;
  }
  if (sign < 0 && 'n' in b && b.n === 0) fail("can't divide by zero");
  const soft = (v: Value): v is Pct | Mult => v.t === 'pct' || v.t === 'mult';
  if (soft(a) && soft(b))
    return a.t === 'pct' && b.t === 'pct' && sign < 0 ? num(a.n / b.n) : { t: a.t, n: sign > 0 ? a.n * b.n : a.n / b.n };
  if (soft(b) && a.t === 'num') return num(sign > 0 ? a.n * b.n : a.n / b.n, a.u);
  if (a.t === 'pct' && isPlain(b) && sign < 0) return pct(a.n / b.n);
  if (a.t === 'num' && a.lap && isPlain(b)) return num(sign > 0 ? a.n * b.n : a.n / b.n, a.u, { lap: true });
  if (isTime(a) && isPlain(b) && (['h', 'min'].includes(a.u[0][0].id) || (sign < 0 && ['week', 'day'].includes(a.u[0][0].id)))) {
    // 25 min / 12 is 2 min 5 s
    const n = sign > 0 ? a.n * b.n : a.n / b.n;
    return num(n, a.u, a.parts || !Number.isInteger(round(n, 9)) ? { parts: mixed(n, a.u[0][0]) } : undefined);
  }
  if (sign > 0 && isTime(a) && isTime(b)) {
    const small = a.u[0][0].f < b.u[0][0].f ? a : b;
    return num(a.n * b.n, small.u);
  } // 5 days × 8 hours is 40 hours
  if (soft(a) && b.t === 'num') return combine(num(a.n), b, sign, cx);
  if (a.t !== 'num' || b.t !== 'num') fail();
  if (sign < 0 && isTime(b) && isMoney({ ...a, u: a.u.slice(0, 1) }) && a.u.length === 2 && a.u[1][1] === -1 && a.u[1][0].time)
    return num(a.n / b.n, [a.u[0], [b.u[0][0], -1]]); // $500/month / 30 days
  return combine(a, b, sign, cx);
}
export function power(a: Value, b: Value): Num {
  if (!('n' in a) || !isPlain(b)) fail();
  const u = (a.u || []).map(([x, p]): Term => [x, p * b.n]);
  if (u.length > 1 || (u[0] && ![1, 2, 3].includes(u[0][1]))) fail();
  return num(a.n ** b.n, u);
}
export function compare(op: string, a: Value, b: Value, cx: Cx) {
  let x: number, y: number;
  if (a.t === 'bool' || b.t === 'bool') {
    x = a.t === 'bool' ? +a.b : NaN;
    y = b.t === 'bool' ? +b.b : NaN;
  } else if (a.t === 'date' && b.t === 'date') {
    x = a.ms;
    y = b.ms;
  } else if (a.t === 'tod' && b.t === 'tod') {
    x = a.min;
    y = b.min;
  } else if ('n' in a && 'n' in b) {
    x = a.n;
    y = a.u?.length && b.u?.length ? convert(b, a.u, cx).n : b.n;
  } else fail();
  const eq = x === y || Math.abs(x - y) <= 1e-12 * Math.max(Math.abs(x), Math.abs(y));
  return bool({ '==': eq, '!=': !eq, '>': x > y && !eq, '<': x < y && !eq, '>=': x > y || eq, '<=': x < y || eq }[op]!);
}
