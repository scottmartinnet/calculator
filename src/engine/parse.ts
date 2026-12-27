import { findZone } from '../zones.ts';
import { key, combine, SCALE, moneyAt, findUnit, unitAt, sameDim, convert, unitExpr } from './amounts.ts';
import { times, plus, power, compare } from './arithmetic.ts';
import { FUNCS, BITS, bitwise } from './functions.ts';
import { HOLD } from './placeholders.ts';
import { fail, lookup, num, mult, isPlain, pct, bool, type Value, type Part } from './values.ts';
import type { Cx } from './context.ts';
import type { Term, Unit } from '../units.ts';

type Tok =
  | { k: 'val'; v: Value; held?: boolean; unitDone?: boolean } // held: it was put in the text ready made
  | { k: 'cur'; unit: Unit } // a currency sign waiting for its number
  | { k: 'op'; op: string; bits?: string }
  | { k: 'art' } // "a", as in $5 a day
  | { k: 'fn'; f: (v: Value, cx: Cx) => Value };
interface Dropped {
  w: string;
  rest: string;
  tight?: boolean; // it touched the value before it
}

const NUMBER = /^(?:0x([\da-f_]+)|0b([01_]+)|0o([0-7]+)|(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d[\d_]*(?:\.\d+)?|\.\d+)(e[+-]?\d+)?)/i;

export function tokenize(s: string, cx: Cx): { toks: Tok[]; dropped: Dropped[] } {
  const out: Tok[] = [];
  const dropped: Dropped[] = []; // words with no meaning to us, and what follows each
  let gap = true;
  const last = (): Tok | undefined => out[out.length - 1];
  const valueBefore = () => {
    const t = last();
    return t?.k === 'val' ? t : null;
  };
  // "$3.50/gal" is one rate, so the unit binds to the number before it rather than to the whole product.
  const perUnit = (us: Term[]) => {
    out.pop();
    const t = out.at(-1);
    if (t?.k !== 'val' || t.v.t !== 'num') fail();
    const same =
      t.v.u.length === 1 && us.length === 1 && t.v.u[0][0] !== us[0][0] && t.v.u[0][1] === 1 && key(t.v.u[0][0].dim) === key(us[0][0].dim);
    out[out.length - 1] = { ...t, v: same ? num(t.v.n, [t.v.u[0], [us[0][0], -1]]) : combine(t.v, num(1, us), -1, cx), unitDone: true };
  };
  while (s) {
    let m;
    if (s[0] === ' ') {
      s = s.slice(1);
      gap = true;
      continue;
    }
    const tight = !gap;
    gap = false;
    if ((m = new RegExp('^' + HOLD).exec(s))) {
      out.push({ k: 'val', v: cx.vals[+m[1]], held: true });
      s = s.slice(m[0].length);
    } else if ((m = NUMBER.exec(s))) {
      const n = m[1]
        ? parseInt(m[1].replace(/_/g, ''), 16)
        : m[2]
          ? parseInt(m[2].replace(/_/g, ''), 2)
          : m[3]
            ? parseInt(m[3], 8)
            : Number(m[4].replace(/[,_]/g, '') + (m[5] || ''));
      s = s.slice(m[0].length);
      const v = num(n);
      let times = false;
      if (last()?.k === 'cur' && (m = /^(MM|k|K|mn|m|M|bn|b|B|tn|t|T)(?![\p{L}\d])/u.exec(s))) {
        v.n *= SCALE[m[1]];
        s = s.slice(m[0].length);
      } // $5m, £12tn
      else if (
        (m = /^(?:(k(?![\p{L}\d])|(?:K|M|B|G|bn|T)(?![\p{L}\d]|\/ ?\p{L}))|\s?(thousand|million|billion|trillion|mil|hundred)\b)/u.exec(s))
      ) {
        v.n *= SCALE[m[1] || m[2]];
        s = s.slice(m[0].length);
      }
      if ((m = /^x(?![\p{L}\d])/u.exec(s))) {
        times = true;
        s = s.slice(1);
      } else if (last()?.k === 'cur' && (m = /^(K|M|B|G|bn|T)(?=\/)/.exec(s))) {
        v.n *= SCALE[m[1]];
        s = s.slice(m[0].length);
      } // $2M/year, but 5 B/s is bytes
      const before = last();
      if (before?.k === 'cur') {
        out.pop();
        v.u = [[before.unit, 1]];
      }
      out.push({ k: 'val', v: times ? mult(v.n) : v });
    } else if (moneyAt(s)) {
      const { unit, len } = moneyAt(s)!,
        t = last();
      if (t?.k === 'op' && t.op === '/' && !/^\s*[\d.]/.test(s.slice(len))) perUnit([[unit, 1]]);
      else if (t?.k === 'val' && isPlain(t.v)) t.v = num(t.v.n, [[unit, 1]]);
      else out.push({ k: 'cur', unit });
      s = s.slice(len);
    } else if ((m = /^([A-Z]{3}) ?(?:\$ ?)?(?=\d)/.exec(s)) && !valueBefore() && findUnit(m[1])?.[0][0].cur) {
      // USD 50, CAD$5
      out.push({ k: 'cur', unit: findUnit(m[1])![0][0] });
      s = s.slice(m[0].length);
    } else if ((m = /^(==|!=|>=|<=|<<|>>|[-+*×/^><!%&|])/.exec(s))) {
      s = s.slice(m[0].length);
      const op = m[0] === '*' ? '×' : m[0],
        t = valueBefore();
      if (op === '%' && t && !/^\s*[\d.(\uE000]/.test(s) && isPlain(t.v)) t.v = pct(t.v.n / 100);
      else out.push({ k: 'op', op });
    } else {
      const v = last();
      const canTake =
        (v?.k === 'val' && isPlain(v.v) && !v.unitDone) ||
        (v?.k === 'op' && v.op === '/' && out[out.length - 2]?.k === 'val') ||
        v?.k === 'art';
      const u = canTake ? unitAt(s) : null;
      const inWord = u && /^in\b/.test(s) && !/^in\s*($|[-+×/*)^]|\d)/.test(s);
      if (u && !inWord) {
        if (v?.k === 'val' && isPlain(v.v)) {
          v.v = num(v.v.n, u.us);
          v.unitDone = true;
        } else if (v?.k === 'art') {
          out.pop();
          if (valueBefore()) {
            out.push({ k: 'op', op: '/' });
            perUnit(u.us);
          } else out.push({ k: 'val', v: num(1, u.us), unitDone: true });
        } else perUnit(u.us);
        s = s.slice(u.len);
        continue;
      }
      if (v?.k === 'art') {
        out.pop();
        dropped.push({ w: 'a', rest: s });
      }
      m = /^[\p{L}\p{N}_'’]+/u.exec(s);
      if (!m) {
        s = s.slice(1);
        continue;
      }
      const w = m[0].toLowerCase();
      s = s.slice(m[0].length);
      if (w === 'a' || w === 'an') out.push({ k: 'art' });
      else if (w === 'pi' || w === 'π') out.push({ k: 'val', v: num(Math.PI), held: true });
      else if (w === 'phi') out.push({ k: 'val', v: num((1 + Math.sqrt(5)) / 2), held: true });
      else if (w === 'tau') out.push({ k: 'val', v: num(2 * Math.PI), held: true });
      else if (w === 'e' && (!s.trim() || /^\s*[-+*×/^]/.test(s) || last()?.k === 'op')) out.push({ k: 'val', v: num(Math.E), held: true });
      else if (w === 'true' || w === 'false') out.push({ k: 'val', v: bool(w === 'true') });
      else if (Object.hasOwn(FUNCS, w) && /^\s*[\d$€£.\uE000-]/.test(s)) out.push({ k: 'fn', f: FUNCS[w] });
      else if (['of', 'on', 'off', 'mod', 'and', 'or', 'not', 'xor'].includes(w))
        out.push({ k: 'op', op: w, bits: lookup({ AND: '&', OR: '|' }, m[0]) });
      else if (/^[A-Z]{1,3}$/.test(m[0]) && s[0] === '$') fail(`${m[0]}$ isn't a currency I know`);
      else {
        dropped.push({ w, rest: s, tight: tight && v?.k === 'val' });
        if (v?.k === 'val' && isPlain(v.v)) v.unitDone = true;
      }
    }
  }
  if (last()?.k === 'art') out.pop();
  return { toks: out.filter((t) => t.k !== 'cur'), dropped };
}

const BP: Record<string, number | undefined> = {
  or: 1,
  and: 2,
  '|': 5,
  xor: 6,
  '&': 7,
  '<<': 8,
  '>>': 8,
  '==': 4,
  '!=': 4,
  '>': 4,
  '<': 4,
  '>=': 4,
  '<=': 4,
  '+': 10,
  '-': 10,
  '×': 20,
  '/': 20,
  of: 20,
  on: 20,
  off: 20,
  mod: 20,
  '%': 20,
  '^': 40,
};

export function parse({ toks, dropped }: ReturnType<typeof tokenize>, cx: Cx): Value {
  // "and", "of" and "on" are usually prose; keep them only where they join two values.
  toks = toks.filter(
    (t, i) =>
      !(
        t.k === 'op' &&
        ['of', 'on', 'off', 'and', 'or', 'mod', 'xor', '&', '|'].includes(t.op) &&
        (toks[i - 1]?.k !== 'val' || !['val', 'fn'].includes(toks[i + 1]?.k))
      ),
  );
  let i = 0;
  const peek = (): Tok | undefined => toks[i];
  function primary(): Value {
    const t = toks[i++];
    if (!t) fail();
    if (t.k === 'op' && t.op === '-') {
      const v = expr(30);
      return 'n' in v ? { ...v, n: -v.n, parts: undefined } : fail();
    }
    if (t.k === 'op' && t.op === '+') return expr(30);
    if (t.k === 'op' && t.op === 'not') {
      const v = expr(3);
      return v.t === 'bool' ? bool(!v.b) : fail();
    }
    if (t.k === 'fn') return t.f(primary(), cx);
    if (t.k !== 'val') fail();
    let v = t.v;
    // 5 hours 30 minutes, 6 ft 2 in
    for (let next = peek(); next?.k === 'val' && !next.held && v.t === 'num' && v.u.length === 1; next = peek()) {
      const b: Value = next.v,
        [unit, power] = v.u[0],
        prev = v.parts?.at(-1)?.[1] ?? unit;
      if (power !== 1 || unit.cur) break;
      if (b.t !== 'num' || b.u.length !== 1 || !sameDim(v.u, b.u) || b.u[0][0].f >= prev.f) break;
      i++;
      if (b.u[0][0].id === 'night') {
        v = num(convert(num(v.n, v.u), b.u, cx).n + b.n, b.u);
        break;
      } // 1 week 1 night is 8 nights
      v = num(v.n + convert(b, v.u, cx).n, v.u, { parts: [...(v.parts || [[v.n, unit] as Part]), [b.n, b.u[0][0]]] });
    }
    for (let next = peek(); next?.k === 'op' && next.op === '!'; next = peek()) {
      i++;
      v = FUNCS.fact(v, cx);
    }
    return v;
  }
  function expr(min: number): Value {
    let a = primary();
    for (;;) {
      const t = peek();
      if (!t) return a;
      if (t.k === 'val' || t.k === 'fn') {
        const before = toks[i - 1];
        if (t.k === 'val' && !t.held && !(before.k === 'val' && before.held)) fail();
        if (20 < min) return a;
        a = times(a, expr(21), 1, cx);
        continue;
      }
      if (t.k !== 'op') fail();
      const op = t.op,
        bp = BP[op];
      if (bp === undefined) fail();
      if (bp < min) return a;
      i++;
      const b = expr(op === '^' ? bp : bp + 1);
      if (op === '+') a = plus(a, b, 1, cx);
      else if (op === '-') a = plus(a, b, -1, cx);
      else if (op === '×') a = times(a, b, 1, cx);
      else if (op === '/') a = times(a, b, -1, cx);
      else if (op === 'of')
        a = isPlain(a) && b.t === 'pct' ? pct(a.n * b.n) : times(a, b, 1, cx); // half of 50%
      else if ((op === 'on' || op === 'off') && a.t === 'pct' && b.t === 'pct')
        a = pct(b.n * (1 + (op === 'on' ? a.n : -a.n))); // 20% off 20%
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
  if (!cx.hasInput) fail(); // plain prose such as "call mum today"
  const asks = v.t === 'pct' && dropped.some((d) => /^(time|years|months|how|long)$/.test(d.w)); // "time to double at 9%", but not "tax at 8%"
  if (asks || dropped.some((d) => changes(d, v, cx))) fail();
  return isPlain(v) ? { ...v, loose: true } : v;
}
// Words that only label a line are ignored. A word that asks for something we did not understand leaves the line blank:
// a wrong answer that looks right is worse than none.
function changes({ w, rest, tight }: Dropped, v: Value, cx: Cx) {
  const next = rest.trim();
  if (tight && (w.length === 1 || /\p{L}\d|\d\p{L}/u.test(w))) return true; // 5q30
  if (/^(as|cast|nearest|until|till|ago)$/.test(w)) return true;
  if (
    /^(fibonacci|factorial|old|twice)$/.test(w) ||
    (/^(primes?|factors?|divisors?|multiples|reciprocal|inverse|square|cube|mode|variance|range|perimeter|area|volume|circumference|product|quotient)$/.test(
      w,
    ) &&
      /^(?:of|under|below|up to) (?:the )?[$€£\d\uE000]/.test(next)) ||
    (/^(circle|sphere|cylinder|cone)$/.test(w) && /radius|diameter/.test(next))
  )
    return true;
  if (v.parts && /^(in|at|for|after|before|to|off)$/.test(w) && /^\d/.test(next)) return true; // "3 hours in 45 min" is not 3 hours 45
  if (
    /^(when|root|round|average|median|deviation|gcd|lcm|than)$/.test(w) &&
    new RegExp(`^(?:it is |it's |(?:the |of |up |down )*)(?:${HOLD}|[\\d.]+)`).test(next)
  )
    return true;
  const last = !/[\d\uE000]/.test(next.replace(/\^[23]/g, '')) && next.split(' ');
  if (/^(to|in|into)$/.test(w) && last && (last.some((x) => findUnit(x)) || unitExpr(next))) return true; // a conversion that was not made
  if (v.t !== 'date' && v.t !== 'tod') return false;
  if (/^(sunrise|sunset|next|last|this|week|month|year|number|difference)$/.test(w)) return true;
  return (v.t === 'tod' || v.time) && (/^(to|in|from|here|there|when)$/.test(w) || !!findZone(w));
}
