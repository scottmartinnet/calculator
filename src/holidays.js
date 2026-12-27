// Named days. The dates come from date-holidays-parser; this file only says which names people type.
import Holidays from 'date-holidays-parser';
import { EasterCalendarPlugin } from 'date-holidays-parser/plugins/EasterCalendarPlugin';
import { JulianCalendarPlugin } from 'date-holidays-parser/plugins/JulianCalendarPlugin';
import { ChineseCalendarPlugin } from 'date-holidays-parser/plugins/ChineseCalendarPlugin';
import { HebrewCalendarPlugin } from 'date-holidays-parser/plugins/HebrewCalendarPlugin';
import { HijriCalendarPlugin } from 'date-holidays-parser/plugins/HijriCalendarPlugin';

const DAY = 864e5;
// name: rule, and how many days to move the result where the everyday meaning differs
const LIST = {
  'christmas eve': ['12-24'], christmas: ['12-25'], 'christmas day': ['12-25'], xmas: ['12-25'], 'boxing day': ['12-26'], 'orthodox christmas': ['julian 12-25'],
  'good friday': ['easter -2'], 'holy saturday': ['easter -1'], easter: ['easter'], 'easter sunday': ['easter'], 'easter monday': ['easter 1'],
  'orthodox good friday': ['orthodox -2'], 'orthodox easter': ['orthodox'],
  "new year's eve": ['12-31'], "new year's day": ['01-01'], "new year's": ['01-01'], 'new year': ['01-01'],
  "chinese new year's eve": ['chinese 01-0-01', -1], 'chinese new year': ['chinese 01-0-01'], 'lunar new year': ['chinese 01-0-01'],
  ramadan: ['1 Ramadan'], 'end of ramadan': ['1 Shawwal', -1],
  hanukkah: ['25 Kislev', -1], 'end of hanukkah': ['25 Kislev', 7],          // begins the evening before
  "valentine's day": ['02-14'], "valentine's": ['02-14'], "st patrick's day": ['03-17'], halloween: ['10-31'],
  'martin luther king day': ['3rd monday in January'], 'mlk day': ['3rd monday in January'], "presidents' day": ['3rd monday in February'],
  "mother's day": ['2nd sunday in May'], 'memorial day': ['monday before 06-01'], "father's day": ['3rd sunday in June'], juneteenth: ['06-19'],
  'independence day': ['07-04'], 'labor day': ['1st monday in September'], 'columbus day': ['2nd monday in October'], 'veterans day': ['11-11'],
  thanksgiving: ['4th thursday in November'], 'black friday': ['friday after 4th thursday in November'],
};

// Only calendar days matter here, so times stay in UTC. The library's own version needs Temporal, which many browsers lack.
const timezoneAdapter = {
  toTimezone: (s) => new Date(`${s.trim().replace(' ', 'T')}Z`),
  fromTimezone: (d) => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() }),
};
// US federal holidays, moved to the nearest weekday when they fall on a weekend.
const NEAREST = 'and if sunday then next monday if saturday then previous friday';
const FEDERAL = [`01-01 ${NEAREST}`, '3rd monday in January', '3rd monday in February', 'monday before 06-01', `06-19 ${NEAREST} since 2021`, `07-04 ${NEAREST}`,
  '1st monday in September', '2nd monday in October', `11-11 ${NEAREST}`, '4th thursday in November', `12-25 ${NEAREST}`];

const make = (rules, plugins) => {
  const c = new Holidays({ holidays: {} }, { timezone: 'UTC', timezoneAdapter, plugins });
  for (const rule of rules) if (!c.setHoliday(rule, { name: rule, type: 'observance' })) throw new Error(`bad holiday rule: ${rule}`);
  return c;
};
const calendar = make(Object.values(LIST).map(([rule]) => rule), [EasterCalendarPlugin, JulianCalendarPlugin, ChineseCalendarPlugin, HebrewCalendarPlugin, HijriCalendarPlugin]);
const federal = make(FEDERAL, []);
const years = new Map();
function dateOf(rule, year) {
  if (!years.has(year)) {
    const found = new Map();
    for (const h of calendar.getHolidays(year)) if (!found.has(h.rule)) found.set(h.rule, Date.parse(h.date.slice(0, 10)));
    years.set(year, found);
  }
  return years.get(year).get(rule) ?? null;
}

const plain = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, ' ');
const byName = new Map(Object.entries(LIST).map(([name, rule]) => [plain(name), rule]));
// Gives a function from a year to that year's date, as UTC milliseconds.
export const findHoliday = (name) => { const [rule, move = 0] = byName.get(plain(name)); return (year) => { const ms = dateOf(rule, year); return ms === null ? null : ms + move * DAY; }; };
export const HOLIDAY = `(?:${Object.keys(LIST).sort((a, b) => b.length - a.length).map((k) => k.replace("'", "['’]?").replace(/ /g, '\\s+')).join('|')})`;

const daysOff = new Map();
export function isPublicHoliday(ms) {
  const y = new Date(ms).getUTCFullYear();
  if (y < 1971 || y > 2100) return false;       // before today's rules began, and far enough ahead
  if (!daysOff.has(y)) daysOff.set(y, new Set(federal.getHolidays(y).map((h) => h.date.slice(0, 10))));
  return daysOff.get(y).has(new Date(ms).toISOString().slice(0, 10));
}
