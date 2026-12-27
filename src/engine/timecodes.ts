/* ---------- video timecodes: hours:minutes:seconds:frames ---------- */
import { units } from '../units.ts';
import { convert } from './amounts.ts';
import { HOLD, hold } from './placeholders.ts';
import { num, lookup, fail, isTime, type Value, type Single } from './values.ts';
import type { Cx } from './context.ts';

// Kept as seconds with the frame rate in tc. Without a rate it is the one used elsewhere in the line, the value called "frame rate", or 24.
export const isFrames = (v: Value): v is Single => v.t === 'num' && v.u.length === 1 && v.u[0][0].id === 'frame' && v.u[0][1] === 1;
export const timecode = (n: number, tc: number) => num(n, [[units.s, 1]], { tc });
export const frameRate = (cx: Cx) => {
  const v = cx.vars['frame rate'] || cx.vars.framerate;
  return v?.t === 'num' && v.n > 0 && (!v.u.length || v.u[0][0].id === 'frame') ? v.n : 24;
};
const RATE = String.raw`\s*(?:\bat|@)\s*(\d+(?:\.\d+)?)\s*fps\b`;
const LASTS = String.raw`((?:\d[\d,]*(?:\.\d+)?k?\s*(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|frames?)\b[\s,]*(?:and\s+)?)+)`;
export function timecodes(s: string, cx: Cx) {
  if (!/frame|fps|\d:\d+:\d+[:;]\d/i.test(s)) return s;
  s = s
    .replace(/\bframes? ?(?:per|\/) ?(?:second|sec|s)\b/gi, 'fps')
    .replace(new RegExp(`\\s+((?:in|to|as) (?:frames?|time ?code))${RATE}`, 'gi'), ' at $2 fps $1');
  const held = [...s.matchAll(new RegExp(HOLD, 'g'))].map((m) => cx.vals[+m[1]].tc).find(Boolean),
    rate = +(new RegExp(RATE, 'i').exec(s)?.[1] || 0) || held || frameRate(cx);
  s = s.replace(
    new RegExp(`(?<![\\d:.])(\\d+):(\\d\\d?):(\\d\\d?)(?:[:;](\\d+))?(?![\\d:])(${RATE})?`, 'gi'),
    (r: string, h: string, m: string, sec: string, f: string | undefined, at: string, own: string) => {
      if (f === undefined && !at) return r;
      if (+m > 59 || +sec > 59) fail('minutes and seconds go up to 59');
      const tc = +own || rate;
      return tc ? ` ${hold(timecode(+h * 3600 + +m * 60 + +sec + +(f || 0) / tc, tc), cx)} ` : r;
    },
  );
  s = s.replace(
    new RegExp(LASTS + RATE, 'gi'),
    (r: string, lasts: string, tc: string) =>
      ` ${hold(
        timecode(
          [...lasts.matchAll(/(\d[\d,]*(?:\.\d+)?)(k?)\s*([hmsf])/gi)].reduce(
            (t, [, n, k, u]) => t + +n.replace(/,/g, '') * (k ? 1000 : 1) * lookup({ h: 3600, m: 60, s: 1, f: 1 / +tc }, u.toLowerCase())!,
            0,
          ),
          +tc,
        ),
        cx,
      )} `,
  );
  return s.replace(new RegExp(HOLD + RATE, 'gi'), (r, i: string, tc: string) => {
    const v = cx.vals[+i];
    return isFrames(v) ? hold(timecode(v.n / +tc, +tc), cx) : isTime(v) ? hold(timecode(convert(v, [[units.s, 1]], cx).n, +tc), cx) : r;
  });
}
export function writeTimecode(n: number, tc: number) {
  let sec = Math.floor(Math.abs(n) + 1e-9),
    f = Math.round((Math.abs(n) - sec) * tc + 1e-6);
  if (f >= Math.round(tc)) {
    sec++;
    f = 0;
  }
  return (
    (n < 0 && (sec || f) ? '-' : '') +
    [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60, f].map((x) => String(x).padStart(2, '0')).join(':')
  );
}
