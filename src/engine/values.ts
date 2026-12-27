// What an answer can be, and small tests and makers of one.
import type { Term, Unit } from '../units.ts';

export type Part = [n: number, unit: Unit];
// What may be noted on a value of any kind.
interface Marks {
  group?: boolean; // it came out of brackets
  loose?: boolean; // some words of the line were left out
  found?: boolean; // a percentage that is an answer, not a rate for the lines above
  tax?: boolean; // taking it off undoes having added it
  off?: boolean; // a discount
  title?: boolean; // "Invoice 2"
  each?: boolean; // so much per person
  minus?: boolean; // its line starts with "- "
  ofSum?: Look | false; // how its line looks at the total
  ofPart?: boolean;
  asked?: boolean; // the line says which unit it wants
  dp?: number; // decimal places asked for
  parts?: Part[]; // 5 ft 6 in
  as?: 'fraction' | 'sci' | '1in' | number; // how to write it; a number is the base
  raw?: boolean; // written without separators
  lap?: boolean; // hh:mm:ss
  pace?: boolean; // mm:ss for each unit
  tc?: number; // a video timecode, at this frame rate
  span?: [from: number, to: number]; // the two instants it is the time between
  cancelled?: boolean; // its units cancelled out
  radians?: boolean; // a plain number that is an angle
}
// "part" is 15% of total, "whole" is 8% on total, "view" is budget - total
export type Look = 'part' | 'whole' | 'view';
export interface Num extends Marks {
  t: 'num';
  n: number;
  u: Term[]; // empty for a plain number
}
export type Plain = Num & { u: [] };
export type Single = Num & { u: [Term] };
export interface Pct extends Marks {
  t: 'pct';
  n: number; // 0.1 is 10%
  u?: undefined;
}
export interface Mult extends Marks {
  t: 'mult';
  n: number; // 4 is 4x
  u?: undefined;
}
// Wall-clock time held as if it were UTC, so no daylight-saving surprises.
export interface DateValue extends Marks {
  t: 'date';
  ms: number;
  time: boolean; // it has a time of day
  yearless?: boolean; // no year was given, so it can move to another
  monthly?: boolean; // a month without a day
  clock?: boolean; // show the time alone
  holiday?: Holiday;
  u?: undefined;
}
export interface TimeOfDay extends Marks {
  t: 'tod';
  min: number;
  plain?: boolean; // 8:30 without am or pm, which could be a length of time
  day?: boolean; // say so when it falls on another day
  u?: undefined;
}
export interface Bool extends Marks {
  t: 'bool';
  b: boolean;
  u?: undefined;
}
export interface Text extends Marks {
  t: 'text';
  s: string;
  u?: undefined;
}
export interface List extends Marks {
  t: 'list';
  items: Value[];
  u?: undefined;
}
export type Value = Num | Pct | Mult | DateValue | TimeOfDay | Bool | Text | List;
export type Holiday = (year: number) => number | null; // null past the years it is known for

export class CalcError extends Error {}
export function fail(m = ''): never {
  throw new CalcError(m);
}
export const num = (n: number, u: Term[] = [], extra?: Marks): Num => ({ t: 'num', n, u, ...extra });
export const pct = (n: number, extra?: Marks): Pct => ({ t: 'pct', n, ...extra });
export const mult = (n: number): Mult => ({ t: 'mult', n });
export const text = (s: string): Text => ({ t: 'text', s });
export const bool = (b: boolean): Bool => ({ t: 'bool', b });
export const date = (ms: number, time = false): DateValue => ({ t: 'date', ms, time });
export const DAY = 864e5;
// What a word stands for in a small table; undefined when it isn't there.
export const lookup = <T>(table: Record<string, T>, word = ''): T | undefined => table[word];
export const isTime = (v: Value): v is Single => v.t === 'num' && v.u.length === 1 && v.u[0][1] === 1 && !!v.u[0][0].time;
export const isMoney = (v: Value): v is Single => v.t === 'num' && v.u.length === 1 && !!v.u[0][0].cur;
export const isPlain = (v: Value): v is Plain => v.t === 'num' && !v.u.length;
// The number in a value; a date or a word has none, and the phrase doesn't fit.
export const figure = (v: Value): number => ('n' in v ? v.n : fail());
export const isRate = (v: Value): v is Num & { u: [Term, ...Term[]] } => v.t === 'num' && v.u.some(([, p]) => p < 0);
export const round = (n: number, k = 0): number =>
  (Math.abs(n) >= 1e21
    ? n
    : Math.abs(n) * 10 ** k >= 1e20
      ? Number(n.toPrecision(15))
      : Number(Math.round(Number(`${Number(n.toPrecision(15))}e${k}`)) + `e${-k}`)) || 0;
export function need(ok: unknown): asserts ok {
  if (!ok) fail();
}
