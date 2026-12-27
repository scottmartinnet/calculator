// Unit table. A value's units are a list of [unit, power]; an alias may stand for a compound such as mph.
export type Dim = Record<string, number>; // what it measures: { L: 1, T: -1 } is a speed
export interface Unit {
  id: string;
  dim: Dim;
  f: number; // how many of the base unit it is; 1 for a currency, whose rate is looked up instead
  one: string;
  many: string;
  time?: boolean;
  off?: number; // where a temperature scale starts, in kelvin
  cur?: string; // currency code
}
export type Term = [unit: Unit, power: number];
type UnitOptions = Partial<Pick<Unit, 'one' | 'many' | 'time' | 'off' | 'cur'>>;

export const units: Record<string, Unit> = {}; // by id
const exact = new Map<string, Term[]>(); // case-sensitive symbols
const loose = new Map<string, Term[]>(); // lower-case names

function add(id: string, dim: Dim, f: number, symbols: string, names = '', opts: UnitOptions = {}) {
  const u: Unit = { id, dim, f, one: id, many: id, ...opts };
  units[id] = u;
  const c: Term[] = [[u, 1]];
  for (const s of symbols.split(',').filter(Boolean)) exact.set(s, c);
  for (const n of names.split(',').filter(Boolean)) loose.set(n, c);
  return u;
}
const alias = (names: string, list: [id: string, power: number][]) => {
  for (const n of names.split(','))
    loose.set(
      n,
      list.map(([id, p]) => [units[id], p]),
    );
};

const L = { L: 1 },
  M = { M: 1 },
  T = { T: 1 },
  V = { L: 3 },
  A = { L: 2 };
const D = 86400;
const time = (id: string, f: number, sym: string, names: string, one: string, many: string) =>
  add(id, T, f, sym, names, { one, many, time: true });
time('ns', 1e-9, 'ns', 'nanosecond,nanoseconds', 'ns', 'ns');
time('µs', 1e-6, 'µs,us', 'microsecond,microseconds', 'µs', 'µs');
time('ms', 1e-3, 'ms', 'millisecond,milliseconds', 'ms', 'ms');
time('s', 1, 's', 'sec,secs,second,seconds', 'second', 'seconds');
time('min', 60, 'min', 'min,mins,minute,minutes', 'minute', 'minutes');
time('h', 3600, 'h', 'hr,hrs,hour,hours', 'hour', 'hours');
time('day', D, 'd', 'day,days', 'day', 'days');
time('workday', D * 1.4, '', 'workday,workdays,weekday,weekdays,business day,business days', 'workday', 'workdays');
time('workhour', (D * 1.4) / 8, '', 'workhour,workhours', 'work hour', 'work hours'); // 8 to a workday
time('night', D, '', 'night,nights', 'night', 'nights');
time('week', 7 * D, 'wk', 'wk,wks,week,weeks', 'week', 'weeks');
time('fortnight', 14 * D, '', 'fortnight,fortnights', 'fortnight', 'fortnights');
time('month', 30.436875 * D, 'mo', 'mo,mos,month,months', 'month', 'months');
time('quarter', 91.310625 * D, '', 'quarter,quarters', 'quarter', 'quarters');
time('year', 365.2425 * D, 'yr', 'yr,yrs,year,years', 'year', 'years');
time('decade', 3652.425 * D, '', 'decade,decades', 'decade', 'decades');
time('century', 36524.25 * D, '', 'century,centuries', 'century', 'centuries');

add('nm', L, 1e-9, 'nm', 'nanometer,nanometers,nanometre,nanometres');
add('µm', L, 1e-6, 'µm,um', 'micrometer,micrometers,micron,microns');
add('mm', L, 1e-3, 'mm', 'mm,millimeter,millimeters,millimetre,millimetres');
add('cm', L, 1e-2, 'cm', 'cm,centimeter,centimeters,centimetre,centimetres');
add('dm', L, 0.1, 'dm', 'decimeter,decimeters');
add('m', L, 1, 'm', 'meter,meters,metre,metres');
add('100km', L, 1e5, '', 'hundredkm'); // the lower half of L/100km
add('km', L, 1000, 'km', 'km,kms,kilometer,kilometers,kilometre,kilometres');
add('in', L, 0.0254, 'in,"', 'inch,inches');
add('ft', L, 0.3048, "ft,'", 'ft,foot,feet');
add('yd', L, 0.9144, 'yd', 'yd,yds,yard,yards');
add('mi', L, 1609.344, 'mi', 'mi,mile,miles');
add('fur', L, 201.168, 'fur', 'furlong,furlongs');
add('ftm', L, 1.8288, 'ftm', 'fathom,fathoms');
add('NM', L, 1852, 'NM,nmi', 'nautical mile,nautical miles');
add('ly', L, 9460730472580800, 'ly', 'light year,light years,light-year,light-years');
add('au', L, 149597870700, 'AU', 'au,astronomical unit,astronomical units');

add('thou', L, 2.54e-5, 'thou', 'thou,mils');
add('Å', L, 1e-10, 'Å,\u212b', 'angstrom,angstroms');

add('ha', A, 1e4, 'ha', 'hectare,hectares');
add('are', A, 100, '', 'ares', { many: 'ares' });
add('acre', A, 4046.8564224, 'ac', 'acre,acres', { many: 'acres' });

add('mL', V, 1e-6, 'mL,ml,cc', 'ml,milliliter,milliliters,millilitre,millilitres');
add('cL', V, 1e-5, 'cL,cl', 'centiliter,centiliters');
add('dL', V, 1e-4, 'dL,dl', 'deciliter,deciliters');
add('L', V, 1e-3, 'L,l', 'liter,liters,litre,litres');
add('kL', V, 1, 'kL,kl', 'kiloliter,kiloliters');
add('ML', V, 1000, 'ML', 'megaliter,megaliters');
const GAL = 0.003785411784;
add('gal', V, GAL, 'gal', 'gal,gallon,gallons');
add('qt', V, GAL / 4, 'qt', 'qt,quart,quarts');
add('pint', V, GAL / 8, 'pt', 'pint,pints', { many: 'pints' });
add('cup', V, GAL / 16, '', 'cup,cups', { many: 'cups' });
add('metric cup', V, 2.5e-4, '', 'metric cup,metric cups', { many: 'metric cups' });
add('fl oz', V, GAL / 128, 'fl oz', 'fl oz,fluid ounce,fluid ounces');
add('tbsp', V, GAL / 256, 'tbsp', 'tbsp,tbsps,tablespoon,tablespoons');
add('tsp', V, GAL / 768, 'tsp', 'tsp,tsps,teaspoon,teaspoons');
for (const [id, f, one, many] of [
  ['imp gal', 1, 'gallon', 'gallons'],
  ['imp qt', 4, 'quart', 'quarts'],
  ['imp pint', 8, 'pint', 'pints'],
  ['imp fl oz', 160, 'fluid ounce', 'fluid ounces'],
] as [string, number, string, string][])
  add(
    id,
    V,
    0.00454609 / f,
    id,
    ['imperial', 'uk', 'british'].flatMap((w) => [`${w} ${one}`, `${w} ${many}`]).join(),
    id === 'imp pint' ? { many: 'imp pints' } : {},
  );
// What these words mean outside the US; written the same way, so a sheet reads the same.
const measure = (list: [id: string, litres: number][]) =>
  new Map(
    list.map(([id, litres]) => [
      units[id],
      add(`${id} (${litres} L)`, V, litres / 1000, '', '', { one: units[id].one, many: units[id].many }),
    ]),
  );
export const systems: Record<string, Map<Unit, Unit>> = {
  imperial: measure([
    ['gal', 4.54609],
    ['qt', 1.1365225],
    ['pint', 0.56826125],
    ['fl oz', 0.0284130625],
    ['tbsp', 0.0177581640625],
    ['tsp', 0.00591938802083333],
  ]),
  metric: measure([
    ['cup', 0.25],
    ['fl oz', 0.03],
    ['tbsp', 0.015],
    ['tsp', 0.005],
  ]),
};
add('barrel', V, 42 * GAL, 'bbl', '', { one: 'barrel', many: 'barrels' }); // of oil; the word alone is ordinary prose, so work() decides
add('bushel', V, 0.03523907016688, 'bsh', 'bushel,bushels', { many: 'bushels' });
add('acre-foot', V, 1233.48183754752, 'af', 'acre foot,acre feet,acre-foot,acre-feet', { many: 'acre-feet' });

add('ng', M, 1e-12, 'ng', 'nanogram,nanograms');
add('mcg', M, 1e-9, 'mcg,µg', 'microgram,micrograms');
add('mg', M, 1e-6, 'mg', 'milligram,milligrams');
add('g', M, 1e-3, 'g', 'gram,grams');
add('kg', M, 1, 'kg', 'kg,kgs,kilo,kilos,kilogram,kilograms');
add('t', M, 1000, 't', 'tonne,tonnes,metric ton,metric tons');
const LB = 0.45359237;
add('oz', M, LB / 16, 'oz', 'oz,ounce,ounces');
add('lb', M, LB, 'lb', 'lb,lbs,pound,pounds');
add('st', M, LB * 14, 'st', 'stone,stones');
add('ton', M, LB * 2000, '', 'ton,tons', { many: 'tons' });
add('long ton', M, 1016.0469088, '', 'long ton,long tons,imperial ton,imperial tons', { many: 'long tons' });
alias('short ton,short tons,us ton,us tons', [['ton', 1]]);
add('gr', M, 6.479891e-5, 'gr', 'grain,grains');
add('oz t', M, 0.0311034768, 'oz t,ozt', 'troy ounce,troy ounces,troy oz,ounces troy');
add('ct', M, 2e-4, 'ct', 'carat,carats');

const B = { B: 1 };
add('bit', B, 1 / 8, 'b', 'bit,bits', { many: 'bits' });
add('B', B, 1, 'B', 'byte,bytes');
(
  [
    ['k', 1e3, 'kilo'],
    ['M', 1e6, 'mega'],
    ['G', 1e9, 'giga'],
    ['T', 1e12, 'tera'],
    ['P', 1e15, 'peta'],
  ] as [string, number, string][]
).forEach(([p, f, n]) => {
  add(p + 'B', B, f, p + 'B', `${p.toLowerCase()}b,${n}byte,${n}bytes`);
  add(p + 'b', B, f / 8, p + 'b', `${n}bit,${n}bits`);
});
(
  [
    ['Ki', 10],
    ['Mi', 20],
    ['Gi', 30],
    ['Ti', 40],
  ] as [string, number][]
).forEach(([p, e]) => add(p + 'B', B, 2 ** e, p + 'B'));

const E = { M: 1, L: 2, T: -2 },
  P = { M: 1, L: 2, T: -3 };
// A unit in several sizes: si('N', force, 'N', 'newton', 'n,µ,m,k,M,G'). Spelled out where the letter means something else.
const SI: Record<string, [size: number, prefix: string]> = {
  n: [1e-9, 'nano'],
  µ: [1e-6, 'micro'],
  m: [1e-3, 'milli'],
  '': [1, ''],
  h: [100, 'hecto'],
  k: [1e3, 'kilo'],
  M: [1e6, 'mega'],
  G: [1e9, 'giga'],
  T: [1e12, 'tera'],
};
const si = (
  sym: string,
  dim: Dim,
  word: string,
  sizes: string,
  { many = word + 's', spelled = false, base = 1 }: { many?: string; spelled?: boolean; base?: number } = {},
) => {
  for (const p of sizes.split(',')) {
    const [f, pre] = SI[p],
      id = spelled ? pre + word : p + sym;
    add(
      id,
      dim,
      f * base,
      spelled ? (/[nµm]/.test(p) ? p + sym + (p === 'µ' ? ',u' + sym : '') : '') : p === 'µ' ? `${id},u${sym}` : id,
      `${pre}${word},${pre}${many}`,
      spelled ? { many: pre + many } : {},
    );
  }
};
add('J', E, 1, 'J', 'joule,joules');
add('kJ', E, 1000, 'kJ', 'kilojoule,kilojoules');
add('MJ', E, 1e6, 'MJ', 'megajoule,megajoules');
add('GJ', E, 1e9, 'GJ', 'gigajoule,gigajoules');
add('TWh', E, 3.6e15, 'TWh', 'twh,terawatt hour,terawatt hours');
add('W⋅min', E, 60, 'W m,W min', 'watt minute,watt minutes');
add('W⋅s', E, 1, 'W s', 'watt second,watt seconds');
add('cal', E, 4.184, 'cal', 'calorie,calories');
add('kcal', E, 4184, 'kcal,Cal,kCal', 'kcal,kilocalorie,kilocalories');
add('Wh', E, 3600, 'Wh', 'watt hour,watt hours');
add('kWh', E, 3.6e6, 'kWh', 'kwh,kilowatt hour,kilowatt hours');
add('MWh', E, 3.6e9, 'MWh', 'megawatt hour,megawatt hours');
add('BTU', E, 1055.05585262, 'BTU', 'btu,btus');
add('therm', E, 105505585.262, '', 'therm,therms');
add('eV', E, 1.602176634e-19, 'eV', 'electronvolt,electronvolts,electron volt,electron volts');
add('W', P, 1, 'W', 'watt,watts');
add('kW', P, 1000, 'kW', 'kw,kilowatt,kilowatts');
add('MW', P, 1e6, 'MW', 'megawatt,megawatts');
add('mW', P, 1e-3, 'mW', 'milliwatt,milliwatts');
add('GW', P, 1e9, 'GW', 'gigawatt,gigawatts');
add('TW', P, 1e12, 'TW', 'terawatt,terawatts');
add('GWh', E, 3.6e12, 'GWh', 'gwh,gigawatt hour,gigawatt hours');
add('hp', P, 745.69987158227, 'hp', 'hp,horsepower');
si('N', { M: 1, L: 1, T: -2 }, 'newton', 'n,µ,m,,k,M,G');
add('lbf', units.N.dim, 4.4482216152605, 'lbf', 'poundforce,pounds force,pound force');
add('kgf', units.N.dim, 9.80665, 'kgf', 'kilogram force,kilograms force,kilogram-force');
add('pdl', units.N.dim, 0.138254954376, 'pdl', 'poundal,poundals');
add('N⋅m', E, 1, 'Nm', 'newton meter,newton meters,newton metre,newton metres');
add('lbf⋅ft', E, 1.3558179483314, '', 'lbfft');
add('lbf⋅in', E, 0.1129848290276, '', 'lbfin');
add('ozf⋅in', E, 0.0070615518142, '', 'ozfin');
const I = { I: 1 },
  volt = { ...P, I: -1 },
  ohm = { ...P, I: -2 },
  charge = { I: 1, T: 1 };
add('V', volt, 1, 'V', 'volt,volts');
add('mV', volt, 1e-3, 'mV', 'millivolt,millivolts');
add('µV', volt, 1e-6, 'µV,uV', 'microvolt,microvolts');
add('MV', volt, 1e6, 'MV', 'megavolt,megavolts');
add('kV', volt, 1e3, 'kV,KV', 'kilovolt,kilovolts');
add('A', I, 1, 'A', 'amp,amps,ampere,amperes');
add('mA', I, 1e-3, 'mA', 'milliamp,milliamps,milliampere,milliamperes');
add('µA', I, 1e-6, 'µA,uA', 'microamp,microamps');
add('kA', I, 1e3, 'kA', 'kiloamp,kiloamps,kiloampere,kiloamperes');
add('MA', I, 1e6, 'MA', 'megaamp,megaamps,megaampere,megaamperes');
add('mΩ', ohm, 1e-3, 'mΩ,m\u2126', 'milliohm,milliohms');
add('µΩ', ohm, 1e-6, 'µΩ,µ\u2126', 'microohm,microohms');
add('Ω', ohm, 1, 'Ω,\u2126', 'ohm,ohms');
add('kΩ', ohm, 1e3, 'kΩ,k\u2126', 'kilohm,kilohms,kiloohm,kiloohms');
add('MΩ', ohm, 1e6, 'MΩ,M\u2126', 'megohm,megohms,megaohm,megaohms');
add('Ah', charge, 3600, 'Ah', 'amp hour,amp hours,ampere hour,ampere hours');
add('mAh', charge, 3.6, 'mAh', 'mah,milliamp hour,milliamp hours,milliampere hour,milliampere hours');
add('µAh', charge, 0.0036, 'µAh,uAh', 'microamp hour,microamp hours,microampere hour,microampere hours');
add('kAh', charge, 3.6e6, 'kAh', 'kiloamp hour,kiloamp hours,kiloampere hour,kiloampere hours');
add('MAh', charge, 3.6e9, 'MAh', 'megaamp hour,megaamp hours,megaampere hour,megaampere hours');
const spelled = { spelled: true },
  SIZES = 'µ,m,,k,M';
si('C', charge, 'coulomb', 'n,µ,m,', spelled);
si('F', { I: 2, T: 4, M: -1, L: -2 }, 'farad', 'n,' + SIZES, spelled);
si('H', { M: 1, L: 2, T: -2, I: -2 }, 'henry', 'n,' + SIZES, spelled);
alias('henries', [['henry', 1]]);
si('S', { I: 2, T: 3, M: -1, L: -2 }, 'siemens', SIZES, { ...spelled, many: 'siemens' });
si('Wb', { M: 1, L: 2, T: -2, I: -1 }, 'weber', SIZES);
si('T', { M: 1, T: -2, I: -1 }, 'tesla', SIZES, spelled);
si('mol', { N: 1 }, 'mole', 'n,µ,m,');
alias('molar', [
  ['mol', 1],
  ['L', -1],
]);
exact.set('mM', [
  [units.mmol, 1],
  [units.L, -1],
]);
const PR = { M: 1, L: -1, T: -2 };
si('Pa', PR, 'pascal', ',h,k,M,G');
alias('kpa', [['kPa', 1]]);
add('bar', PR, 1e5, '', 'bar,bars');
add('mbar', PR, 100, 'mbar', 'mbar,millibar,millibars');
add('psi', PR, 6894.757293168, 'psi', 'psi');
add('ksi', PR, 6894757.293168, 'ksi', 'ksi');
add('Mpsi', PR, 6894757293.168, 'Mpsi');
add('inHg', PR, 3386.389, 'inHg', 'inhg,inches of mercury');
add('mmHg', PR, 133.322387415, 'mmHg', 'mmhg');
add('atm', PR, 101325, 'atm', 'atmosphere,atmospheres');
si('Hz', { T: -1 }, 'hertz', 'n,µ,m,,k,M,G,T', { many: 'hertz' });
for (const id of ['Hz', 'kHz', 'MHz', 'GHz', 'THz']) alias(id.toLowerCase(), [[id, 1]]);
add('°', { R: 1 }, Math.PI / 180, '°', 'deg,degree,degrees');
add('′', { R: 1 }, Math.PI / 10800, '′', 'arcmin,arcmins,arcminute,arcminutes');
add('″', { R: 1 }, Math.PI / 648000, '″', 'arcsec,arcsecs,arcsecond,arcseconds');
add('pc', L, 30856775814913673, '', 'parsec,parsecs');
add('penny', { C: 1 }, 1, '', '', { one: 'penny', many: 'pence' });
add('cent', { C: 1 }, 1, '', '', { one: 'cent', many: 'cents' }); // only for writing "500 cents": typed cents are read as money
add('rev', { R: 1 }, 2 * Math.PI, 'rev', 'rev,revs,revolution,revolutions,rotation,rotations');
add('turn', { R: 1 }, 2 * Math.PI, '', 'turn,turns,revolution,revolutions', { many: 'turns' });
add('rad', { R: 1 }, 1, 'rad', 'radian,radians');

add('K', { K: 1 }, 1, '', 'kelvin', { off: 0 });
add('°C', { K: 1 }, 1, 'C,°C,℃,degC', 'celsius,degrees celsius,degrees c', { off: 273.15 });
add('°F', { K: 1 }, 5 / 9, 'F,°F,℉,degF', 'fahrenheit,degrees fahrenheit,degrees f', { off: (459.67 * 5) / 9 });

alias('mph', [
  ['mi', 1],
  ['h', -1],
]);
add('bpm', { T: -1 }, 1 / 60, 'bpm', 'beats per minute');
alias('kph,kmh', [
  ['km', 1],
  ['h', -1],
]);
alias('mpg', [
  ['mi', 1],
  ['gal', -1],
]);
alias('rpm', [
  ['rev', 1],
  ['min', -1],
]);
add('px', { PX: 1 }, 1, 'px', 'px,pixel,pixels');
add('em', { PX: 1 }, 16, 'em', 'em,ems');
add('rem', { PX: 1 }, 16, 'rem', 'rem');
add('type point', { PX: 1 }, 4 / 3, '', 'type point', { one: 'pt', many: 'pt' }); // "pt" is a pint, so work() decides
alias('ppi,dpi', [
  ['px', 1],
  ['in', -1],
]);
add('frame', { F: 1 }, 1, '', 'frame,frames', { many: 'frames' });
alias('fps', [
  ['frame', 1],
  ['s', -1],
]);
alias('rps', [
  ['rev', 1],
  ['s', -1],
]);
alias('knot,knots,kn', [
  ['NM', 1],
  ['h', -1],
]);
for (const [n, u] of [
  ['kbit', 'kb'],
  ['Mbit', 'Mb'],
  ['Gbit', 'Gb'],
  ['Tbit', 'Tb'],
])
  alias(`${n.toLowerCase()},${n.toLowerCase()}s`, [[u, 1]]);
exact.set('kb', [[units.kB, 1]]); // typed small, kb is kilobytes, as mb and gb are
alias('bps', [
  ['bit', 1],
  ['s', -1],
]);
alias('kbps', [
  ['kb', 1],
  ['s', -1],
]);
alias('mbps', [
  ['Mb', 1],
  ['s', -1],
]);
alias('gbps', [
  ['Gb', 1],
  ['s', -1],
]);
exact.set('Mbps', [
  [units.Mb, 1],
  [units.s, -1],
]);
exact.set('Gbps', [
  [units.Gb, 1],
  [units.s, -1],
]);
for (const id of ['nm', 'µm', 'mm', 'cm', 'm', 'km', 'in', 'ft', 'yd', 'mi']) {
  const u = units[id];
  exact.set(id + '2', [[u, 2]]);
  exact.set(id + '3', [[u, 3]]);
  alias(`sq${id},sq ${id}`, [[id, 2]]);
  alias(`cu${id},cu ${id}`, [[id, 3]]);
}
for (const [k, c] of [...loose]) {
  if (c.length === 1 && c[0][1] === 1 && c[0][0].dim.L === 1 && !c[0][0].dim.M && /er|re|foot|feet|inch|yard|mile/.test(k)) {
    for (const sq of ['square ', 'sq ', 'sq. ']) loose.set(sq + k, [[c[0][0], 2]]);
    loose.set('cubic ' + k, [[c[0][0], 3]]);
  }
}

// Currencies: the factor to US dollars comes from live rates, never from here.
export const symbols: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  INR: '₹',
  KRW: '₩',
  ILS: '₪',
  AUD: 'A$',
  CAD: 'C$',
  NZD: 'NZ$',
  HKD: 'HK$',
  SGD: 'S$',
  BRL: 'R$',
  TWD: 'NT$',
};
export const CODES =
  'USD EUR GBP JPY INR KRW ILS AUD CAD NZD HKD SGD BRL CHF CNY CZK DKK HUF IDR ISK MXN MYR NOK PHP PLN RON SEK THB TRY ZAR RUB'.split(' ');
for (const c of CODES) add(c, { $: 1 }, 1, c, /^(ALL|TRY|RON|PHP)$/.test(c) ? '' : c.toLowerCase(), { cur: c });
// The rest are known by code, by full name and, where only one currency has it, by the last word of the name: baht, dong, naira.
export const CRYPTO = 'BTC ETH ADA AVAX BCH DOT ETC LTC POL SOL USDT USDC XLM XRP XAU XAG XPT XPD'.split(' ');
const OTHER =
  'AED AFN ALL AMD ANG AOA ARS AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BSD BTN BWP BYN BZD CDF CLP COP CRC CUP CVE DJF DOP DZD EGP ERN ETB FJD FKP GEL GGP GHS GIP GMD GNF GTQ GYD HNL HTG IMP IQD IRR JEP JMD JOD KES KGS KHR KMF KPW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MZN NAD NGN NIO NPR OMR PAB PEN PGK PKR PYG QAR RSD RWF SAR SBD SCR SDG SHP SLE SOS SRD SSP STN SVC SYP SZL TJS TMT TND TOP TTD TWD TZS UAH UGX UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF YER ZMW ZWG'.split(
    ' ',
  );
for (const c of [...OTHER, ...CRYPTO])
  add(c, { $: 1 }, 1, c, /^(ALL|CUP|TOP|PEN|MAD|BAM|BOB|COP|MOP|GEL|SOS|LAK|MUR|DOT|SOL|POL|ADA)$/.test(c) ? '' : c.toLowerCase(), {
    cur: c,
  });
const money = (c: string, n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: c, currencyDisplay: 'name', maximumFractionDigits: 0 })
    .formatToParts(n)
    .find((p) => p.type === 'currency')!
    .value.toLowerCase();
const lastWords = new Map<string, string | null>();
for (const c of [...CODES, ...OTHER])
  for (const name of new Set([money(c, 1), money(c, 2)])) {
    if (!loose.has(name)) alias(name, [[c, 1]]);
    const w = name.split(' ').at(-1)!;
    lastWords.set(w, lastWords.has(w) && lastWords.get(w) !== c ? null : c);
  }
for (const [w, c] of lastWords)
  if (c && !loose.has(w) && /^\p{L}{4,}$/u.test(w) && !/^(real|units?|rights|gold)$/.test(w)) alias(w, [[c, 1]]);
alias('dirham,dirhams', [['AED', 1]]);
alias('riyal,riyals', [['SAR', 1]]);
alias('ruble,rubles,rouble,roubles', [['RUB', 1]]);
alias('krona,kronor', [['SEK', 1]]);
alias('bitcoin,bitcoins', [['BTC', 1]]);
alias('ether,ethereum', [['ETH', 1]]);
for (const [n, c] of Object.entries({
  dollar: 'USD',
  buck: 'USD',
  euro: 'EUR',
  yen: 'JPY',
  rupee: 'INR',
  peso: 'MXN',
  franc: 'CHF',
  yuan: 'CNY',
}))
  alias(`${n},${n}s`, [[c, 1]]);
alias('quid,british pounds,pounds sterling', [['GBP', 1]]);
const bySymbol = Object.entries(symbols)
  .map(([c, s]): [symbol: string, unit: Unit] => [s, units[c]])
  .concat(
    [
      ['US$', 'USD'],
      ['JP¥', 'JPY'],
      ['CN¥', 'CNY'],
      ['CA$', 'CAD'],
      ['AU$', 'AUD'],
      ['₽', 'RUB'],
      ['₫', 'VND'],
      ['฿', 'THB'],
      ['₴', 'UAH'],
      ['₦', 'NGN'],
      ['₺', 'TRY'],
      ['₱', 'PHP'],
      ['₿', 'BTC'],
    ].map(([k, c]): [string, Unit] => [k, units[c]]),
  )
  .sort((a, b) => b[0].length - a[0].length);
export const currencyAt = (s: string) => {
  const hit = bySymbol.find(([k]) => s.startsWith(k));
  return hit && { unit: hit[1], len: hit[0].length };
};

// A value's unit in words, such as "nautical miles per hour"; null when it is written out or familiar already.
const FAMILIAR = new Set('kg g mg km m cm mm mi ft in yd lb oz L mL h min s %'.split(' ')),
  POWER: Record<number, string> = { 2: 'square ', 3: 'cubic ' };
const OWN: Record<string, string[]> = Object.fromEntries(
  Object.entries({
    BTC: 'bitcoin',
    ETH: 'ether',
    XAU: 'troy ounce of gold|troy ounces of gold',
    XAG: 'troy ounce of silver|troy ounces of silver',
    XPT: 'troy ounce of platinum|troy ounces of platinum',
    XPD: 'troy ounce of palladium|troy ounces of palladium',
    '100km': '100 kilometers',
    KiB: 'kibibyte|kibibytes',
    MiB: 'mebibyte|mebibytes',
    GiB: 'gibibyte|gibibytes',
    TiB: 'tebibyte|tebibytes',
    psi: 'pound per square inch|pounds per square inch',
    ksi: 'thousand pounds per square inch',
    Mpsi: 'million pounds per square inch',
    lbf: 'pound of force|pounds of force',
    'lbf⋅ft': 'pound-foot|pound-feet',
    'lbf⋅in': 'pound-inch|pound-inches',
    'ozf⋅in': 'ounce-inch|ounce-inches',
    BTU: 'British thermal unit|British thermal units',
    st: 'stone',
    ton: 'short ton|short tons',
    'long ton': 'long ton|long tons',
    K: 'kelvin',
    '°C': 'degree Celsius|degrees Celsius',
    '°F': 'degree Fahrenheit|degrees Fahrenheit',
  }).map(([k, v]) => [k, v.includes('|') ? v.split('|') : [v, v]]),
);
// The words for each unit on its own.
function wordsFor() {
  const out = new Map<Unit, string[]>();
  for (const [k, c] of loose) if (c.length === 1 && c[0][1] === 1) out.set(c[0][0], [...(out.get(c[0][0]) || []), k]);
  return out;
}
let called: Map<Unit, string[]> | undefined;
export function fullName(us: Term[], home?: string): string | null {
  const words = (called ??= wordsFor());
  if (us.every(([u, p]) => (u.time && u.one !== u.many) || (p === 1 && us.length === 1 && (FAMILIAR.has(u.id) || u.cur === home))))
    return null;
  const name = (u: Unit, many: boolean): string => {
    if (u.id.includes(' (')) return name(units[u.id.split(' (')[0]], many); // another country's gallon, cup or spoon
    if (OWN[u.id]) return OWN[u.id][+many];
    if (u.cur)
      return CRYPTO.includes(u.cur)
        ? u.cur
        : new Intl.NumberFormat('en-US', { style: 'currency', currency: u.cur, currencyDisplay: 'name' })
            .formatToParts(many ? 2 : 1)
            .find((p) => p.type === 'currency')!.value;
    const all = words.get(u) || [],
      ones = all.filter((x) => all.includes(`${x}s`) || all.includes(`${x}es`)),
      one = ones.reduce((a, b) => (b.length > a.length ? b : a), '') || all.filter((x) => x.length > 3).at(0) || u.one;
    return !many ? one : all.includes(`${one}s`) ? `${one}s` : all.includes(`${one}es`) ? `${one}es` : one;
  };
  const say = ([u, p]: Term, many: boolean) =>
      u.time && POWER[Math.abs(p)]
        ? `${name(u, many)} ${Math.abs(p) === 2 ? 'squared' : 'cubed'}`
        : (POWER[Math.abs(p)] || '') + name(u, many),
    top = us.filter(([, p]) => p > 0),
    low = us.filter(([, p]) => p < 0);
  const said = [top.map((x, i) => say(x, i === top.length - 1)).join(' '), ...low.map((x) => `per ${say(x, false)}`)].join(' ').trim();
  return us.length === 1 && [us[0][0].many, us[0][0].id].includes(said) ? null : said;
}

export const findUnit = (w: string) => exact.get(w) || loose.get(w.toLowerCase());

// Every unit by kind, for the reference list: [{ kind, units: [[name, symbol], …] }]
const KINDS: [kind: string, dim: Dim | null][] = [
  ['Length', L],
  ['Area', A],
  ['Volume', V],
  ['Weight', M],
  ['Time', T],
  ['Temperature', { K: 1 }],
  ['Speed', null],
  ['Data', B],
  ['Energy', E],
  ['Power', P],
  ['Force', units.N.dim],
  ['Pressure', PR],
  ['Frequency', { T: -1 }],
  ['Angle', { R: 1 }],
  ['Voltage', volt],
  ['Current', I],
  ['Resistance', ohm],
  ['Battery and charge', charge],
  ['Capacitance', units.farad.dim],
  ['Inductance', units.henry.dim],
  ['Conductance', units.siemens.dim],
];
type UnitRow = [name: string, symbol: string];
export function unitList() {
  const names = wordsFor(),
    kindOf = (d: Dim) =>
      JSON.stringify(
        Object.entries(d)
          .filter(([, p]) => p)
          .sort(),
      );
  const all = Object.values(units).filter((u) => !u.cur && !/\(|100km/.test(u.id)),
    left = new Set(all);
  const row = (u: Unit): UnitRow => {
    left.delete(u);
    const n = names.get(u) || [],
      one = n.filter((x) => n.includes(`${x}s`) || n.includes(`${x}es`)),
      name = one.reduce((a, b) => (b.length > a.length ? b : a), '') || n.find((x) => x.length > 3 && /[aeiou]/.test(x)) || u.id;
    return [name, u.id === name || (u.time && u.one === name) ? '' : u.id];
  };
  const out: { kind: string; units: UnitRow[] }[] = KINDS.map(([kind, d]) => ({
    kind,
    units: d
      ? all.filter((u) => kindOf(u.dim) === kindOf(d)).map(row)
      : [
          ['miles per hour', 'mph'],
          ['kilometers per hour', 'km/h'],
          ['meters per second', 'm/s'],
          ['knots', 'knots'],
        ],
  }));
  out.push({ kind: 'Other units', units: [...left].map(row) });
  out.push({
    kind: 'Currencies',
    units: [...CODES, ...OTHER, ...CRYPTO].map((c) => [
      CRYPTO.includes(c)
        ? {
            BTC: 'bitcoin',
            ETH: 'ether',
            XAU: 'gold (troy ounce)',
            XAG: 'silver (troy ounce)',
            XPT: 'platinum (troy ounce)',
            XPD: 'palladium (troy ounce)',
          }[c] || c
        : money(c, 2),
      c,
    ]),
  });
  return out;
}
