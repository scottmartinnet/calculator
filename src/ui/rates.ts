// Exchange rates: today's, and those of days that lines ask for.
import { context, recalc, rules } from '../editor.ts';
import { calculate, type Rates } from '../engine.ts';
import { app } from './state.ts';
import * as store from '../store.ts';
import { DEFINITIONS } from '../store.ts';

// Rates on a past day are fetched once, the first time a line asks for them.
const past: Record<string, Rates | null> = Object.fromEntries(Object.entries(store.getPastRates()).filter(([, r]) => !r || r.AED)),
  asked = new Set<string>();
let askSoon = 0;
context.past = (day) => {
  if (day in past) return past[day];
  asked.add(day);
  clearTimeout(askSoon);
  askSoon = window.setTimeout(fetchPast, 600); // let the date be typed in full
};
// The European Central Bank's rates where it has them, and a blend of other central banks for everything else.
async function ratesFor(day?: string): Promise<Rates | null> {
  const [ecb, all] = await Promise.all(
    [`v1/${day || 'latest'}?base=USD`, `v2/rates?base=USD${day ? `&date=${day}` : ''}`].map(async (path) => {
      const r = await fetch(`https://api.frankfurter.dev/${path}`);
      if (!r.ok && r.status !== 404) throw new Error(String(r.status));
      return r.ok ? r.json() : null;
    }),
  );
  return ecb || all?.length
    ? { ...Object.fromEntries((all || []).map((x: { quote: string; rate: number }) => [x.quote, x.rate])), ...ecb?.rates }
    : null;
}
async function fetchPast() {
  if (!navigator.onLine) return;
  const text = [...asked];
  asked.clear();
  let got = false;
  for (const day of text.slice(-5)) {
    try {
      past[day] = await ratesFor(day); // null: nothing published for that day
      got = true;
    } catch (e) {
      console.warn('Past exchange rates unavailable', e);
    }
  }
  if (!got) return;
  store.setPastRates(past);
  loadGlobals();
  app.view.dispatch({ effects: recalc.of(null) });
}
// What the Definitions sheet gives every other sheet.
export const loadGlobals = () => {
  const { vars, units } = calculate(store.getSheet(DEFINITIONS)?.text || '', { ...rules(), keepNames: true });
  Object.assign(context, { globals: { ...vars }, units });
};
// Rates come out once a working day; asking every six hours keeps a page that stays open current.
let nextTry = 0;
async function refreshRates() {
  if (
    document.hidden ||
    !navigator.onLine ||
    Date.now() < nextTry ||
    (context.rates?.AED && Date.now() - (store.getRates()?.at ?? 0) < 6 * 36e5)
  )
    return;
  nextTry = Date.now() + 10 * 6e4; // after a failure, wait ten minutes
  try {
    const rates = await ratesFor();
    if (!rates) throw new Error('none');
    store.setRates({ at: Date.now(), rates });
    context.rates = rates;
    loadGlobals();
    app.view.dispatch({ effects: recalc.of(null) });
  } catch (e) {
    console.warn('Exchange rates unavailable', e);
  }
}
export function keepRatesFresh() {
  refreshRates();
  setInterval(refreshRates, 60000);
  addEventListener('online', refreshRates);
  document.addEventListener('visibilitychange', refreshRates);
}
