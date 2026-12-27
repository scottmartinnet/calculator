// What the settings say, for the sheet being calculated, and what every line can see.
import type { Region } from '../numbers.ts';
import { systems, units, type Term, type Unit } from '../units.ts';
import type { Zone } from '../zones.ts';
import type { Value } from './values.ts';

export type Rates = Record<string, number>; // currency code -> how many to a US dollar
export type Names = Record<string, Value>; // by name, in small letters
export type System = 'us' | 'metric' | 'imperial';
export type Spans = 'auto' | 'days' | 'weeks' | 'months' | 'years';
// How to write an answer.
export interface Format {
  dp?: number; // decimal places
  exact?: boolean; // money in full
  short?: boolean | 'exact'; // 3,300,000 as 3.3M; 'exact' only when nothing is lost
  commas?: boolean; // thousands separators
  symbol?: boolean; // the currency
  codes?: boolean; // USD for $
  cents?: boolean; // round money to cents
  zeros?: boolean; // keep .00
  compound?: boolean; // 5 ft 6 in for 5.5 ft
  region?: Region;
}
export interface Options {
  now?: number | Date;
  zone?: Zone;
  rates?: Rates | null;
  past?: ((day: string) => Rates | null | undefined) | null; // the rates on a day such as 2026-01-10: null when there are none, undefined while they are fetched
  dayFirst?: boolean; // 3/4 is April 3
  system?: System;
  holidaysOff?: boolean;
  dayHours?: number;
  dollar?: string;
  yen?: string;
  spans?: Spans;
  carry?: boolean; // a line that starts with a sign carries on from the one above
  localUnits?: boolean; // write 3 km as miles where those are in use
  keepNames?: boolean; // past a divider
  globals?: Names; // names from the definitions sheet
  units?: Map<string, Term[]> | null; // and its units
  ids?: (string | number | undefined)[]; // by row, for linked answers
  format?: Format;
  formats?: (Format | null | undefined)[]; // by row
}
// What a line is worked out with.
export interface Cx {
  vars: Names;
  vals: Value[]; // the answers held in the text; see placeholders.ts
  now: number; // the wall-clock time, as if it were UTC
  utc: number;
  zone: Zone;
  rates?: Rates | null;
  past?: Options['past'];
  dayFirst?: boolean;
  hasInput: boolean; // there is something to work out, and not only words
  uses: Set<string>; // names the line mentions
  phrase?: boolean; // it was read as a phrase
  phrased?: boolean;
  density?: number; // of the food being measured
}

export let custom = new Map<string, Term[]>(); // units defined by the sheet being calculated, set at the start of each run
export let measures: Map<Unit, Unit> | null = null; // the kitchen and liquid measures of the chosen system, in place of the US ones
export let home = 'USD'; // the currency that $ and "dollars" mean
export let yen = 'JPY'; // the currency that ¥ means: Japanese yen or Chinese yuan
export let spans: Spans = 'auto'; // how the time between two dates is broken up
export let dayHours = 8; // hours in a workday
export let holidaysOff = true; // US federal holidays are not workdays, unless the setting says otherwise

export function configure(opts: Options) {
  custom = new Map(opts.units);
  measures = systems[opts.system ?? 'us'] || null;
  holidaysOff = opts.holidaysOff !== false;
  home = opts.dollar || 'USD';
  yen = opts.yen || 'JPY';
  spans = opts.spans || 'auto';
  dayHours = opts.dayHours && opts.dayHours > 0 && opts.dayHours <= 24 ? opts.dayHours : 8;
  units.workhour.f = units.workday.f / dayHours;
}
