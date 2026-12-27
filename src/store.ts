import type { Kind, Rates, Spans, System } from './engine.ts';
import type { Meta } from './lines.ts';
import { rewrite, type Region } from './numbers.ts';

// Sheets live in this browser, one key each, so two open tabs never overwrite each other's sheets.
const read = <T>(k: string, d: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
const SHEET = 'calc.sheet.';
export const DEFINITIONS = 'definitions';

type Side = 'left' | 'center' | 'right';
export interface Settings {
  theme: 'auto' | 'light' | 'dark';
  size: number;
  commas: boolean; // while typing
  shorten: 'exact' | 'always' | 'never';
  dp: 'auto' | number; // or a number as text, saved by an earlier version
  dayFirst: boolean;
  numbers: boolean; // line numbers
  region: Region;
  system: System;
  copyAs: 'answer' | 'line' | 'number';
  holidaysOff: boolean;
  sort: 'modified' | 'created' | 'title';
  heading: boolean; // new sheets start with one
  dividers: boolean; // a divider ends the names above it
  spaces: boolean;
  times: boolean; // * is typed as ×
  brackets: boolean;
  carry: boolean;
  answerClick: 'link' | 'text' | 'copy';
  yen: string;
  dayHours: number;
  printNumbers: boolean;
  printTotal: boolean;
  printNotes: boolean;
  printColours: boolean;
  printFont: 'sans' | 'serif' | 'mono';
  printSize: 'small' | 'medium' | 'large';
  align: Side;
  answerAlign: Side;
  opening: number; // minutes away before a new sheet is opened; 0 for never
  speak: 'off' | 'aloud' | 'reader';
  spans: Spans;
  grouping: boolean; // thousands separators in answers
  cents: boolean;
  zeros: boolean;
  codes: boolean;
  dollar: string;
  compound: boolean;
  localUnits: boolean;
  renaming: 'ask' | 'always' | 'never';
  total: Kind | 'hidden';
  sidebar: boolean;
  keyset: string;
  keypad: boolean;
  pins: string[]; // currencies at the front of the row
}
export interface Sheet {
  id: string;
  text: string;
  meta: Meta;
  created: number;
  modified: number;
  region?: Region;
  folder?: string;
  pinned?: boolean;
  archived?: boolean;
  trashed?: boolean;
}
export interface Place {
  at: number; // the cursor
  top: number; // the start of the line at the top
  past: number; // how far that line is scrolled past, in pixels
}

export const defaults: Settings = {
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
export const settings: Settings = { ...defaults, ...read<Partial<Settings>>('calc.settings', {}) };
export const setSetting = <K extends keyof Settings>(k: K, v: Settings[K]) => {
  settings[k] = v;
  write('calc.settings', settings);
};

// A sheet remembers how its numbers are written, and is rewritten when that is no longer the region in use.
const local = (s: Sheet | null) =>
  s && (s.region || 'us') !== settings.region ? { ...s, text: rewrite(s.text, s.region, settings.region), region: settings.region } : s;
export const getSheet = (id: string) => local(read<Sheet | null>(SHEET + id, null));
export const allSheets = () =>
  Object.keys(localStorage)
    .filter((k) => k.startsWith(SHEET))
    .map((k) => local(read<Sheet | null>(k, null)))
    .filter((s): s is Sheet => s !== null && s.id !== DEFINITIONS);
export function saveSheet(id: string, patch: Partial<Sheet>, touch = false) {
  const s: Sheet = {
    ...(getSheet(id) || { id, text: '', meta: [], created: Date.now(), modified: Date.now() }),
    ...patch,
    region: settings.region,
  };
  if (touch) s.modified = Date.now();
  write(SHEET + id, s);
  return s;
}
export const newSheet = (props: Partial<Sheet> = {}) => saveSheet(crypto.randomUUID?.() || String(Date.now()) + Math.random(), props);
export const removeSheet = (id: string) => localStorage.removeItem(SHEET + id);

export const getFolders = () => read<string[]>('calc.folders', []);
export const setFolders = (f: string[]) => write('calc.folders', f);
export const lastOpen = () => read<string | null>('calc.open', null);
export const setLastOpen = (id: string) => write('calc.open', id);
// When this was last on screen; with no record, now.
export const leftAt = () => read('calc.left', Date.now());
export const setLeft = () => write('calc.left', Date.now());
// Where each sheet was left: the cursor, the line at the top and how far it was scrolled past.
export const getPlace = (id: string): Place | undefined => read<Record<string, Place>>('calc.places', {})[id];
export const setPlace = (id: string, place: Place) => {
  const { [id]: _, ...rest } = read<Record<string, Place>>('calc.places', {});
  write(
    'calc.places',
    Object.fromEntries([...Object.entries(rest).filter(([k]) => localStorage.getItem(SHEET + k)), [id, place]].slice(-200)),
  );
};
export interface Fetched {
  at: number;
  rates: Rates;
}
export const getRates = () => read<Fetched | null>('calc.rates', null);
export const setRates = (r: Fetched) => write('calc.rates', r);
export const getPastRates = () => read<Record<string, Rates | null>>('calc.pastrates', {}); // day -> rates that day
export const setPastRates = (r: Record<string, Rates | null>) => write('calc.pastrates', Object.fromEntries(Object.entries(r).slice(-150)));

export const titleOf = (s: Pick<Sheet, 'text'>) =>
  (s.text.split('\n').find((l) => l.trim()) || '')
    .replace(/^\s*#+\s*/, '')
    .replace(/⟦\d+⟧/g, '…')
    .trim()
    .slice(0, 80) || 'New sheet';
export interface Backup {
  folders: string[];
  sheets: Sheet[];
}
export const backup = () =>
  JSON.stringify(
    {
      app: 'calc',
      saved: new Date().toISOString(),
      folders: getFolders(),
      sheets: [...allSheets(), getSheet(DEFINITIONS)].filter((s) => s !== null),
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
    .map((k) => ({ day: k.slice(DAILY.length), json: localStorage.getItem(k) ?? '' }));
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
export function restoreDay(json: string) {
  const b: Backup = JSON.parse(json);
  for (const s of b.sheets) write(SHEET + s.id, s);
  setFolders([...new Set([...getFolders(), ...b.folders])]);
  return b.sheets.length;
}
// Restoring adds to what is here; a sheet already present is replaced only by a newer copy.
export function restore(json: string) {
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
  setFolders([...new Set([...getFolders(), ...(b.folders || []).filter((f: unknown) => typeof f === 'string')])]);
  return n;
}
