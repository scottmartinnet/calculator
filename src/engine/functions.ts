import { units, type Term } from '../units.ts';
import { convert } from './amounts.ts';
import { fail, figure, isPlain, num, round, type Value } from './values.ts';
import type { Cx } from './context.ts';

type Fn = (v: Value, cx: Cx) => Value;
type Real = (x: number) => number;
type OfList = (xs: number[]) => number;

const n1 = (f: Real) => (v: Value) => ('n' in v ? { ...v, n: f(v.n), parts: undefined } : fail());
const plainFn = (f: Real) => (v: Value) => (isPlain(v) || v.t === 'pct' ? num(f(v.n)) : fail());
const trig = (f: Real) => (v: Value, cx: Cx) => num(round(f(v.u?.length ? convert(v, [[units.rad, 1]], cx).n : figure(v)), 14));
const inverse =
  (f: Real): Fn =>
  (v, cx) => {
    // asin(0.5 degrees) answers in degrees
    const u = v.u?.length === 1 && v.u[0][0].dim.R && v.u;
    return u && v.t === 'num' ? convert(num(round(f(v.n), 14), [[units.rad, 1]]), u, cx) : { ...plainFn(f)(v), radians: true }; // so that asin(0.5) in degrees is 30, and alone still a plain number
  };
const inDegrees = (f: Real) => (v: Value) => (isPlain(v) ? num(round(f((v.n * Math.PI) / 180), 14)) : fail());
const toDegrees = (f: Real) => (v: Value) => (isPlain(v) ? num(round((f(v.n) * 180) / Math.PI, 12), [[units['°'], 1]]) : fail());
const listFn =
  (f: OfList): Fn =>
  (v, cx) => {
    const xs = (v.t === 'list' ? v.items : [v]).map((x) => ('n' in x ? x : fail()));
    if (xs.some((x) => x.t !== xs[0].t)) fail();
    const u = xs.find((x) => x.u?.length)?.u;
    return { ...xs[0], u: u || xs[0].u, parts: undefined, n: f(xs.map((x) => (u ? convert(x, u, cx).n : x.n))) } as Value;
  };
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const fact = (n: number) => {
  if (n < 0 || n > 170 || !Number.isInteger(n)) fail();
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
export const gcd = (a: number, b: number) => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};
const root = (k: number) => (v: Value) => {
  if (v.t !== 'num') fail();
  if (v.n < 0 && k === 2) fail('square root of a negative number');
  return num(
    k === 3 ? Math.cbrt(v.n) : v.n ** (1 / k),
    v.u.map(([u, p]): Term => (p % k ? fail() : [u, p / k])),
  );
};
const deviation: OfList = (xs) => (xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1)) : fail());
const whole =
  (f: (a: number, b: number) => number): OfList =>
  (xs) =>
    xs.every((x) => Number.isInteger(x) && x >= 0) ? xs.reduce((a, b) => f(a, b)) : fail();
export const FUNCS: Record<string, Fn> = {
  stdev: listFn(deviation),
  gcd: listFn(whole(gcd)),
  lcm: listFn(whole((a: number, b: number) => (a && b ? (a * b) / gcd(a, b) : 0))),
  sqrt: root(2),
  cbrt: root(3),
  abs: n1(Math.abs),
  round: n1((n) => round(n)),
  floor: n1(Math.floor),
  ceil: n1(Math.ceil),
  int: (v: Value) => num(Math.trunc(figure(v)), v.u || []),
  sin: trig(Math.sin),
  cos: trig(Math.cos),
  tan: trig(Math.tan),
  sind: inDegrees(Math.sin),
  cosd: inDegrees(Math.cos),
  tand: inDegrees(Math.tan),
  asin: inverse(Math.asin),
  acos: inverse(Math.acos),
  atan: inverse(Math.atan),
  asind: toDegrees(Math.asin),
  acosd: toDegrees(Math.acos),
  atand: toDegrees(Math.atan),
  asinh: plainFn(Math.asinh),
  acosh: plainFn(Math.acosh),
  atanh: plainFn(Math.atanh),
  sinh: plainFn(Math.sinh),
  cosh: plainFn(Math.cosh),
  tanh: plainFn(Math.tanh),
  ln: plainFn(Math.log),
  log: plainFn(Math.log10),
  log10: plainFn(Math.log10),
  log2: plainFn(Math.log2),
  exp: plainFn(Math.exp),
  fact: plainFn(fact),
  min: listFn((x) => Math.min(...x)),
  max: listFn((x) => Math.max(...x)),
  sum: listFn((x) => x.reduce((a: number, b: number) => a + b, 0)),
  count: (v: Value) => num(v.t === 'list' ? v.items.length : 1),
  average: listFn(mean),
  avg: listFn(mean),
  mean: listFn(mean),
  median: listFn(median),
  hex: (v: Value) => ({ ...num(figure(v)), as: 16 }),
  bin: (v: Value) => ({ ...num(figure(v)), as: 2 }),
  oct: (v: Value) => ({ ...num(figure(v)), as: 8 }),
};

// Whole numbers bit by bit, at any size.
export const BITS: Record<string, (a: bigint, b: bigint) => bigint> = {
  '&': (a, b) => a & b,
  '|': (a, b) => a | b,
  xor: (a, b) => a ^ b,
  '<<': (a, b) => a << b,
  '>>': (a, b) => a >> b,
};
export function bitwise(op: string, a: Value, b: Value) {
  if (
    !isPlain(a) ||
    !isPlain(b) ||
    !Number.isSafeInteger(a.n) ||
    !Number.isSafeInteger(b.n) ||
    (/[<>]/.test(op) && (b.n < 0 || b.n > 1023))
  )
    fail();
  const n = Number(BITS[op](BigInt(a.n), BigInt(b.n)));
  if (!Number.isSafeInteger(n)) fail('too large');
  return num(n, [], a.as || b.as ? { as: a.as || b.as } : undefined);
}
