import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculate,
  sheetTotal,
  lastTotal,
  rangeTotal,
  lineRefs,
  bare,
  type Format,
  type Kind,
  type Options,
  type Rates,
  type Spans,
  type System,
} from '../src/engine.ts';
import { fullName } from '../src/units.ts';
import type { Region } from '../src/numbers.ts';

const opts = { now: new Date('2026-12-26T15:00:00Z'), zone: 'America/New_York', rates: { EUR: 0.9 } };
const answers = (src: string) => calculate(src, opts).results.map((r) => r.text ?? null);
type Cases = [line: string, answer: string | null][];
const each = (cases: Cases) => {
  for (const [q, a] of cases) assert.equal(answers(q)[0], a, q);
};

test('statements feed later statements', () => {
  assert.deepEqual(answers('rent = $2000\nmonthly cost = rent + $150\nmonthly cost × 12'), ['$2,000.00', '$2,150.00', '$25,800.00']);
  assert.deepEqual(answers('rent = $2500\nmonthly cost = rent + $150\nmonthly cost × 12').at(-1), '$31,800.00');
});
test('a line only sees statements above it', () => assert.equal(answers('rent × 2\nrent = 5')[0], null));
test('totals stop at headings and earlier totals', () => {
  assert.deepEqual(answers('5\n# Food\n10\n20\ntotal\n1\ntotal'), ['5', null, '10', '20', '30', '1', '1']);
  assert.deepEqual(answers('$10\n$20\n10%\ntotal').at(-1), '$33.00');
});
test('a longer sheet: headings, subtotals, discounts and running balances', () => {
  const last = (s: string) => answers(s).at(-1);
  assert.equal(last('Income = $6,200\n## Housing\nRent $1,850\nPower $95\nhousing ='), '$1,945.00');
  assert.equal(last('$1,140\n$3,300\nsubtotal\nDiscount 10%\ntotal'), '$3,996.00');
  assert.equal(last('Lamp $50\n20% off\ntotal'), '$40.00');
  assert.equal(last('$13.25\nsubtotal\nCoupon -$2\ntotal'), '$11.25');
  assert.equal(last('$100\nsubtotal\nTax $8\ntotal'), '$108.00');
  assert.equal(last('$20\n$30\nsubtotal\n$100\n$50\nsubtotal\ntotal'), '$200.00');
  assert.equal(last('$24.48\ntotal\n8% of total\ntotal + 8%'), '$26.44');
  assert.equal(last('$24\ntotal\n25% of total\ntotal'), '$30.00');
  assert.equal(last('$20\n$35\n$15\ntotal / 3\nAlice = total / 3'), '$23.33');
  assert.equal(last('$3.50\n$4.50\ntotal\naverage'), '$4.00');
  assert.equal(last('Invoice 2\nDesign $1,140\nBuild $3,300\nsubtotal'), '$4,440.00');
  assert.deepEqual(answers('Balance $1,000\n+ $250\n- $75.50\n+ 2%\nbalance =').slice(1), [
    '$1,250.00',
    '$1,174.50',
    '$1,197.99',
    '$1,197.99',
  ]);
  assert.deepEqual(answers('$100\ntotal\n- 10%\n+ 8%\ntotal').slice(2), ['$90.00', '$97.20', '$97.20']);
  assert.deepEqual(answers('$100\n- $20\n+ $5\ntotal'), ['$100.00', '-$20.00', '$5.00', '$85.00']);
  assert.equal(last('$100\ntotal\n- Milk $3'), '-$3.00');
  assert.equal(last('loan = $20,000\nrate = 6%\nyears = 5\nloan over years at rate'), '$26,764.51');
  assert.equal(last('$50\n$60\ntax = 10%\ntotal + tax'), '$121.00');
  assert.equal(last('Food: $50\nTip: 20%\nTotal:'), '$60.00');
  assert.equal(last('$5\nsubtotal\n$6\nsubtotal\ngrand total'), '$11.00');
  assert.equal(last('A 90\nB 80\nC 70\naverage'), '80');
  const corner = (s: string) => {
    const r = calculate(s, opts).results;
    return sheetTotal(r, 'total', opts);
  };
  assert.equal(corner('$20\n$35\n$15\ntotal / 3\nAlice = total / 3'), '$70.00');
  assert.equal(corner('$100\nsubtotal\n$200\nsubtotal\ntotal'), '$300.00');
  assert.equal(corner('$24.48\ntotal\n8% of total\ntotal + 8%'), '$26.44');
});
test('entries with other numbers in them', () => {
  each([
    ['3 beers $24', '$24.00'],
    ['3 x Soda $1.99', '$5.97'],
    ['12/25 $45', '$45.00'],
    ['3/20/2027 Dinner $45', '$45.00'],
    ['1. Rent $900', '$900.00'],
    ['1. Walk 5 km', '5 km'],
    ['Dec 1 - 45 miles', '45 mi'],
    ['2 lbs chicken $4.99/lb', '$9.98'],
    ['$5,000 bonus after 30% tax', '$3,500.00'],
    ['$1,200 rent, $80 internet', '$1,280.00'],
    ['paid $50, got $12 back', null],
    ['was $50, now $40', null],
    ['Apt 4 rent $900', '$900.00'],
    ['Laptop – $1,299', '$1,299.00'],
    ['Paint (2 gal) $64', '$64.00'],
    ['45m + 1h', '1 hour 45 minutes'],
    ['100 – 20', '80'],
    ['$45 1/2', '$45.50'],
    ['3 beers at $6', '$18.00'],
  ]);
  assert.equal(answers('Task A: 2h 30m\nTask B: 45m\ntotal').at(-1), '3 hours 15 minutes');
  assert.equal(answers('$100\n$20\ntotal less 15%').at(-1), '$102.00');
});
test('sums after a phrase, and values said with a word', () => {
  each([
    ['$6,000 after 4 years at 3.5% - $6,000', '$885.14'],
    ['$6,000 after 4 years at 3.5% / 3', '$2,295.05'],
    ['monthly payment on $300,000 over 30 years at 6% + $450', '$2,248.65'],
    ['$450 + monthly payment on $300,000 over 30 years at 6%', '$2,248.65'],
    ['2.1 rounded up × 5', '15'],
    ['26.2 miles / 2:45:30', '9.5 mph'],
    ['quarter of Mar 3 2027', '1'],
    ['week 12 of 2027', 'March 22, 2027'],
    ['2^10 bytes in KB', '1.02 kB'],
    ['now $60', '$60.00'],
    ['7 US tons in kg', '6,350.29 kg'],
    ['500 min in hours minutes', '8 hours 20 minutes'],
    ['from 60 to 80 in %', '33.33%'],
    ['$10,000 at 4.5% compounded monthly for 1 year', '$10,459.40'],
    ['$150 × nights Dec 28 to Jan 3', '$900.00'],
    ['350 miles 65 mph', '5.38 hours'],
    ['3 sets of 10 at 135 lb', '4,050 lb'],
    ['$4.99 for 12 oz', '$4.99'],
    ['December 28, 5:00 pm', 'December 28, 5:00 pm'],
    ['300 K + 5 K', '305 K'],
    ['2 mondays from now', 'January 4, 2027'],
  ]);
  const last = (s: string) => answers(s).at(-1);
  assert.equal(last('salary = $85,000/year\nsalary per month'), '$7,083.33/month');
  assert.equal(last('tax = 8.25%\nitem = $49.99\nitem with tax'), '$54.11');
  assert.equal(last('bill = $84.50\ntip = 20%\npeople = 4\nbill + tip split people ways'), '$25.35');
  assert.equal(last('cost = $85\npeople = 5\ncost per person'), '$17.00');
  assert.equal(last('people = 5\nfee = $17 per person\nfee per person'), '$17.00');
  assert.equal(last('miles = 340\ncost = $34\ncost per mile'), '$0.10');
  assert.equal(last('c = 25\ntemp = 25 °C\ntemp in F'), '77°F');
  assert.deepEqual(answers('$40\n$60\ntotal\n$500 - total\n$500 - total').slice(-2), ['$400.00', '$400.00']);
  assert.equal(last('$64\n$12\ntax 8% on total\ntotal'), '$82.08');
  assert.deepEqual(answers('rate = $95/hour\n6 hours\n7.5 hours\nhours =\nhours × rate').slice(-2), ['13.5 hours', '$1,282.50']);
  assert.equal(last('a = $400\nb = $450\nb vs a as %'), '112.5%');
  assert.equal(last('profit = $12,000\nprofit split 60/40'), '$7,200.00 and $4,800.00');
  assert.deepEqual(answers('$10\n$20\ntotal\nsavings = $100\nsavings - total\ntotal - savings\nsavings - total').slice(-3), [
    '$70.00',
    '-$70.00',
    '$70.00',
  ]);
  assert.deepEqual(answers('$20\n$30\nbudget = $100\nbudget - total').slice(-1), ['$50.00']);
  assert.deepEqual(answers('rent = $900\nfood = $300\nrent / total as %\ntotal - rent').slice(-2), ['75%', '$300.00']);
  assert.equal(last('rate = $189/night\nnights = 4\nrate × nights'), '$756.00');
  assert.equal(last('rate = $42/hour\nhours = 40\novertime = 5\nhours × rate + overtime × rate × 1.5'), '$1,995.00');
  assert.equal(last('wears = 80\n$120 / 80 wears'), '$1.50');
  assert.equal(last('sales = $48,000\n6% of sales over $40,000'), '$480.00');
  assert.equal(last('a = $6,500\nsubtotal = a + $6,225\n10% of subtotal'), '$1,272.50');
  assert.equal(last('x = 6\ny = 3\nx/y ='), '2');
  assert.equal(last('price/unit = $3\nprice/unit × 5'), '$15.00');
  assert.equal(last('max = 100\nmax(3, 4)'), '4');
  assert.equal(last('Party of 6\nBill $300\nTip 20%\ntotal'), '$360.00');
  assert.equal(last('* Milk $3\n* Eggs $4\n* $5\ntotal'), '$12.00');
  assert.equal(last('1. 45\n2. 67\ntotal'), '112');
  assert.equal(last('adults = 2\n2 adults at $25'), '$50.00');
  assert.equal(last('$1,200\n$1,350\naverage\ntotal'), '$2,550.00');
});
test('every size of number shows itself, named or not', () => {
  for (const u of ['$', '€', '¥', '', '%', ' km', ' kg', ' hours', ' GB', '/month'])
    for (let e = -2; e < 15; e++)
      for (const d of ['1', '2.5', '9.99', '1.234567']) {
        const n = Number(d + 'e' + e),
          t =
            (/^[$€¥]/.test(u) ? u : '') +
            n.toFixed(Math.max(0, 6 - e)).replace(/\.?0+$/, (r) => (r.includes('.') ? '' : r)) +
            (/^[$€¥]/.test(u) ? '' : u === '/month' ? ' km/month' : u);
        for (const line of [t, `x = ${t}`, `x: ${t}`]) {
          const r = calculate(line, opts).results[0],
            shown = Number((r.text || '').replace(/[^\d.e-]/g, ''));
          if (u === ' hours' || u === ' kg' || u === ' GB') {
            assert.ok(r.text && !/^0\b(?!\.)/.test(r.text), line);
            continue;
          }
          if (n >= 1) assert.ok(Math.abs(shown / n - 1) < 0.02 || (u === '¥' && Math.abs(shown - n) <= 0.5), `${line} shows ${r.text}`);
        }
      }
});
test('pay, margins and sizes follow the usual convention', () => {
  each([
    ['40% margin on $40', '$66.67'],
    ['$40 with 40% margin', '$66.67'],
    ['20% markup on $40', '$48.00'],
    ['margin on $40 cost and $60 price', '33.33%'],
    ['$95,000/year in $/hour', '$45.67/hour'],
    ['$25/hour in $/year', '$52,000.00/year'],
    ['$25/hour in $/day', '$200.00/day'],
    ['$1,000/week in $/month', '$4,333.33/month'],
    ['$10/day × 1 year', '$3,650.00'],
    ['$5,000/quarter in $/year', '$20,000.00/year'],
    ['$25/hour × 3 hours', '$75.00'],
    ['100 km/day in km/week', '700 km/week'],
    ['12 x 14 ft', '168 ft²'],
    ['12 by 14 ft', '168 ft²'],
    ['10 x 12 x 8 ft', '960 ft³'],
    ['12 × 14 ft', '168 ft'],
    ['4 x 100 m', '400 m'],
    ['6 x 8 oz', '48 oz'],
  ]);
  assert.equal(answers('$120\nTax 8%\nTip 18%\ntotal').at(-1), '$151.20');
  assert.equal(answers('$100\nDiscount 20%\nDiscount 10%\nTax 10%\ntotal').at(-1), '$79.20');
});
test('dates written other ways', () =>
  each([
    ['3/20/2027 + 1 day', 'March 21, 2027'],
    ['20/3/2027 + 1 day', 'March 21, 2027'],
    ['2027/3/20 + 1 day', 'March 21, 2027'],
    ['days from Dec 28 to Jan 3', '6 days'],
  ]));
test('previous answer', () => {
  assert.deepEqual(answers('10\n+ 5\nprev × 2'), ['10', '15', '30']);
});
test('tags', () => assert.equal(answers('$30 lunch #food\n$9 bus #travel\n$20 dinner #food\ntotal of #food').at(-1), '$50.00'));
test('a tag total is not counted twice', () => assert.equal(answers('$30 a #food\n$20 b #food\ntotal of #food\ntotal').at(-1), '$50.00'));
test('plain arithmetic', () =>
  each([
    ['0.1 + 0.2', '0.3'],
    ['-2^2', '-4'],
    ['2(3+4)', '14'],
    ['1,234.56 * 2', '2,469.12'],
    ['3 x 4', '12'],
    ['0x1F', '31'],
    ['17 mod 5', '2'],
    ['5!', '120'],
  ]));
test('a variable next to a number multiplies', () => {
  assert.equal(answers('x = 3\nx^2 + 2x').at(-1), '15');
  assert.equal(answers('x = 3\n3 x 4').at(-1), '12');
});
test('a variable named like a unit does not break units', () =>
  assert.deepEqual(answers('m = 5\n10 km in m\nm × 2'), ['5', '10,000 m', '10']));
test('rates bind to their number', () =>
  each([
    ['300 miles / 30 mpg × $3.50/gal', '$35.00'],
    ['12 ft x 15 ft', '180 ft²'],
    ['$4/sqft × (12 ft × 15 ft)', '$720.00'],
    ['100 W × 5 hours/day × 30 days × $0.15/kWh', '$2.25'],
    ['4 nights at $135', '$540.00'],
    ['$25/hour * 40 hours/week in $/year', '$52,000.00/year'],
    ['24 bottles a day × 2 days', '48'],
  ]));
test('words are ignored, prose stays blank', () =>
  each([
    ['lunch $45 + 20% tip', '$54.00'],
    ['call mum today', null],
    ['buy milk', null],
    ['', null],
  ]));
test('loans', () => each([['monthly payment on $300,000 over 30 years at 6%', '$1,798.65']]));
test('dates', () =>
  each([
    ['today + 90 days', 'March 26, 2027'],
    ['days until December 31', '5 days'],
    ['3pm + 90 minutes', '4:30 pm'],
    ['3pm in London', '8:00 pm'],
    ['January 31 2027 + 1 month', 'February 28, 2027'],
  ]));
test('conversions', () =>
  each([
    ['72 F in C', '22.22°C'],
    ['6 ft 2 in in cm', '187.96 cm'],
    ['5\'10" in cm', '177.8 cm'],
    ['$20 in euros', '€18.00'],
  ]));
test('mistakes explain themselves and never throw', () => {
  const r = calculate('10/0\n3 kg + 2 m\n50 USD in CHF\n3 +* 4\n=\n%\n$\n#x\n(\n^', opts).results;
  assert.deepEqual(
    r.slice(0, 3).map((x) => x.error),
    ["can't divide by zero", "can't add kg and m", 'no exchange rate for CHF'],
  );
  assert.ok(r.every((x) => !x.text));
});
test('every prefix of a line is safe to type', () => {
  for (const l of [
    'price = $1,200.50 / 3 people',
    'days between 12 April and 9 July',
    'if 3 > 2 then x = 5 else x = 6',
    '$2,500 for 4 years at 5% compounding monthly',
    '7pm Denver in Madrid',
    'sqrt(16) + max(1, 2)',
    '20 minutes is to 2 hours as what is to 90 seconds',
  ])
    for (let i = 0; i <= l.length; i++) calculate(l.slice(0, i), opts);
});

test('linked answers follow their line, not its position', () => {
  const run = (src: string, ids: number[]) => calculate(src, { ...opts, ids }).results;
  assert.equal(run('10\n⟦1⟧ × 3', [1]).at(-1)!.text, '30');
  assert.equal(run('5\n10\n⟦1⟧ × 3', [0, 1])[2].text, '30');
  assert.ok(run('⟦1⟧ × 3\n10', [0, 1])[0].error);
});
test('answer formatting is display only', () => {
  const r = calculate('10 / 3\nprev × 3\n3,300,000\n$386,800,000\n999,999', {
    ...opts,
    formats: [{ dp: 2 }, {}, { short: true }, { short: true }, { short: true }],
  }).results;
  assert.deepEqual(
    r.map((x) => x.text),
    ['3.33', '10', '3.3M', '$386.8M', '1M'],
  );
});
test('names from the definitions sheet are available and can be overridden', () => {
  const { vars } = calculate('discount = 10%', opts);
  const r = calculate('$50 - discount\ndiscount = 20%\n$50 - discount', { ...opts, globals: vars }).results;
  assert.deepEqual(
    r.map((x) => x.text),
    ['$45.00', '20%', '$40.00'],
  );
});
test('interest on a loan', () =>
  each([
    ['daily interest on $12,000 over 5 years at 5%', '$0.87'],
    ['monthly interest on $12,000 over 5 years at 5%', '$26.45'],
    ['annual interest on $12,000 over 5 years at 5%', '$317.46'],
    ['total interest on $12,000 over 5 years at 5%', '$1,587.29'],
  ]));
test('a date without a year is the one that makes sense', () =>
  each([
    ['today to Jan 15', '2 weeks 6 days'],
    ['days until Jan 15', '20 days'],
    ['days since Dec 31', '360 days'],
    ['days between Nov 10 and Feb 3', '85 days'],
    ['March 4 - April 2', '4 weeks 1 day'],
    ['today to Jan 15 2026', '11 months 1 week 4 days'],
    ['days until Christmas', '364 days'],
  ]));
test('holidays', () =>
  each([
    ['Easter 2027', 'March 28, 2027'],
    ['Orthodox Easter 2027', 'May 2, 2027'],
    ['Ramadan 2026', 'February 18'],
    ['Chinese New Year 2030', 'February 3, 2030'],
    ['Memorial Day 2027', 'May 31, 2027'],
    ['Hanukkah 2026', 'December 4'],
    ['Thanksgiving 2026', 'November 26'],
    ['Chinese New Year 2027', 'February 6, 2027'],
    ['3 days before Christmas', 'December 22'],
    ['Christmas dinner $80', '$80.00'],
  ]));
test('a cancelled ratio can be shown as a rate', () =>
  each([
    ['6 hours / 3 days as hour/day', '2 hours/day'],
    ['5 as hour/day', '5 hours/day'],
  ]));
test('income tax gives no number', () =>
  each([
    ['income tax on $70k in Canada', null],
    ['income tax $500', '$500.00'],
  ]));
test('pace and growth', () =>
  each([
    ['8 km in 44 min', '05:30/km'],
    ['6 mi in 51 min', '08:30/mi'],
    ['15k after 8 months at 4% per month', '20,528.535756079'],
    ['time from 12k to 48k at 8% growth per month', '18.01 months'],
    ['time from $15k to $30k at $3k every month in months', '5 months'],
    ['growth per day from 8k to 10k over 2 weeks', '1.61%'],
  ]));
test('electrical, fuel and torque units', () =>
  each([
    ['12 V × 3 A', '36 W'],
    ['60 W / 12 V', '5 A'],
    ['5000 mAh × 3.7 V', '18.5 Wh'],
    ['1.21 GW in MW', '1,210 MW'],
    ['500 mW in W', '0.5 W'],
    ['3000 rpm × 5 min', '15,000 rev'],
    ['30 mpg in L/100km', '7.84 L/100km'],
    ['7 L/100km × 250 km', '17.5 L'],
    ['100 Nm in lb-ft', '73.76 lbf⋅ft'],
    ['100 W × 5 hours/day × 30 days × $0.15/kWh', '$2.25'],
  ]));
test('a name with nothing after it takes the subtotal', () =>
  assert.deepEqual(answers('$20\n$30\nx =\nx × 2'), ['$20.00', '$30.00', '$50.00', '$100.00']));
test('units defined in a sheet', () => {
  assert.equal(answers('1 crate = 12 lb\n60 lb in crates').at(-1), '5 crates');
  assert.equal(answers('signup = new unit\n2 signups/second × 5 minutes').at(-1), '600 signups');
  assert.equal(answers('3 crates in kg')[0], null); // unknown elsewhere, so there is nothing to convert
  const { units } = calculate('1 crate = 12 lb', opts);
  assert.equal(calculate('2 crates in lb', { ...opts, units }).results[0].text, '24 lb');
});
test('workdays skip weekends and US public holidays', () =>
  each([
    ['Dec 21 to Jan 4 in workdays', '8 workdays'],
    ['today + 5 workdays', 'January 4, 2027'],
    ['business days until Jan 15', '13 workdays'],
    ['workdays in 2026', '250 workdays'],
    ['days in 2026', '365 days'],
    ['2 weeks in workdays', '10 workdays'],
  ]));
test('a workday is 8 work hours', () =>
  each([
    ['work hours in May', '160 work hours'],
    ['44h in work days', '5.5 workdays'],
    ['3 workdays in hours', '24 hours'],
    ['$50/hour × 5 workdays', '$2,000.00'],
    ['$400/workday × 3 weeks', '$6,000.00'],
  ]));
test('a half-typed line keeps the answer of its finished part', () => {
  each([
    ['5 +', '5'],
    ['today to', 'December 26'],
    ['30% of', '30%'],
    ['2 × (3 +', '6'],
    ['sqrt(16', '4'],
    ['$20 for', '$20.00'],
    ['call mum at', null],
  ]);
  assert.deepEqual(answers('x = 5 +\nx × 2'), ['5', '10']);
  const [r] = calculate('200 kg in l', opts).results;
  assert.deepEqual([r.text, r.part, r.error], [undefined, '200 kg', "can't convert kg to L"]);
});
test('the running total counts every line', () => {
  const sum = (src: string, kind: Kind = 'total') => sheetTotal(calculate(src, opts).results, kind, opts);
  assert.equal(sum('rent = $2,000\nfood $150'), '$2,150.00'); // a name nothing else uses
  assert.equal(sum('rent = $2,000\nrent × 12'), '$26,000.00'); // also one a later line uses
  assert.equal(sum('$100\n+ 5%'), '$105.00'); // carried on
  assert.equal(sum('$100\nprev × 2\n$1'), '$301.00');
  assert.equal(sum('$20\n$30\ntotal\n$5'), '$55.00');
  assert.equal(sum('$20\n$30\ncost =\ncost × 2'), '$150.00');
  assert.equal(sum('budget = $500\n$20\n$30\nbudget - total'), '$550.00');
  assert.equal(sum('$20\n$30\naverage'), '$50.00');
  assert.equal(sum('x = 5\nx += 3\n2'), '10');
  assert.equal(sum('$20 #a\n$30 #a\ntotal of #a'), '$50.00');
  assert.equal(sum('$100\n$50\ntax 10%'), '$165.00');
  assert.equal(sum('$100\n$50\n30 is what % of 90'), '$150.00');
  assert.equal(sum('$20\n$30\ntotal', 'average'), '$25.00');
  assert.equal(sum('$20\n3 kg'), null);
  assert.equal(sum('$20'), null);
  assert.equal(rangeTotal(calculate('$20\n$30\ntotal', opts).results, [0, 1, 2], 'total', opts), '$50.00');
  assert.equal(rangeTotal(calculate('$20\n$30\ntotal', opts).results, [1, 2], 'total', opts), '$30.00');
  assert.equal(answers('$100\n$50\n30 is what % of 90\ntotal').at(-1), '$150.00');
});
test('a rate of two times stays a rate', () =>
  each([
    ['3 hours / day', '3 hours/day'],
    ['5 hours/day × 30 days', '150 hours'],
    ['3 hours/day × 2', '6 hours/day'],
    ['2 × 3 hours/day', '6 hours/day'],
    ['3 hours/day × 2 weeks', '42 hours'],
    ['3 hours/day for 2 weeks', '42 hours'],
    ['8 hours/day × 5 days/week', '40 hours/week'],
    ['3 hours/day in hours/week', '21 hours/week'],
    ['6 hours/day / 2 hours/day', '3'],
    ['3 hours/day as %', '12.5%'],
    ['10 hours at 2 hours/day', '5 days'],
    ['30 days at 5 hours/day', '150 hours'],
    ['$50/hour × 8 hours/day', '$400.00/day'],
    ['6 hours / 3 days as hour/day', '2 hours/day'],
    ['1 acre / (10 ft × 10 ft)', '435.6'],
  ]));
test('a word that changes the meaning leaves the line blank, a label does not', () => {
  each([
    ['time to dream at 12%', null],
    ['4 parsnips in kg', null],
    ['40 EUR to USD two years ago', null],
    ['sunset in Oslo on May 3', null],
    ['5q30', null],
  ]);
  each([
    ['lunch $45 + 20% tip', '$54.00'],
    ["coffee at Joe's $4", '$4.00'],
    ['dinner at 7pm', '7:00 pm'],
    ['bought for $20', '$20.00'],
    ['flight to Paris on June 5', 'June 5'],
    ['double room $200', '$200.00'],
    ['root beer $3', '$3.00'],
    ['$20 in cash', '$20.00'],
    ['tax at 8%', '8%'],
    ['20 A4 sheets × $2', '$40.00'],
  ]);
});
test('times written short', () =>
  each([
    ['1h20m + 45m', '2 hours 5 minutes'],
    ['2h:05:40', '2 hours 5 minutes 40 seconds'],
    ['1:34 hour', '1 hour 34 minutes'],
    ['2:35 min', '2 minutes 35 seconds'],
    ['1945h', '7:45 pm'],
    ['09:05:03 P.M.', '9:05 pm'],
    ['10:15 to decimal', '10.25'],
    ['5 m + 3 m', '8 m'],
  ]));
test('places and weekdays in times', () =>
  each([
    ['10am here to London', '3:00 pm'],
    ['time in Seoul when it is 8am in Madrid', '4:00 pm'],
    ['time in Copenhagen 3 hours from now', '7:00 pm'],
    ['3 hours ago in London', '12:00 pm'],
    ['Tuesday 8am Karachi in nyc', 'December 28, 10:00 pm'],
    ['1900 PST to UTC', '3:00 am'],
    ['Friday last week 3pm + 4 days', 'December 22, 3:00 pm'],
    ['Monday in 3 weeks', 'January 11, 2027'],
    ['Monday 5pm-7pm', '2 hours'],
    ['days until 9/12', '260 days'],
    ['days left in 2026', '5 days'],
    ['years to 2031', '4.02 years'],
    ['day number on April 20, 2028', '111'],
    ['2021 - 33 years', '1988'],
  ]));
test('rates and rounding phrases', () =>
  each([
    ['$600/month / 30 days', '$20.00/day'],
    ['time to double at 9%', '8.04 years'],
    ['80 EUR in USD at 1.10 USD/EUR', '$88.00'],
    ['10 USD EUR', '€9.00'],
    ['59 min at 2x', '29 minutes 30 seconds'],
    ['time saved 59 min at 2x', '29 minutes 30 seconds'],
    ['round 21 up to nearest 5', '25'],
    ['round down 20 to nearest 8', '16'],
    ['round 3.14159 to 2 digits', '3.14'],
    ['0.69 to nearest 16th', '11/16'],
    ['is 71 prime', 'true'],
    ['5 root of 2', '1.148698355'],
    ['10500 in sci', '1.05E4'],
    ['2G to sci not', '2E9'],
    ['cos(60º)', '0.5'],
    ['7h 20m in degrees', '110°'],
    ['48.306° as DMS', '48° 18′ 21.6″'],
    ['2 long tons in kg', '2,032.09 kg'],
    ['1 imperial pint in ml', '568.26 mL'],
    ['25 fps × 4 minutes', '6,000 frames'],
    ['0xCAFE_F00D', '3,405,705,229'],
    ['8 km cast miles', '8 mi'],
  ]));
test('nights, day ranges and whole months', () => {
  assert.deepEqual(answers('trip = April 20 to 28 in nights\nhotel = $115 per night\ntrip × hotel'), [
    '8 nights',
    '$115.00/night',
    '$920.00',
  ]);
  each([
    ['4 nights at $135', '$540.00'],
    ['1 week 1 night', '8 nights'],
    ['5 nights in Munich', '5 nights'],
    ['April 20 to 27 in days', '7 days'],
    ['20-27 April 2027 in days', '7 days'],
    ['March 12 - 3 days', 'March 9'],
    ['days in March 12 to 31 December', '294 days'],
    ['June to September', '3 months'],
    ['days until April', '96 days'],
    ['days until next year', '6 days'],
    ['days until Q4', '279 days'],
    ['hours until tomorrow', '14 hours'],
    ['days until tomorrow', '1 day'],
  ]);
});
test('fractions, powers and lists', () => {
  assert.deepEqual(answers('r = 5\nr²'), ['5', '25']);
  each([
    ['1 1/2 pounds', '1 lb 8 oz'],
    ['1 3/4', '1.75'],
    ['2½ cups', '2.5 cups'],
    ['1/2 cup in ml', '118.29 mL'],
    ['$1/2 lb', '$0.50/lb'],
    ['2 exponent 4', '16'],
    ['49 is 7 to the what', '2'],
    ['average of 12, 20, 17 and 50', '24.75'],
    ['total of 3, 5, 12 and 21', '41'],
    ['sum of 1,200, 300 and 5', '1,505'],
    ['max of $5, $9 and $7', '$9.00'],
    ['standard deviation of 12, 18 and 24', '6'],
    ['lcm of 90, 24, 8', '360'],
    ['gcd 10, 20, 5', '5'],
    ['500 to 3000', '2,500'],
    ['$20 to $30', '$10.00'],
    ['lunch 2 to 3 people', null],
    ['what percentage change is 10 to 15', '50%'],
  ]);
});
test('short conversions and date patterns', () =>
  each([
    ['95°F to C', '35°C'],
    ['90° in rad', '1.57 rad'],
    ['km m', '1,000 m'],
    ['usd eur', '€0.90'],
    ['20 Hz in s', '0.05 seconds'],
    ['2 cm in px at 264 ppi', '207.87 px'],
    ['60 px to cm at 72 dpi', '2.12 cm'],
    ['April 8, 2025 as EEEE, MMM d, yyyy', 'Tuesday, Apr 8, 2025'],
    ['now as h:mm a', '10:00 am'],
    ['1583398800 as iso8601', '2020-03-05T09:00:00Z'],
    ['time in San Fran', '7:00 am'],
  ]));
test('income from savings', () =>
  each([
    ['investment required for $12k/month at 6%', '$2,400,000.00'],
    ['deposit needed for $36k/year at 7.2%', '$500,000.00'],
    ['years from $300 to $900 at 6% growth every year', '18.85 years'],
    ['5 B/s × 10 s', '50 B'],
  ]));
test('exchange rates on a past day', () => {
  const days: string[] = [],
    ask = (q: string, past?: Rates | null) =>
      calculate(q, {
        ...opts,
        past: (d) => {
          days.push(d);
          return past;
        },
      }).results[0];
  assert.equal(ask('€100 in $ on Jan 10', { EUR: 0.8 }).text, '$125.00');
  assert.equal(ask('$100 in EUR one year ago', { EUR: 0.8 }).text, '€80.00');
  assert.deepEqual(days, ['2026-01-10', '2025-12-26']);
  assert.equal(ask('€100 in $ on Jan 10', undefined).text, undefined); // not fetched yet
  assert.equal(ask('€100 in $ on Jan 10', null).error, 'no exchange rate for that day');
});
test('money is rounded to cents before it is used, except in names', () => {
  assert.deepEqual(answers('$1.495\n$1.495\ntotal'), ['$1.50', '$1.50', '$3.00']);
  assert.equal(sheetTotal(calculate('$1.495\n$1.495', opts).results, 'total', opts), '$3.00');
  assert.deepEqual(answers('$10 / 3\nprev × 3'), ['$3.33', '$9.99']);
  assert.deepEqual(answers('-$1.495\nprev × 2'), ['-$1.50', '-$3.00']);
  assert.deepEqual(answers('cost = $123.456\ncost × 2\nday = $395 / 30 days\nday\nrent = $2000\ny = $0.1 + $0.2'), [
    '$123.456',
    '$246.91',
    '$13.1666666667/day',
    '$13.17/day',
    '$2,000.00',
    '$0.30',
  ]);
  assert.deepEqual(answers('cost = $123.456 to 2 dp'), ['$123.46']);
  assert.deepEqual(answers('share = $2,000 / 3\nshare × 3'), ['$666.67', '$2,000.00']);
  assert.deepEqual(calculate('$1.4951\n$1.4951\ntotal', { ...opts, format: { dp: 4 } }).results.at(-1)!.text, '$2.9902');
  assert.deepEqual(answers('$0.1234/kWh\nprev × 1000 kWh'), ['$0.12/kWh', '$123.40']);
});
test('a line that defines a unit shows no answer', () => assert.deepEqual(answers('1 crate = 12 lb\nsignup = new unit'), [null, null]));
test('phrases are marked, plain sums and conversions are not', () => {
  const phrase = (q: string) => !!calculate(q, opts).results.at(-1)!.phrase;
  for (const q of [
    'average of 12, 20 and 50',
    '20 is what % of 80',
    'days until April',
    '$2,500 for 4 years at 5%',
    'x = half of 30',
    'average of $5 and $7 in EUR',
    '$20 to $30',
  ])
    assert.ok(phrase(q), q);
  for (const q of [
    '5 + 5',
    '$20 in EUR',
    'today + 90 days',
    'lunch $45 + 20% tip',
    'average speed 50 mph',
    'flight to Paris on June 5',
    '72 F to C',
    '$20 for lunch',
    'km m',
  ])
    assert.ok(!phrase(q), q);
});
test('numbers written the way of each region', () => {
  const west: Options = { ...opts, format: { region: 'west' } },
    east: Options = { ...opts, format: { region: 'east' } },
    one = (q: string, o: Options) => calculate(q, o).results[0].text;
  for (const [q, a] of [
    ['1.234,56 × 2', '2.469,12'],
    ['$1.500 + 5,5%', '$1.582,50'],
    ['3,5 + 0,5', '4'],
    ['3.5 × 2', '7'],
    ['max(1,5; 2,5)', '2,5'],
    ['average of 1,5, 2,5 and 5', '3'],
    ['1.000.000 / 4', '250.000'],
    ['3.12.2026 + 1 day', 'December 4'],
    ['10:30 + 90 minutes', '12:00 pm'],
    ['today + 1 year', 'December 26, 2027'],
  ])
    assert.equal(one(q, west), a, q);
  for (const [q, a] of [
    ['1 234,56 × 2', '2\u00a0469,12'],
    ['1\u00a0234.5', '1\u00a0234,5'],
    ['12 March 2027', 'March 12, 2027'],
    ['1 1/2 cups', '1,5 cups'],
  ])
    assert.equal(one(q, east), a, q);
  assert.equal(sheetTotal(calculate('$1.000,50\n$1', west).results, 'total', west), '$1.001,50');
});
test('liquid measures follow the measurement system', () => {
  const one = (q: string, system: System) => calculate(q, { ...opts, system }).results[0].text;
  assert.deepEqual(
    (['us', 'imperial', 'metric'] as const).map((s) => one('1 pint in ml', s)),
    ['473.18 mL', '568.26 mL', '473.18 mL'],
  );
  assert.deepEqual(
    (['us', 'imperial', 'metric'] as const).map((s) => one('1 tbsp in ml', s)),
    ['14.79 mL', '17.76 mL', '15 mL'],
  );
  assert.deepEqual(
    (['us', 'imperial', 'metric'] as const).map((s) => one('1 cup in ml', s)),
    ['236.59 mL', '236.59 mL', '250 mL'],
  );
  assert.equal(one('30 mpg in L/100km', 'imperial'), '9.42 L/100km');
  assert.equal(one('8 pints in gallons', 'imperial'), '1 gal');
});
test('the bare number for copying', () => {
  const one = (q: string, region?: Region) => bare(calculate(q, { ...opts, format: { region } }).results[0], region);
  assert.deepEqual(
    ['$2,150', '5%', '200 kg in lb', '$10 / 3', '-$1,234.5', 'June 5', '10:30 am', '255 in hex'].map((q) => one(q)),
    ['2150', '5', '440.92452436976', '3.33', '-1234.5', 'June 5', '10:30 am', '0xFF'],
  );
  assert.equal(one('$1.234,50', 'west'), '1234,5');
});
test('a line can leave out its separators and currency', () => {
  const one = (q: string, f: Format, format?: Format) => calculate(q, { ...opts, formats: [f], format }).results[0].text;
  assert.equal(one('$1,234,567.5', { commas: false }), '$1234567.50');
  assert.equal(one('$1,234.5', { symbol: false }), '1,234.50');
  assert.equal(one('-$1,234.5', { symbol: false, commas: false }), '-1234.50');
  assert.equal(one('$1,200/month', { symbol: false }), '1,200.00/month');
  assert.equal(one('1200 CHF', { symbol: false }), '1,200.00');
  assert.equal(one('$1.234,5', { commas: false }, { region: 'west' }), '$1234,50');
  assert.equal(one('June 5 2030', { commas: false }), 'June 5, 2030');
});
test('workdays can count US federal holidays', () => {
  const one = (q: string, holidaysOff?: boolean) => calculate(q, { ...opts, holidaysOff }).results[0].text;
  assert.deepEqual(
    [true, false, undefined].map((h) => one('workdays in 2026', h)),
    ['250 workdays', '261 workdays', '250 workdays'],
  );
  assert.deepEqual(
    [true, false].map((h) => one('today + 5 workdays', h)),
    ['January 4, 2027', 'January 1, 2027'],
  );
});

const wide = { ...opts, rates: { EUR: 0.9, GBP: 0.8, CAD: 1.4, TWD: 32, VND: 25000, BTC: 0.00002, AED: 3.67 } };
const wider = (cases: Cases) => {
  for (const [q, a] of cases) assert.equal(calculate(q, wide).results.at(-1)!.text ?? null, a, q);
};
test('units that were missing or misread', () =>
  wider([
    ['10 in²', '10 in²'],
    ['5 in^2 in cm²', '32.26 cm²'],
    ['20 degC in degF', '68°F'],
    ['70 ºF in ºC', '21.11°C'],
    ['5 kN in N', '5,000 N'],
    ['100 hPa in kPa', '10 kPa'],
    ['10 kn in mph', '11.51 mph'],
    ['3000 megahertz in ghz', '3 GHz'],
    ['2 GJ in kWh', '555.56 kWh'],
    ['0 K in C', '-273.15°C'],
    ['5 kg * 9.8 m/s^2', '49 N'],
    ['100 J / 5 s', '20 W'],
    ['300 dpi * 8 in', '2,400 px'],
    ['5 megabytes / 10 mbps', '4 seconds'],
    ['5 mF', '5 millifarads'],
    ['5 kWh/day', '5 kWh/day'],
  ]));
test('currencies by code, symbol, name and size', () =>
  wider([
    ['CA$14 in USD', '$10.00'],
    ['CAD$14 in USD', '$10.00'],
    ['NT$32 in USD', '$1.00'],
    ['USD 50', '$50.00'],
    ['$5m', '$5,000,000.00'],
    ['£12tn', '£12,000,000,000,000.00'],
    ['5 m', '5 m'],
    ['100 dirhams in USD', '$27.25'],
    ['100 VND in USD', '$0.004'],
    ['$100 in BTC', '0.002 BTC'],
    ['€9 in pounds', '£8.00'],
    ['8 pounds in dollars', '$10.00'],
    ['8 pounds in kg', '3.63 kg'],
    ['ABC$5', null],
    ['$299 - 17.5%', '$246.68'],
  ]));
test('functions, roots and bits', () =>
  wider([
    ['phi', '1.6180339887'],
    ['asinh(1)', '0.881373587'],
    ['sind(90)', '1'],
    ['asind(0.5)', '30°'],
    ['asin(0.5 degrees)', '30°'],
    ['√81', '9'],
    ['√(9+16)', '5'],
    ['√16 + 9', '13'],
    ['∛27', '3'],
    ['foo(5)', null],
    ['count of 1, 2, 3', '3'],
    ['max (100*2) 50 100', '200'],
    ['5 & 3', '1'],
    ['5 | 3', '7'],
    ['5 xor 3', '6'],
    ['5 AND 3', '1'],
    ['1 << 4', '16'],
    ['32 >> 2', '8'],
    ['1 << 64', null],
    ['5 > 3 and 2 > 1', 'true'],
    ['Food & drink $5', '$5.00'],
  ]));
test('numbers in words', () =>
  wider([
    ['twenty five + 5', '30'],
    ['one hundred and five', '105'],
    ['two hundred thousand', '200,000'],
    ['seven days in hours', '168 hours'],
    ['twenty percent of 80', '16'],
    ['one coffee $5', '$5.00'],
    ['one night $120', '$120.00'],
    ['one two three', null],
    ['twice 80', '160'],
    ['third of 90', '30'],
    ['two thirds of $90 + 5', '$65.00'],
    ['double room $200', '$200.00'],
    ['5 squared', '25'],
    ['$80 less 20%', '$64.00'],
    ['increase 50 by 10%', '55'],
    ['what % of 200 is 50', '25%'],
    ['$50 with 8% tax', '$54.00'],
    ['what is 5 + 5', '10'],
    ['5 + 3)', '8'],
  ]));
test('days and clocks in words', () =>
  wider([
    ['Monday + 3 days', 'December 31'],
    ['Monday lunch $20', '$20.00'],
    ['next week + 2 days', 'January 4, 2027'],
    ['next week groceries $80', '$80.00'],
    ['last month + 2 months', 'January 2027'],
    ['next year', '2027'],
    ['March 2013 + 3 months', 'June 2013'],
    ['13 March 23', 'March 13, 2023'],
    ['March 13 23', 'March 13, 2023'],
    ['August 5 + 5', 'August 10'],
    ['3:45pm + 5', '8:45 pm'],
    ['noon + 3 hours', '3:00 pm'],
    ['midnight to 6am', '6 hours'],
    ['lunch at noon $20', '$20.00'],
    ['10pm + 5 hours', 'Tomorrow, 3:00 am'],
    ['9:45 am - 15 hours 10 minutes', 'Yesterday, 6:35 pm'],
    ['2 hours before 5pm', '3:00 pm'],
    ['hours until 5pm', '7 hours'],
    ['0:45 + 1:30', '2 hours 15 minutes'],
    ['00:00:01.5 × 2', '00:00:03'],
    ['01:04:35.534 as laptime', '01:04:35.534'],
    ['year percentage', '98.47%'],
    ['25 min / 12', '2 minutes 5 seconds'],
  ]));
test('time zones by country, state, airport and name', () =>
  wider([
    ['3pm eastern time to pacific time', '12:00 pm'],
    ['time in AKST', '6:00 am'],
    ['HST time', '5:00 am'],
    ['time in Brazil', '12:00 pm'],
    ['LHR time', '3:00 pm'],
    ['time in Bali', '11:00 pm'],
    ['3pm CA to NY', '6:00 pm'],
    ['time difference Athens', '7 hours'],
    ['3pm in New York to Tokyo', '5:00 am'],
  ]));
test('written answers', () =>
  wider([
    ['0.2 as fraction', '⅕'],
    ['2.4 as fraction', '2 ⅖'],
    ['3/16 as fraction', '3/16'],
    ['13.5 lb', '13 lb 8 oz'],
    ['13.5 lb in lb', '13.5 lb'],
    ['5.5 ft in feet and inches', '5 ft 6 in'],
    ['1.3 weeks in hours and minutes', '218 hours 24 minutes'],
    ['1 cup peanut butter in g', '257.88 g'],
    ['density of milk', '1.03 g/mL'],
  ]));
test('a divider ends the names above it, unless told otherwise', () => {
  assert.deepEqual(answers('x = 5\n---\nx + 1'), ['5', null, null]);
  assert.equal(calculate('x = 5\n---\nx + 1', opts).results.at(-1)!.error, 'x ended at the divider');
  assert.equal(answers('x = 5\n---\nx = 2\nx + 1').at(-1), '3');
  assert.equal(calculate('x = 5\n---\nx + 1', { ...opts, keepNames: true }).results.at(-1)!.text, '6');
  const globals = calculate('g = 7', opts).vars;
  assert.equal(calculate('g = 1\n---\ng + 1', { ...opts, globals }).results.at(-1)!.text, '8');
});

test('a wide mix of everyday lines', () => {
  wider([
    ['3 hours + 45 min', '3 hours 45 minutes'],
    ['2 days + 5 hours', '2 days 5 hours'],
    ['1 year + 2 months', '1 year 2 months'],
    ['3 weeks / 2', '1 week 3 days 12 hours'],
    ['1 hour - 150 min', '-1 hour 30 minutes'],
    ['1 hour - 60 min', '0 hours'],
    ['2 hours + 30 min in hours', '2.5 hours'],
    ['3 m / (60 km/h)', '0.18 seconds'],
    ['60 km/h', '60 km/h'],
    ['60 miles/hour', '60 mph'],
    ['5.5 feet', '5 ft 6 in'],
    ['5.5 feet in feet', '5.5 ft'],
  ]);
  const at = (q: string, now: string) => calculate(q, { now: new Date(now), zone: 'UTC' }).results.at(-1)!;
  assert.equal(at('sat 5pm', '2026-12-26T21:00Z').text, 'January 2, 2027, 5:00 pm');
  assert.equal(at('sat 5pm', '2026-12-26T09:00Z').text, 'December 26, 5:00 pm');
  assert.equal(at('x + 1', '2026-12-26T09:00Z').text, undefined);
  assert.equal(at('x = 4\nx + 1', '2026-12-26T09:00Z').text, '5');
});

test('hours in a workday', () => {
  const at = (q: string, dayHours?: number) => calculate(q, { dayHours }).results.at(-1)!.text;
  assert.equal(at('20 hours in workdays'), '2.5 workdays');
  assert.equal(at('15 hours in workdays', 7.5), '2 workdays');
  assert.equal(at('2 workdays in hours', 7.5), '15 hours');
  assert.equal(at('2 workdays in work hours', 6), '12 work hours');
  assert.equal(at('2 workdays in hours', 99), '16 hours');
});
test('a bracket that closed itself does not hide the answer', () => {
  for (const [q, a] of [
    ['2 × (3 + )', '6'],
    ['(3 + )', '3'],
    ['(3 + 4)', '7'],
    ['5 + ()', '5'],
    ['sqrt()', undefined],
  ] as const) {
    const r = calculate(q).results[0];
    assert.equal(r.text, a, q);
    assert.equal(r.error, undefined, q);
  }
});
test('every example in the reference has an answer', async () => {
  const { EXAMPLES } = await import('../src/reference.ts');
  for (const [, list] of EXAMPLES)
    for (const q of list) {
      const r = calculate(q, { rates: { EUR: 0.9 } }).results[0];
      assert.ok(r.text, q);
    }
});
test('every unit in the reference is one that can be typed', async () => {
  const { unitList, findUnit } = await import('../src/units.ts');
  for (const { units } of unitList())
    for (const [name, sym] of units)
      assert.ok(
        [name, sym].some((x) => x && (findUnit(x) || calculate(`3 ${x}`, { rates: {} }).results[0].text)) || /troy|\//.test(name + sym),
        `${name} ${sym}`,
      );
});
test('a linked answer beside another value asks for a sign', () => {
  const at = (q: string) => calculate(q, { ids: [1, 2] }).results.at(-1)!;
  for (const q of ['$100\n⟦1⟧ 12 + 3', '$100\n⟦1⟧ $5', '5\n3 ⟦1⟧', '5\n6\n⟦1⟧ ⟦2⟧', 'a = 5\n6\na ⟦2⟧', 'a = 5\n6\n⟦2⟧ a'])
    assert.equal(at(q).error, 'needs a sign between the values', q);
  for (const [q, a] of [
    ['5\n⟦1⟧ km', '5 km'],
    ['5\n⟦1⟧ (3 + 1)', '20'],
    ['5\n6\nmax ⟦1⟧ ⟦2⟧', '6'],
    ['5\n6\n⟦1⟧ × ⟦2⟧', '30'],
    ['5\n⟦1⟧% of 80', '4'],
    ['$5\nlunch ⟦1⟧ + 2', '$7.00'],
    ['5\n12 - ⟦1⟧', '7'],
  ])
    assert.equal(at(q).text, a, q);
});
const one = (q: string, more: Options = {}, format: Format = {}) =>
  calculate(q, { ...opts, rates: { EUR: 0.9, CAD: 1.4 }, ...more, format }).results.at(-1)!.text ?? null;
test('settings: money', () => {
  assert.equal(one('$2,000 / 3', {}, { cents: false }), '$666.6666666667');
  assert.equal(one('$2,000 / 3\nprev × 3', {}, { cents: false }), '$2,000.00');
  assert.equal(one('$2,000 / 3\nprev × 3'), '$2,000.01');
  assert.deepEqual(
    ['$2,000', '$2.50', '$0.004', '5 EUR'].map((q) => one(q, {}, { zeros: false })),
    ['$2,000', '$2.50', '$0.004', '€5'],
  );
  assert.deepEqual(
    ['$2,000', '-$5', '€3', '$5/kg', '$3,300,000'].map((q) => one(q, {}, { codes: true })),
    ['2,000.00 USD', '-5.00 USD', '3.00 EUR', '5.00 USD/kg', '3,300,000.00 USD'],
  );
  assert.equal(one('$3,300,000', {}, { codes: true, short: true }), '3.3M USD');
  assert.equal(one('$5', {}, { codes: true, symbol: false }), '5.00');
});
test('settings: what $ means', () => {
  const ca = { dollar: 'CAD' };
  assert.deepEqual(
    ['$5 + $2', '5 dollars', 'US$10 in $', '$14 in USD', '$14 in US dollars', 'C$5', '10 USD', '$5/kg × 2 kg'].map((q) => one(q, ca)),
    ['$7.00', '$5.00', '$14.00', 'US$10.00', 'US$10.00', '$5.00', 'US$10.00', '$10.00'],
  );
  assert.equal(one('C$5'), 'C$5.00');
  assert.equal(one('$5'), '$5.00');
});
test('settings: time between dates', () => {
  const q = 'today - Jan 3 2025',
    at = (spans: Spans, x = q) => one(x, { spans });
  assert.deepEqual(
    (['auto', 'years', 'months', 'weeks', 'days'] as const).map((s) => at(s)),
    ['1 year 11 months 3 weeks 2 days', '1 year 11 months 23 days', '23 months 23 days', '103 weeks 1 day', '722 days'],
  );
  assert.equal(at('days', 'Jan 1 2026 9am to Jan 5 2026 5pm'), '4 days 8 hours');
  assert.equal(at('days', `${q} in weeks`), at('auto', `${q} in weeks`));
  assert.equal(at('days', `${q}\nprev × 2`), '1,444 days');
});
test('settings: separators and feet', () => {
  assert.equal(one('$1234567.5', {}, { commas: false }), '$1234567.50');
  assert.deepEqual(
    ['5.5 ft', '13.5 lb', '170 cm in feet and inches'].map((q) => one(q, {}, { compound: false })),
    ['5.5 ft', '13.5 lb', '5 ft 6.93 in'],
  );
});
test('settings: local units', () => {
  const us = (q: string) => one(q, { localUnits: true, system: 'us' }),
    metric = (q: string) => one(q, { localUnits: true, system: 'metric' });
  assert.deepEqual(
    [
      '3 km',
      '5 kg + 2 kg',
      '20 °C',
      '60 km/h',
      '100 m × 50 m',
      '3 km in m',
      '3 miles',
      '$5/kg × 3 kg',
      '20 °C - 5 °C',
      '5 mg',
      'd = 3 km\nd in km',
    ].map(us),
    ['1.86 mi', '15 lb 6.92 oz', '68°F', '37.28 mph', '53,819.55 ft²', '3,000 m', '3 mi', '$15.00', '15°C', '5 mg', '3 km'],
  );
  assert.deepEqual(
    ['5 miles', '5 in + 3 in', '10 lb', '68 °F', '60 mph', '1 gal', '2 cups', '170 cm in feet and inches', '5 ft 6 in'].map(metric),
    ['8.05 km', '20.32 cm', '4.54 kg', '20°C', '96.56 km/h', '3.79 L', '2 cups', '5 ft 6.93 in', '1.68 m'],
  );
});
test('settings: large numbers shortened only when exact', () => {
  assert.deepEqual(
    [
      '100,000 + 200,000',
      '4 million + 5%',
      '123,456',
      '$250,000',
      '$1,234,567.89',
      '99,000',
      '$250,000.50',
      '1,230,000',
      '1,234,000',
      '-$300,000',
    ].map((q) => one(q, {}, { short: 'exact' })),
    ['300k', '4.2M', '123,456', '$250k', '$1,234,567.89', '99,000', '$250,000.50', '1.23M', '1,234,000', '-$300k'],
  );
});

test('a line by its number', () => {
  const run = (s: string, o?: Options) => calculate(s, o).results.map((r) => r.text ?? r.error ?? r.kind);
  assert.deepEqual(run('10\nline1 + 5'), ['10', '15']);
  assert.deepEqual(run('10\n20\nLine2 - line1'), ['10', '20', '10']);
  assert.deepEqual(run('10\nline3 + 1\n4'), ['10', 'line 3 has no answer above', '4']);
  assert.deepEqual(run('10\nline0 + 1'), ['10', 'line 0 has no answer above']);
  assert.deepEqual(run('10\nline1 = 7\nline1 + 1'), ['10', '7', '8']);
  assert.deepEqual(run('10\n20\nline1 line2'), ['10', '20', 'needs a sign between the values']);
  assert.deepEqual(run('10\n"line1" 5 // line1'), ['10', '5']);
  assert.deepEqual(lineRefs('x: line2 + "line3" // line4', new Set()), [{ from: 3, to: 8, n: 2 }]);
  assert.deepEqual(
    lineRefs('line2 + line3', new Set(['line3'])).map((r) => r.n),
    [2],
  );
});
test('a total of lines that are not together', () => {
  const { results } = calculate('$20\n$30\n$50\ntotal');
  assert.equal(rangeTotal(results, [0, 2], 'total', {}), '$70.00');
  assert.equal(rangeTotal(results, [0, 3], 'total', {}), '$20.00'); // the total already has that line in it
});
test('yen or yuan', () => {
  const one = (s: string, yen?: string) => calculate(s, { yen, rates: { USD: 1, JPY: 150, CNY: 7 } }).results[0].text;
  assert.deepEqual(
    [one('$1 in ¥'), one('$1 in ¥', 'CNY'), one('100 yen', 'CNY'), one('100 yuan')],
    ['¥150', '¥7.00', '100 JPY', '100.00 CNY'],
  );
});
test('of what is', () => {
  const one = (s: string) => calculate(s).results[0].text;
  assert.deepEqual(['5% of what is 20', '5% on what is 21', '5% off what is 19', '10% off what is $90'].map(one), [
    '400',
    '20',
    '20',
    '$100.00',
  ]);
});

test('a line that starts with a sign stands alone when carrying on is off', () => {
  const run = (carry: boolean) => calculate('10\n+5\n× 3', { carry }).results.map((r) => r.text);
  assert.deepEqual(run(true), ['10', '15', '45']);
  assert.deepEqual(run(false).slice(0, 2), ['10', '5']);
});

test('the last lines that go together', () => {
  const run = (s: string, kind: Kind = 'total') => lastTotal(calculate(s).results, kind, {});
  assert.deepEqual(run('5 km\n$20\n$30'), { text: '$50.00', lines: 2 });
  assert.deepEqual(run('$1\n5 km\n$20\n$30\n$40', 'average'), { text: '$30.00', lines: 3 });
  assert.equal(run('$20\n5 km'), null);
  assert.equal(run('$20\n$5\n5 km'), null);
});
test('units in words', () => {
  const one = (s: string) => {
    const v = calculate(s, { rates: { USD: 1, CHF: 0.8 } }).results[0].value;
    return v?.t === 'num' ? fullName(v.u, 'USD') : null;
  };
  assert.deepEqual(['5 nmi', '100 CHF', '5 kg', '$5', '3 days', '100 km/h', '$5/h', '5 m²'].map(one), [
    'nautical miles',
    'Swiss francs',
    null,
    null,
    null,
    'kilometers per hour',
    'US dollars per hour',
    'square meters',
  ]);
});

test('video timecodes', () =>
  wider([
    ['02:15:08:10 at 30 fps + 45 frames', '02:15:09:25'],
    ['00:12:30:45 @ 60 fps + 20 minutes', '00:32:30:45'],
    ['2h 5m 40s 12 frames at 24 fps + 1 hour 30 minutes', '03:35:40:12'],
    ['00:20:15:00 @ 24 fps in frames', '29,160 frames'],
    ['29,160 frames @ 24 fps', '00:20:15:00'],
    ['01:05:10:08 @ 30 fps + 01:05:10:012', '02:10:20:20'],
    ['02:40:10:06 at 12 fps - 00:15:25:00', '02:24:45:06'],
    ['02:30:40:05 at 30 fps / 2', '01:15:20:03'],
    ['00:00:10:40 at 24 fps', '00:00:11:16'],
    ['00:00:10:12 in seconds', '10.5 seconds'],
    ['00:00:10:00 at 24 fps - 00:00:20:00', '-00:00:10:00'],
    ['01:02:03 at 24 fps', '01:02:03:00'],
    ['25 fps × 4 minutes', '6,000 frames'],
    ['frame rate = 25 fps\n00:00:01:00 in frames', '25 frames'],
    ['clip = 00:01:00:00 at 30 fps\nclip + 00:00:01:15', '00:01:01:15'],
    ['00:00:10:00\n00:00:20:12\ntotal', '00:00:30:12'],
    ['00:00:10:00 + 5', null],
    ['1 hour at 60 mph', '60 mi'],
  ]));
test('a timestamp uses the clock of its own day', () => {
  const one = (s: string) => calculate(s, { zone: 'America/Chicago' }).results[0].text;
  assert.deepEqual(['1600000000.25 to date', 'May 1, 2021 to timestamp', 'February 1, 2021 to timestamp'].map(one), [
    'September 13, 2020, 7:26 am',
    '1619845200',
    '1612159200',
  ]);
});
test('phrasings that used to be misread', () =>
  wider([
    ['three quarters of 80', '60'],
    ['log base 2 of 8', '3'],
    ['7 out of 10', '70%'],
    ['5 out of 20 as fraction', '¼'],
    ['100 m in 10 s', '10 m/s'],
    ['45.6 rounded to whole number', '46'],
    ['200 kWh/month × $0.12/kWh', '$24.00/month'],
    ['5 ft 10 in m', '1.78 m'],
    ['3/4 in in mm', '19.05 mm'],
    ['5 days × 8 hours', '40 hours'],
    ['$60,000 per year per month', '$5,000.00/month'],
    ['50 cents × 4', '$2.00'],
    ['$5 and 50 cents', '$5.50'],
    ['$5 in cents', '500 cents'],
    ['months between January 1 2026 and October 1 2026', '9 months'],
    ['from 9am to 5pm', '8 hours'],
    ['1:30 as hours', '1.5 hours'],
    ['1000 rpm in Hz', '16.67 Hz'],
    ['5 sq miles in km²', '12.95 km²'],
    ['2 dozen eggs / 3', '8'],
    ['half a dozen', '6'],
    ['$5 AUD in USD', null],
    ['what % is 25 of 200', '12.5%'],
    ['0.12 $/kWh × 1500 W × 24 hours', '$4.32'],
    ['the day after tomorrow', 'December 28'],
    ['is 2028 a leap year', 'true'],
    ['interest on $10,000 at 7% for 10 years', '$9,671.51'],
    ['$-100 + $50', '-$50.00'],
    ['|-5|', '5'],
    ['5 | 3', '7'],
    ['5 × 10^3 m in km', '5 km'],
    ['3:45 pm + 2:30', '6:15 pm'],
    ['10:45 - 9:30', '1 hour 15 minutes'],
    ['10pm - 6am', '8 hours'],
    ['9am - 5pm', '8 hours'],
    ['1234.5678 rounded to 2 dp', '1,234.57'],
    ['1234 rounded to 2 significant figures', '1,200'],
    ['-2.5 rounded', '-3'],
    ['larger of 5% and 7%', '7%'],
    ['asin(0.5) in degrees', '30°'],
    ['asin(0.5)', '0.5235987756'],
    ['difference between $5 and $7', '$2.00'],
    ['1 fortnight in days', '14 days'],
    ['$17.38 to nearest dollar', '$17.00'],
  ]));
test('answers that used to be wrong', () =>
  each([
    ['3 of 4', '75%'],
    ['3 of 4 as %', '75%'],
    ['10 of 5', '200%'],
    ['0.5 of 80', '40'],
    ['$50 of $200', '25%'],
    ['3 of 12 eggs', '25%'],
    ['500 kb in MB', '0.5 MB'],
    ['20% off 20%', '16%'],
    ['$5 × $3', null],
    ['3 hours in 45 min', null],
    ['120 pages / 4 days in pages/week', '210/week'],
    ['0°C in K', '273.15 K'],
    ['1 mil in mm', '0.03 mm'],
    ['$5 mil', '$5,000,000.00'],
    ['50 kWh / 7 kW', '7.14 hours'],
    ['3/4" × 4', '3 in'],
    ['$9.99 monthly for a year', '$119.88'],
    ['1 foo in km/s', null],
    ['1 cord in m³', null],
    ['$85 with 20% tip / 4', '$25.50'],
    ['half of 50%', '25%'],
    ['difference between 3 hours and 20 minutes', '2 hours 40 minutes'],
    ['8 oz milk in ml', '236.59 mL'],
  ]));
test('answers that used to be blank', () =>
  each([
    ['2 hours and 30 minutes', '2 hours 30 minutes'],
    ['average of 3 hours and 20 minutes', '1.67 hours'],
    ['12 oz in ml', '354.88 mL'],
    ['330 ml in oz', '11.16 fl oz'],
    ['12 oz in g', '340.19 g'],
    ['1/2" in mm', '12.7 mm'],
    ['3 hours + 9:30 am', '12:30 pm'],
    ['45 min + 1:45', '2 hours 30 minutes'],
    ['20% + $50', '$60.00'],
    ['1/125 second in ms', '8 ms'],
    ["8' x 10' in sq m", '7.43 m²'],
    ["12' x 14'6\"", '174 ft²'],
    ["6'2", '6 ft 2 in'],
    ['100 m in 12 s in km/h', '30 km/h'],
    ['3 miles at 8:30/mile', '25.5 minutes'],
    ['08:15 + 07:45 + 08:00', '24 hours'],
    ['9am to 5pm × 5', '40 hours'],
    ['9am Jan 1 2026 + 36 hours', 'January 2, 9:00 pm'],
    ['$200 per person × 4', '$800.00'],
    ['300 pages at 30 pages per hour', '10 hours'],
    ['5 days at $80', '$400.00'],
    ['2 pizzas for $18 each', '$36.00'],
    ['$90 split 3 ways', '$30.00'],
    ['20% more than 80', '96'],
    ['80 down 20%', '64'],
    ['add 8% to $50', '$54.00'],
    ['take 5 from 10', '5'],
    ['$100 with 15% off', '$85.00'],
    ['100 is 20% less than what', '125'],
    ['100 is what % less than 125', '20%'],
    ['44.1 kHz × 16 bits × 2', '1,411,200 bits/second'],
    ['120 bpm in Hz', '2 Hz'],
    ['760 mmHg in kPa', '101.33 kPa'],
    ['1 barrel in liters', '158.99 L'],
    ['12 pt in px', '16 px'],
    ['2 pt in cups', '4 cups'],
  ]));
test('a total used again', () => {
  assert.deepEqual(answers('$10\n$20\ntotal\ntotal / 3\n15% of total').slice(2), ['$30.00', '$10.00', '$4.50']);
  assert.deepEqual(answers('$10\n$20\ntotal\ntotal in EUR\n$5\ntotal').slice(2), ['$30.00', '€27.00', '$5.00', '$5.00']);
  assert.deepEqual(answers('$10\n$20\n15% of total\ntotal').slice(2), ['$4.50', '$34.50']);
});
test('a total used again is not added to the sheet total', () => {
  const total = (src: string) => sheetTotal(calculate(src, opts).results, 'total', opts);
  assert.equal(total('$10\n$20\ntotal\ntotal / 3\n$5'), '$35.00');
  assert.equal(total('$10\n$20\ntotal\n15% of total'), '$34.50');
  assert.equal(total('$10\n$20\ntotal\ntotal + 10%'), '$33.00');
});
test('the running total says what a total line there would', () => {
  const o = { ...opts, ids: [1, 2, 3] };
  for (const [src, a] of [
    ['123\n⟦1⟧ × 15%', '141.45'],
    ['123\n15% of ⟦1⟧', '141.45'],
    ['123\n× 15%', '141.45'],
    ['123\n⟦1⟧ + 15%', '264.45'],
    ['123\n+ 15%', '141.45'], // one amount
    ['$100\n$20\n⟦1⟧ + ⟦2⟧', '$240.00'],
    ['$100\n⟦1⟧ + $5\n⟦2⟧ + $5', '$315.00'],
    ['rent = $2,000\nrent × 15%', '$2,300.00'],
    ['tax = 8%\n$100\n⟦2⟧ × tax', '$108.00'], // the tax once
    ['tax = 8%\n$100\n$50 + tax', '$154.00'],
    ['$100\n8%\n⟦1⟧ × ⟦2⟧', '$108.00'],
    ['$100\ntax = 8%\ntax of total', '$108.00'],
    ['tax = 8%\n$100\ntotal × tax', '$108.00'],
    ['$100\n$50\ntotal × 10%', '$165.00'],
    ['tax = 8%\n$100\n$50', '$162.00'],
    ['b = $4\n$1\nb += $2', '$7.00'],
    ['3 kg\n12 kg\n+ $5', '15 kg'],
  ]) {
    assert.equal(sheetTotal(calculate(src, o).results, 'total', o), a, src);
    assert.equal(calculate(`${src}\ntotal`, o).results.at(-1)!.text, a, `${src} and a total`);
  }
});
test('names that are also units, and names with signs in them', () => {
  const last = (src: string) => answers(src).at(-1);
  for (const [src, a] of [
    ['a = 2\nb = 3\na/b', '0.6666666667'],
    ['a = 2\nb = 3\na / b as %', '66.67%'],
    ['mpg = 32\nmiles = 400\nmiles / mpg', '12.5'],
    ['h = 2\n100 / h', '50'],
    ['h = 2\n60 km/h', '60 km/h'],
    ['h = 2\n$50/h', '$50.00/hour'],
    ['days = 5\n$100/days', '$20.00'],
    ['days = 5\ndays until Dec 31 2026', '5 days'],
    ['c = 3\n20 C in F', '68°F'],
    ['people = 6\n$18 × 3 / people', '$9.00'],
    ['cost per unit = $4\nunits = 30\ncost per unit × units', '$120.00'],
    ['a = 10\na *= 2\na', '20'],
    ['a = 10\na /= 4\na', '2.5'],
    ['sales = 500\ntarget = 800\nsales of target', '62.5%'],
    ['a = 2\nb = 3\na:b', null],
    ['n = 3\nn of 4', '75%'],
    ['x = 80\nthree quarters of x', '60'],
    ['n = 7\n255 in base n', '513'],
    ['n = 5\n9am to 5pm × n', '40 hours'],
    ['x = 2\nx to the 8th', '256'],
    ['r = 2\nπr²', '12.5663706144'],
    ["1'000 + 1", '1,001'],
    ['rent & utilities = $500\nrent & utilities × 2', '$1,000.00'],
    ['2024 sales = 100\n2024 sales × 2', '200'],
    ['tip% = 15%\n$50 + tip%', '$57.50'],
    ['cost (USD) = $50\ncost (USD) × 2', '$100.00'],
  ] as const)
    assert.equal(last(src), a, src);
});
test('run-together and shorthand spellings', () =>
  each([
    ['5ft10in in cm', '177.8 cm'],
    ['5FT 10IN in CM', '177.8 cm'],
    ['5 foot 10', '5 ft 10 in'],
    ['5 ft 10 in m', '1.78 m'],
    ['1hr30', '1 hour 30 minutes'],
    ['10AM + 3H', '1:00 pm'],
    ['10.30am + 1h', '11:30 am'],
    ['100 usd eur', '€90.00'],
    ['15 pct of 80', '12'],
    ['square root 16', '4'],
    ['cube root of 27', '3'],
    ['5k in 27:30', '05:30/km'],
    ['sum(1,20,300)', '321'],
    ['max(1,200, 3,400)', '3,400'],
    ['1,00,000 + 1', '100,001'],
  ]));
test('everyday wording', () =>
  each([
    ['half 80', '40'],
    ['half an hour', '0.5 hours'],
    ['an hour and a half', '1.5 hours'],
    ['two and a half hours in minutes', '150 minutes'],
    ['quarter pound in g', '113.4 g'],
    ['a hundred thousand', '100,000'],
    ['half a percent of 1000', '5'],
    ['50 bps of $10000', '$50.00'],
    ['1200 bps in kbps', '1.2 kb/second'],
    ['square of 5', '25'],
    ['sqrt of 16', '4'],
    ['the square root of 16', '4'],
    ['factorial of 5', '120'],
    ['product of 3, 4 and 5', '60'],
    ['multiply 5 by 6', '30'],
    ['add 5, 6 and 7', '18'],
    ['factors of 12', null],
    ['5 less than 10', '5'],
    ['twice as much as $5', '$10.00'],
    ['20% above 50', '60'],
    ['20% discount on $80', '$64.00'],
    ['20% tip on $80', '$96.00'],
    ['$20 off $80', '$60.00'],
    ['$100 tax 8%', '$108.00'],
    ['12 ft by 15 ft', '180 ft²'],
    ['increase 80 by 20%', '96'],
    ['$1.5MM / 3', '$500,000.00'],
    ['3 items, $80 each', '$240.00'],
    ['$120 in 4 payments', '$30.00'],
    ['500 mg twice a day for 10 days', '10,000 mg'],
    ['500 mg every 6 hours for 2 days', '4,000 mg'],
    ['3 times a week for 4 weeks', '12'],
    ['100 miles at 25 mpg at $4/gal', '$16.00'],
    ['5 km is how many miles', '3.11 mi'],
    ['£3 in pence', '300 pence'],
    ['$6/dozen × 3 dozen', '$18.00'],
    ['$20 for 750 ml in $/L', '$26.67/L'],
    ['1 L over 8 hours in ml/hour', '125 mL/hour'],
    ['500 W for 2 hours', '1 kWh'],
    ['500 W for 2 hours at $0.15/kWh', '$0.15'],
    ['5 mg/kg at 70 kg', '350 mg'],
    ['CAGR from $500 to $750 over 5 years', null],
  ]));
test('everyday dates and clocks', () =>
  each([
    ['a week from today', 'January 2, 2027'],
    ['two weeks from friday', 'January 15, 2027'],
    ['days until friday', '6 days'],
    ['Friday to Monday', '3 days'],
    ['Friday after next', 'January 8, 2027'],
    ['end of month', 'December 31'],
    ['15th of next month', 'January 15, 2027'],
    ['days this month', '31'],
    ['quarter past 3', '3:15 am'],
    ['half past 3 pm + 20 min', '3:50 pm'],
    ['quarter to 5', '4:45 am'],
    ['hours between 9am and 5pm', '8 hours'],
    ['9am until 5pm', '8 hours'],
    ['how long from 9am to 5pm', '8 hours'],
    ['9am tomorrow', 'December 27, 9:00 am'],
    ['8 hours from 9am', '5:00 pm'],
    ['2 hours before midnight', '10:00 pm'],
    ['hours since midnight', '10 hours'],
    ['90th day of 2027', 'March 31, 2027'],
  ]));
test('harmless rewording changes nothing', () => {
  for (const [a, b] of [
    ['5 ft + 6 in', '5 ft + 6 In'],
    ['two thirds of 90', 'two  thirds  of  90'],
    ['10M / 4', '10M/4'],
    ['20 m² / 4 m', '20 m²/4 m'],
    ['half of 80', 'half of 80 ='],
    ['average of 3, 6, 9', '(average of 3, 6, 9)'],
    ['days in a year', '(days in a year)'],
    ['five plus five', 'five plus five?'],
  ])
    assert.equal(answers(b)[0], answers(a)[0], b);
  assert.deepEqual(answers('$10\n$20\nfood =\nfood × 2').slice(2), ['$30.00', '$60.00']);
});
test('the square root of a sum in brackets', () =>
  each([
    ['square root of (80 + 1)', '9'],
    ['2 × square root of (9 × 9)', '18'],
    ['square root of 81 + 1', '10'],
  ]));
test('a rate over a time is multiplied, and a named amount is split up', () => {
  each([
    ['$24,000 per year over 6 months', '$12,000.00'],
    ['$100/month over 2 years in EUR', '€2,160.00'],
    ['60 miles/hour over 2 hours', '120 mi'],
    ['$24,000 over 6 months', '$4,000.00/month'],
  ]);
  assert.equal(answers('pay = $50/hour\npay over 8 hours')[1], '$400.00');
  assert.equal(answers('net = $2,400\nnet per month over 12 months')[1], '$200.00/month');
});
test('names that end in a letter', () =>
  each([
    ['item a $81', '$81.00'],
    ['Plan A $20', '$20.00'],
    ['Model X $80,000', '$80,000.00'],
    ['team a 12 km', '12 km'],
    ['half a $80', null],
    ['hours x $25', null], // hours has no value yet
  ]));
