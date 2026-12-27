import { findUnit, key, unitExpr } from './amounts.ts';
import { FUNCS } from './functions.ts';
import { isPlain, isMoney, num, type Value } from './values.ts';
import type { Cx } from './context.ts';

/* ---------- expression text -> value ----------
   Anything already evaluated (variables, dates, brackets) is swapped for a placeholder,
   so phrase patterns can split the text without tripping over words inside names. */
export const hold = (v: Value, cx: Cx) => `\uE000${cx.vals.push(v) - 1}\uE001`;
export const HOLD = '\uE000(\\d+)\uE001';
export const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Whether a text uses a name, as a whole word.
export const mentions = (name: string, s: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${esc(name)}(?![\\p{L}\\p{N}_])`, 'iu').test(s);

// After a slash, a name that is also a unit is the unit in 60 km/h and $20/day, and the name in a/b, 100 / h and $100 / days.
function rateUnit(before: string, name: string, cx: Cx) {
  const m = /^(.*?)(\s*)\/\s*$/.exec(before);
  if (!m || (name.length > 3 && /s$/i.test(name))) return false;
  if (/[$€£¥₹]$/.test(m[1])) return true;
  if (/[$€£¥₹]\s?[\d.,]+[kKmMbB]?$/.test(m[1])) return !m[2] && /\/$/.test(before);
  const w = /(\d\s?)?(\p{L}+)(?:\^?[23²³])?$/u.exec(m[1]);
  return !!w && !!findUnit(w[2]) && (!!w[1] || !(w[2].toLowerCase() in cx.vars));
}
export function holdVariables(s: string, cx: Cx) {
  // cost per person, with people = 5
  s = s.replace(/^(.+?) (?:per|each) (\p{L}+)$/iu, (r, a, w: string) => {
    const v = cx.vars[a.trim().toLowerCase()],
      k = (/^(?:person|head)$/i.test(w) ? ['people', 'guests'] : [`${w.toLowerCase()}s`]).find((x) => cx.vars[x] && isPlain(cx.vars[x]));
    return k && v && isMoney(v) && !v.each ? `${a} / ${k}` : r;
  });
  // "2 adults at $25" counts adults, even with adults = 2
  s = s.replace(/(\d) (\p{L}{4,}s|people)(?![\p{L}\p{N}_])/giu, (r, d, n: string) =>
    n.toLowerCase() in cx.vars && isPlain(cx.vars[n.toLowerCase()]) && !findUnit(n) ? d : r,
  );
  // "loan over years at rate", with years = 5
  s = s.replace(/\b(over|for|after|in) (years|months)( \2)?(?= (?:at|with|compound\w*)\b|$)/gi, (r, w: string, n: string) => {
    const v = cx.vars[n.toLowerCase()];
    if (!v || !isPlain(v)) return r;
    cx.uses?.add(n.toLowerCase());
    return `${w} ${v.n} ${n}`;
  });
  const names = Object.keys(cx.vars).sort((a, b) => b.length - a.length);
  // hours × rate, with hours = 6 and rate = $95/hour: the 6 are hours
  const per = /[×*]|\bx\b|\btimes\b/i.test(s)
    ? [
        ...names.filter((k) => mentions(k, s)).map((k) => cx.vars[k].u?.find(([, p]) => p === -1)?.[0]),
        ...[...s.matchAll(/[$€£¥₹] ?[\d.,]+ ?(?:\/|per) ?(\p{L}+)/gu)].map((m) => findUnit(m[1])?.[0][0]),
      ].filter((u) => u !== undefined)
    : [];
  const counted = (n: string) => {
    const v = cx.vars[n];
    if (!per.length || !isPlain(v)) return v;
    for (const w of n.replace(/\bovertime\b/, 'hours').split(' ')) {
      const us = /s$/.test(w) && w.length > 3 && findUnit(w);
      if (us && us.length === 1 && us[0][1] === 1 && per.some((u) => key(u.dim) === key(us[0][0].dim))) return num(v.n, us);
    }
    return v;
  };
  for (const n of names) {
    const guard =
      findUnit(n) || (n.includes('/') && unitExpr(n))
        ? '(?<!\\d\\s?)(?<!°\\s?)(?<!\\b(?:in|to|as|per)\\s)(?<![\\p{L}\\p{N}_])'
        : '(?<!°\\s?)(?<![\\p{L}_]\\d*)';
    s = s.replace(new RegExp(`${guard || '(?<![\\p{L}\\p{N}_])'}${esc(n)}(?![\\p{L}\\p{N}_])`, 'giu'), (r, ...rest) => {
      const at = rest.at(-2),
        all = rest.at(-1);
      const before = all.slice(0, at),
        unit = findUnit(n) || findUnit(r);
      if (n in FUNCS && all[at + r.length] === '(') return r; // max(3, 4), even with max = 100
      if (unit && (rateUnit(before, n, cx) || (/\d\s?$/.test(before) && !/\uE001$/.test(before)) || /\b(?:in|to|as|per)\s$/i.test(before)))
        return r;
      if (unit?.[0][0].time && /^\s+(?:until|till|since|between|left|remaining)\b/i.test(all.slice(at + r.length))) return r; // days until June 1
      cx.uses?.add(n);
      return ` ${hold(counted(n), cx)} `;
    });
  }
  return s;
}
