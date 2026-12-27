// Between an instant and the local clock on that day, whose offset can differ from today's.
import { units, type Term } from '../units.ts';
import { zoneOffset, findZone } from '../zones.ts';
import { convert, findUnit, key, unitExpr, dims, total, SCALE, ROUGHLY, sameDim } from './amounts.ts';
import { dayHours, type Cx } from './context.ts';
import { cap, MONTHS, DAYS, twoParts, workdays, midnight, spanParts } from './dates.ts';
import { HOLD } from './placeholders.ts';
import { frameRate, isFrames, timecode } from './timecodes.ts';
import { fail, CalcError, text, isMoney, num, round, isTime, need, date, isPlain, pct, mult, type Value } from './values.ts';
import { minor } from './write.ts';
import type { Ev } from './rules.ts';

const wallOf = (utc: number, cx: Cx) => utc + zoneOffset(cx.zone, utc) * 6e4;
const utcOf = (wall: number, cx: Cx) => wall - zoneOffset(cx.zone, wall - zoneOffset(cx.zone, wall) * 6e4) * 6e4;
export const zoneOf = (name: string, cx: Cx) =>
  /^(here|local)( time)?$/i.test(name.trim()) ? cx.zone : findZone(name.replace(/ time$/i, ''));
export const atZone = (name: string, cx: Cx) => {
  const z = zoneOf(name, cx);
  return z ? cx.utc + zoneOffset(z, cx.utc) * 6e4 : fail();
};

// EEEE, MMM d, yyyy
function byPattern(ms: number, p: string) {
  const d = new Date(ms),
    h = d.getUTCHours(),
    pad = (n: number, k: number) => String(n).padStart(k, '0');
  return p.replace(/([a-z])\1*/gi, (r, c) => {
    const k = r.length;
    switch (c) {
      case 'y':
        return k === 2 ? pad(d.getUTCFullYear() % 100, 2) : pad(d.getUTCFullYear(), k);
      case 'M':
        return k > 2 ? cap(MONTHS[d.getUTCMonth()]).slice(0, k === 3 ? 3 : 99) : pad(d.getUTCMonth() + 1, k);
      case 'd':
        return pad(d.getUTCDate(), k);
      case 'E':
        return cap(DAYS[d.getUTCDay()]).slice(0, k < 4 ? 3 : 99);
      case 'H':
        return pad(h, k);
      case 'h':
        return pad(h % 12 || 12, k);
      case 'm':
        return pad(d.getUTCMinutes(), k);
      case 's':
        return pad(d.getUTCSeconds(), k);
      default:
        return h < 12 ? 'am' : 'pm';
    }
  });
}
export function toTarget(a: string, w: string, cx: Cx, ev: Ev): Value | null {
  if (/^(?:(?:y+|M+|d+|E+|H+|h+|m+|s+|a)(?:[ ,./:-]+|$|(?=[yMdHms])))+$/.test(w.trim()) && !/^(?:a|days)$/.test(w.trim())) {
    let v = null;
    try {
      v = ev(a);
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
    }
    if (v?.t === 'date') return text(byPattern(v.ms, w.trim()));
  }
  if (/^°?K$/.test(w.trim())) {
    const v = ev(a);
    if (v.u?.[0]?.[0].off !== undefined) return convert(v, [[units.K, 1]], cx);
  }
  const t = w
    .trim()
    .toLowerCase()
    .replace(/^(?:a|an) /, '');
  let m;
  if (/^(?:pence|pennies|p)$/.test(t)) {
    const v = ev(a);
    if (isMoney(v) && v.u.length === 1) return num(round(convert(v, [[units.GBP, 1]], cx).n * 100, 6), [[units.penny, 1]]);
  }
  if (/^cents?$/.test(t)) {
    const v = ev(a);
    return isMoney(v) && v.u.length === 1 && minor(v.u[0][0].cur!) === 2 ? num(round(v.n * 100, 6), [[units.cent, 1]]) : null;
  }
  if (/^(?:frames?|time ?code)$/.test(t) || /^[\d.]+ ?fps$/.test(t)) {
    const v = ev(a),
      tc = v.tc || frameRate(cx);
    if (isTime(v) || (isFrames(v) && !/^f/.test(t))) {
      const sec = isFrames(v) ? v.n / tc : convert(v, [[units.s, 1]], cx).n;
      return /^f/.test(t) ? num(round(sec * tc, 6), [[units.frame, 1]]) : timecode(sec, /fps/.test(t) ? parseFloat(t) : tc);
    }
  }
  const special =
    /^(%|x|multiplier|fraction|number|dec|decimal|hex|hexadecimal|binary|octal|base \d+|timespan|laptime|dms|sci(?:entific)?(?: not(?:ation)?)?|timestamp|iso ?8601|date|\d+ (?:dp|digits?|decimals?|decimal places?)|(?:the )?nearest .+|num|bin|hex|iso|time span|workdays|weekdays|business days)$/.exec(
      t,
    );
  if (!special) {
    const pair = /^(\p{L}+)(?: and | ?& ?| )(\p{L}+)$/u.exec(t),
      [big, small] = pair ? [findUnit(pair[1]), findUnit(pair[2])] : []; // pounds & ounces, hours and minutes
    if (
      big?.length === 1 &&
      small?.length === 1 &&
      big[0][1] === 1 &&
      small[0][1] === 1 &&
      key(big[0][0].dim) === key(small[0][0].dim) &&
      big[0][0].f > small[0][0].f &&
      !big[0][0].cur
    ) {
      const v = convert(ev(a), small, cx),
        [B, S] = [big[0][0], small[0][0]];
      return num(v.n, small, { parts: twoParts(v.n * S.f, B, S) });
    }
    const each = /^\p{L}{3,} ?\/ ?(\p{L}+)$/u.exec(w.trim()),
      us =
        unitExpr(w) ||
        (each && !unitExpr(w.split('/')[0]) && findUnit(each[1])?.[0][0].time ? [[findUnit(each[1])![0][0], -1] as Term] : null); // pages/week
    if (us) {
      const v = ev(a);
      if (v.t === 'tod' && v.plain && us.length === 1 && us[0][0].time && us[0][1] === 1)
        return { ...convert(num(v.min, [[units.min, 1]]), us, cx), asked: true }; // 1:30 as hours
      if (v.span && us[0][0].id === 'workhour') return num(workdays(...v.span) * dayHours, us);
      if (v.t === 'num' && v.u.length && us.every(([, p]) => p < 0) && v.u.some(([, p]) => p > 0))
        return convert(v, [...v.u.filter(([, p]) => p > 0), ...us], cx);
      return { ...convert(v, us, cx), asked: true };
    }
    // clock time in another zone
    const z = zoneOf(w, cx),
      zm = z && new RegExp(`^${HOLD}(?: (.+))?$`).exec(a.trim());
    if (zm && ['tod', 'date'].includes(cx.vals[+zm[1]].t)) {
      const v = cx.vals[+zm[1]],
        from = zm[2] ? zoneOf(zm[2], cx) : cx.zone;
      need(from && (v.t === 'tod' || (v.t === 'date' && v.time)));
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
    const total = round(Math.abs(convert(v, [[units['°'], 1]], cx).n) * 3600, 4),
      d = Math.floor(total / 3600),
      min = Math.floor((total % 3600) / 60);
    return text(`${v.n < 0 ? '-' : ''}${d}° ${min}′ ${round(total - d * 3600 - min * 60, 4)}″`);
  }
  if (/^(%|x|multiplier|fraction)$/.test(t) && v.u && v.u.length > 1 && !key(dims(v.u))) v = num(v.n * total(v.u, cx));
  if (t === '%') return pct(v.n);
  if (t === 'x' || t === 'multiplier') return mult(v.n);
  if (t === 'fraction') return num(v.n, [], { as: 'fraction' });
  if (/^(num|number|dec|decimal)$/.test(t)) return num(v.n);
  if ((m = /^(?:hex.*|bin|binary|octal|base (\d+))$/.exec(t))) {
    const b = m[1] ? +m[1] : t[0] === 'h' ? 16 : t[0] === 'b' ? 2 : 8;
    need(b > 1 && b < 37);
    return num(v.n, [], { as: b });
  }
  if ((m = /^(\d+) d/.exec(t)))
    return { ...v, n: round(v.t === 'pct' ? v.n * 100 : v.n, +m[1]) / (v.t === 'pct' ? 100 : 1), dp: +m[1], parts: undefined };
  if (/^time ?span$/.test(t)) return isTime(v) ? num(v.n, v.u, { parts: spanParts(v.n * v.u[0][0].f) }) : fail();
  if (t === 'laptime') return isTime(v) ? num(v.n * v.u[0][0].f, [[units.s, 1]], { lap: true }) : fail();
  if ((m = /nearest (\d+)(?:st|nd|rd|th)$/.exec(t))) {
    const near = nearest(v, num(1 / +m[1]));
    return isPlain(v) && !/^10+$/.test(m[1]) ? { ...near, as: 'fraction' } : near;
  }
  if ((m = /nearest (.+)$/.exec(t))) return nearest(v, stepOf(m[1], v, cx, ev));
  return null;
}
// What "to the nearest …" rounds to: a number, a size in words, or a unit of the same kind.
export function stepOf(word: string, v: Value, cx: Cx, ev: Ev) {
  const w = word.trim().toLowerCase(),
    size = SCALE[w] ?? ROUGHLY[w],
    us = !size && findUnit(w);
  if (size) return num(size);
  if (us && v.t === 'num' && v.u.length && sameDim(us, v.u)) return convert(num(1, us), v.u, cx);
  const by = ev(word);
  return by.t === 'num' && by.u.length && v.t === 'num' && v.u.length ? convert(by, v.u, cx) : by;
}
export function nearest(v: Value, by: Value, mode?: string) {
  need('n' in v && 'n' in by && by.n > 0);
  const f = mode === 'up' ? Math.ceil : mode === 'down' ? Math.floor : (x: number) => Math.sign(x) * Math.round(Math.abs(x));
  return { ...v, n: round(f(round(v.n / by.n, 10)) * by.n, 10), parts: undefined };
}
