/* Values
   num   { n, u: [[unit, power]], parts?, as? }   u is empty for a plain number
   pct   { n }          0.1 is 10%
   mult  { n }          4x
   date  { ms, time }   wall-clock time held as if it were UTC, so no daylight-saving surprises
   tod   { min }        time of day
   bool  { b }, text { s }, list { items } */
export class CalcError extends Error {}
export const fail = (m = '') => {
  throw new CalcError(m);
};
export const num = (n, u = [], extra) => ({ t: 'num', n, u, ...extra });
export const pct = (n, extra) => ({ t: 'pct', n, ...extra });
export const mult = (n) => ({ t: 'mult', n });
export const text = (s) => ({ t: 'text', s });
export const bool = (b) => ({ t: 'bool', b });
export const date = (ms, time = false) => ({ t: 'date', ms, time });
export const DAY = 864e5;
export const isTime = (v) => v.t === 'num' && v.u.length === 1 && v.u[0][1] === 1 && v.u[0][0].time;
export const isMoney = (v) => v.t === 'num' && v.u.length === 1 && !!v.u[0][0].cur;
export const isPlain = (v) => v.t === 'num' && !v.u.length;
export const isRate = (v) => v.t === 'num' && v.u.some(([, p]) => p < 0);
export const round = (n, k = 0) =>
  (Math.abs(n) >= 1e21
    ? n
    : Math.abs(n) * 10 ** k >= 1e20
      ? Number(n.toPrecision(15))
      : Number(Math.round(Number(`${Number(n.toPrecision(15))}e${k}`)) + `e${-k}`)) || 0;
export const need = (ok) => ok || fail();
