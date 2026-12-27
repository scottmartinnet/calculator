// Named days, and the days that are not workdays in the US.
const DAY = 864e5;
type Rule<T = number> = (year: number) => T; // a year to that year's date, as UTC milliseconds
const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const weekday = (ms: number) => new Date(ms).getUTCDay();
const on =
  (m: number, d: number): Rule =>
  (y) =>
    utc(y, m, d);
// The nth of a weekday in a month: nth(4, THU, 11) is Thanksgiving.
const [MON, THU, SUN] = [1, 4, 0];
const nth =
  (n: number, day: number, m: number): Rule =>
  (y) => {
    const first = utc(y, m, 1);
    return first + (((day - weekday(first) + 7) % 7) + (n - 1) * 7) * DAY;
  };
function later(rule: Rule, days: number): Rule;
function later(rule: Rule<number | null>, days: number): Rule<number | null>;
function later(rule: Rule<number | null>, days: number): Rule<number | null> {
  return (y) => {
    const ms = rule(y);
    return ms === null ? null : ms + days * DAY;
  };
}

const memorial: Rule = (y) => {
  const end = utc(y, 5, 31);
  return end - ((weekday(end) - MON + 7) % 7) * DAY;
}; // the last Monday in May
function easter(y: number) {
  // the usual church tables, worked out by arithmetic
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return utc(y, Math.floor(n / 31), (n % 31) + 1);
}
const julianGap = (y: number) => (Math.floor(y / 100) - Math.floor(y / 400) - 2) * DAY; // how far the old calendar is behind
function orthodoxEaster(y: number) {
  const d = (19 * (y % 19) + 15) % 30,
    e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7,
    n = d + e + 114;
  return utc(y, Math.floor(n / 31), (n % 31) + 1) + julianGap(y);
}

// Days that follow the moon, as days after January 1 for each year from 1970. No answer past the end of a list.
const FIRST = 1970;
const table = (s: string): Rule<number | null> => {
  const days = s.trim().split(/\s+/).map(Number);
  return (y) => (y - FIRST in days ? utc(y, 1, 1) + days[y - FIRST] * DAY : null);
};
const chineseNewYear = table(`
    36 26 45 33 22 41 30 48 37 27 46 35 24 43 32 50 39 28 47 36 26 45 34 22 40 30 49 37 27 46 35 23 42 31 21 39 28 48 37 25 44 33 22
    40 30 49 38 27 46 35 24 42 31 21 40 28 47 36 25 43 33 22 41 30 49 38 27 45 34 23 42 31 21 40 29 47 36 25 44 32 22 41 31 49 38 27
    45 34 23 42 32 20 39 28 47 35 25 44 33 22 41 30 49 37 26 45 35 23 42 32 21 39 28 47 36 25 44 33 23 40 29 48 37 26 45 35 24 42 31
    20 39`);
const ramadan = table(`
    304 292 281 269 259 248 238 226 216 205 194 182 172 162 151 139 128 118 107 96 85 75 64 52 41 30 20 9 352 342 331 319 309 298 288
    276 266 255 244 233 222 212 201 189 178 168 157 146 135 125 114 102 91 81 70 59 48 38 27 15 4 348 338 326 315 304 293 282 272 261
    250 239 228 217 207 195 185 174 163 152 141 130 120 109 98 87 76 64 54 44 33 22 11 0 343 332 322 311 300 288 277 267 256 245 234
    224 213`);
const endOfRamadan = table(`
    332 321 310 298 287 277 266 255 244 233 223 211 200 190 180 168 157 146 135 124 114 103 93 81 70 59 48 37 27 16 6 348 337 327 317
    305 294 284 273 261 251 240 230 218 207 196 186 174 164 153 143 131 120 109 99 87 77 66 55 43 33 22 12 0 344 333 322 310 300 290
    279 267 256 245 235 224 213 203 192 180 169 159 148 137 127 116 105 93 82 72 62 50 39 29 18 6 350 340 329 317 306 295 285 273 263
    252 241`);
const hanukkah = table(`
    355 345 334 352 341 331 350 337 357 347 336 353 343 333 352 340 359 348 337 355 344 334 353 341 330 350 339 356 346 336 355 342
    332 352 341 358 348 337 355 344 334 353 342 330 349 339 358 345 335 355 344 331 351 340 359 347 337 357 346 334 353 342 331 349
    339 358 347 335 354 344 333 350 340 359 348 336 356 345 333 352 342 331 349 338 358 347 336 354 343 332 351 340 359 348 337 355
    345 334 352 341 330 349 338 357 346 334 354 343 332 350 340 359 348 337 356 344 333 352 341 330 349 338 357 346 335 353 343 332
    351 339`); // the evening it begins

const newYear = on(1, 1),
  christmas = on(12, 25),
  mlk = nth(3, MON, 1),
  presidents = nth(3, MON, 2),
  labor = nth(1, MON, 9),
  columbus = nth(2, MON, 10),
  thanksgiving = nth(4, THU, 11);
const NAMES: Record<string, Rule<number | null>> = {
  'christmas eve': on(12, 24),
  christmas,
  'christmas day': christmas,
  xmas: christmas,
  'boxing day': on(12, 26),
  'orthodox christmas': (y) => utc(y - 1, 12, 25) + julianGap(y - 1),
  'good friday': later(easter, -2),
  'holy saturday': later(easter, -1),
  easter,
  'easter sunday': easter,
  'easter monday': later(easter, 1),
  'orthodox good friday': later(orthodoxEaster, -2),
  'orthodox easter': orthodoxEaster,
  "new year's eve": on(12, 31),
  "new year's day": newYear,
  "new year's": newYear,
  'new year': newYear,
  "chinese new year's eve": later(chineseNewYear, -1),
  'chinese new year': chineseNewYear,
  'lunar new year': chineseNewYear,
  ramadan,
  'end of ramadan': endOfRamadan,
  hanukkah,
  'end of hanukkah': later(hanukkah, 8),
  "valentine's day": on(2, 14),
  "valentine's": on(2, 14),
  "st patrick's day": on(3, 17),
  halloween: on(10, 31),
  'martin luther king day': mlk,
  'mlk day': mlk,
  "presidents' day": presidents,
  "mother's day": nth(2, SUN, 5),
  'memorial day': memorial,
  "father's day": nth(3, SUN, 6),
  juneteenth: on(6, 19),
  'independence day': on(7, 4),
  'labor day': labor,
  'columbus day': columbus,
  'veterans day': on(11, 11),
  thanksgiving,
  'black friday': later(thanksgiving, 1),
};
const plain = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/\s+/g, ' ');
const byName = new Map(Object.entries(NAMES).map(([name, rule]) => [plain(name), rule]));
// Gives a function from a year to that year's date, as UTC milliseconds, or null.
export const findHoliday = (name: string) => byName.get(plain(name));
export const HOLIDAY = `(?:${Object.keys(NAMES)
  .sort((a, b) => b.length - a.length)
  .map((k) => k.replace("'", "['’]?").replace(/ /g, '\\s+'))
  .join('|')})`;

// US federal holidays. One on a weekend is taken on the nearest weekday.
const nearest =
  (rule: Rule): Rule =>
  (y) => {
    const ms = rule(y),
      d = weekday(ms);
    return ms + (d === 0 ? 1 : d === 6 ? -1 : 0) * DAY;
  };
const FEDERAL = [
  nearest(newYear),
  mlk,
  presidents,
  memorial,
  nearest(on(7, 4)),
  labor,
  columbus,
  nearest(on(11, 11)),
  thanksgiving,
  nearest(christmas),
];
const daysOff = new Map<number, Set<number>>();
const federal = (y: number) => {
  let days = daysOff.get(y);
  if (!days) daysOff.set(y, (days = new Set([...FEDERAL, ...(y >= 2021 ? [nearest(on(6, 19))] : [])].map((rule) => rule(y)))));
  return days;
};
export function isPublicHoliday(ms: number) {
  const y = new Date(ms).getUTCFullYear(),
    day = Math.floor(ms / DAY) * DAY;
  if (y < 1971 || y > 2100) return false; // before today's rules began, and far enough ahead
  return federal(y).has(day) || federal(y + 1).has(day); // New Year's Day can be taken on December 31
}
