import { rewrite } from './numbers.js';
// Sheets live in this browser, one key each, so two open tabs never overwrite each other's sheets.
const read = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const SHEET = 'calc.sheet.';
export const DEFINITIONS = 'definitions';

export const defaults = {
  theme: 'auto',
  size: 18,
  commas: true,
  shorten: 'exact',
  dp: 'auto',
  dayFirst: false,
  numbers: false,
  region: 'us',
  system: 'us',
  copyAs: 'answer',
  holidaysOff: true,
  sort: 'modified',
  heading: false,
  dividers: false,
  spaces: true,
  times: true,
  brackets: true,
  carry: true,
  answerClick: 'link',
  yen: 'JPY',
  dayHours: 8,
  printNumbers: false,
  printTotal: false,
  printNotes: true,
  printColours: true,
  printFont: 'sans',
  printSize: 'medium',
  align: 'left',
  answerAlign: 'right',
  opening: 0,
  speak: 'off',
  spans: 'auto',
  grouping: true,
  cents: true,
  zeros: true,
  codes: false,
  dollar: 'USD',
  compound: true,
  localUnits: false,
  renaming: 'ask',
  total: 'total',
  sidebar: true,
  keyset: 'general',
  keypad: false,
  pins: [],
};
export const settings = { ...defaults, ...read('calc.settings', {}) };
export const setSetting = (k, v) => {
  settings[k] = v;
  write('calc.settings', settings);
};

// A sheet remembers how its numbers are written, and is rewritten when that is no longer the region in use.
const local = (s) =>
  s && (s.region || 'us') !== settings.region ? { ...s, text: rewrite(s.text, s.region, settings.region), region: settings.region } : s;
export const getSheet = (id) => local(read(SHEET + id, null));
export const allSheets = () =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(SHEET))
    .map((k) => local(read(k, null)))
    .filter((s) => s && s.id !== DEFINITIONS);
export function saveSheet(id, patch, touch = false) {
  const s = {
    ...(getSheet(id) || { id, text: '', meta: [], created: Date.now(), modified: Date.now() }),
    ...patch,
    region: settings.region,
  };
  if (touch) s.modified = Date.now();
  write(SHEET + id, s);
  return s;
}
export const newSheet = (props = {}) => saveSheet(crypto.randomUUID?.() || String(Date.now()) + Math.random(), props);
export const removeSheet = (id) => localStorage.removeItem(SHEET + id);

export const getFolders = () => read('calc.folders', []);
export const setFolders = (f) => write('calc.folders', f);
export const lastOpen = () => read('calc.open', null);
export const setLastOpen = (id) => write('calc.open', id);
// When this was last on screen; with no record, now.
export const leftAt = () => read('calc.left', Date.now());
export const setLeft = () => write('calc.left', Date.now());
// Where each sheet was left: the cursor, the line at the top and how far it was scrolled past.
export const getPlace = (id) => read('calc.places', {})[id];
export const setPlace = (id, place) => {
  const { [id]: _, ...rest } = read('calc.places', {});
  write(
    'calc.places',
    Object.fromEntries([...Object.entries(rest).filter(([k]) => localStorage.getItem(SHEET + k)), [id, place]].slice(-200)),
  );
};
export const getRates = () => read('calc.rates', null);
export const setRates = (r) => write('calc.rates', r);
export const getPastRates = () => read('calc.pastrates', {}); // day -> rates that day
export const setPastRates = (r) => write('calc.pastrates', Object.fromEntries(Object.entries(r).slice(-150)));

export const titleOf = (s) =>
  (s.text.split('\n').find((l) => l.trim()) || '')
    .replace(/^\s*#+\s*/, '')
    .replace(/⟦\d+⟧/g, '…')
    .trim()
    .slice(0, 80) || 'New sheet';
export const backup = () =>
  JSON.stringify(
    {
      app: 'calc',
      saved: new Date().toISOString(),
      folders: getFolders(),
      sheets: [...allSheets(), getSheet(DEFINITIONS)].filter(Boolean),
    },
    null,
    1,
  );
// One copy of everything each day this is opened, for the last seven such days.
const DAILY = 'calc.daily.';
export const dailyBackups = () =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(DAILY))
    .sort()
    .reverse()
    .map((k) => ({ day: k.slice(DAILY.length), json: localStorage.getItem(k) }));
export function backupToday() {
  const k = DAILY + new Date().toLocaleDateString('sv');
  if (localStorage.getItem(k) || !allSheets().some((s) => s.text.trim())) return;
  try {
    localStorage.setItem(k, backup());
  } catch (e) {
    console.warn('No room for a daily backup', e);
  }
  dailyBackups()
    .slice(7)
    .forEach((b) => localStorage.removeItem(DAILY + b.day));
}
// Going back to a daily backup brings its sheets back as they were that day; sheets made since are kept.
export function restoreDay(json) {
  const b = JSON.parse(json);
  for (const s of b.sheets) write(SHEET + s.id, s);
  setFolders([...new Set([...getFolders(), ...b.folders])]);
  return b.sheets.length;
}
// Restoring adds to what is here; a sheet already present is replaced only by a newer copy.
export function restore(json) {
  const b = JSON.parse(json);
  if (b.app !== 'calc' || !Array.isArray(b.sheets)) throw new Error('not a backup');
  let n = 0;
  for (const s of b.sheets) {
    if (typeof s?.id !== 'string' || typeof s.text !== 'string') continue;
    const here = getSheet(s.id);
    if (!here || here.modified < s.modified) {
      write(SHEET + s.id, s);
      n++;
    }
  }
  setFolders([...new Set([...getFolders(), ...(b.folders || []).filter((f) => typeof f === 'string')])]);
  return n;
}
