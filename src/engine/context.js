import { units, systems } from '../units.js';

// What the settings say, for the sheet being calculated.
export let custom = new Map();       // units defined by the sheet being calculated, set at the start of each run
export let measures = null;            // the kitchen and liquid measures of the chosen system, in place of the US ones
export let home = 'USD';                 // the currency that $ and "dollars" mean
export let yen = 'JPY';                  // the currency that ¥ means: Japanese yen or Chinese yuan
export let spans = 'auto';               // how the time between two dates is broken up
export let dayHours = 8;                 // hours in a workday
export let holidaysOff = true;          // US federal holidays are not workdays, unless the setting says otherwise

export function configure(opts) {
  custom = new Map(opts.units);
  measures = systems[opts.system] || null;
  holidaysOff = opts.holidaysOff !== false;
  home = opts.dollar || 'USD';
  yen = opts.yen || 'JPY';
  spans = opts.spans || 'auto';
  dayHours = opts.dayHours > 0 && opts.dayHours <= 24 ? opts.dayHours : 8;
  units.workhour.f = units.workday.f / dayHours;
}
