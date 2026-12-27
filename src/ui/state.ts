import type { EditorView } from '@codemirror/view';
import type { Kind } from '../engine.ts';
import type { Keypad } from '../keypad.ts';
import { settings } from '../store.ts';

// An element that index.html has.
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const touch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('keypad');
export const narrow = matchMedia('(max-width: 760px)');
export const MOD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+',
  ALT = MOD === '⌘' ? '⌥' : 'Alt+';
export const KINDS: Record<Kind, string> = { total: 'Total', average: 'Average', median: 'Median', count: 'Count' };
export const totalKind = (): Kind => (settings.total !== 'hidden' && settings.total in KINDS ? settings.total : 'total');
// Android's back button closes what is open before it leaves the page. Menus and dialogs have this already.
export function onBack(run: () => void) {
  const w = window.CloseWatcher && new CloseWatcher();
  if (w) w.onclose = run;
  return () => w?.destroy();
}
export const several = (n: number) => `${n} ${n === 1 ? 'sheet' : 'sheets'}`;
export const places = (n: number, sheets?: number) =>
  sheets ? `${sheets} other ${sheets === 1 ? 'sheet' : 'sheets'}` : `${n} ${n === 1 ? 'place' : 'places'}`;
// What every part of the page shares.
interface App {
  view: EditorView;
  pad: Keypad | null;
  current: string;
  dirty: boolean;
  query: string;
  resume: string | null;
}
export const app: App = {
  view: null as unknown as EditorView, // the editor, made as the page starts
  pad: null, // the keypad, once there is one
  current: '', // id of the open sheet, empty while there is none
  dirty: false, // it has changes not saved yet
  query: '', // the search in the list
  resume: null, // on a phone, the sheet that takes the focus once the app is in front; the keypad shows meanwhile
};
