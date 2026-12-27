export const $ = (id) => document.getElementById(id);
export const touch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('keypad');
export const narrow = matchMedia('(max-width: 760px)');
export const MOD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+', ALT = MOD === '⌘' ? '⌥' : 'Alt+';
export const KINDS = { total: 'Total', average: 'Average', median: 'Median', count: 'Count' };
export const several = (n) => `${n} ${n === 1 ? 'sheet' : 'sheets'}`;
export const places = (n, sheets) => (sheets ? `${sheets} other ${sheets === 1 ? 'sheet' : 'sheets'}` : `${n} ${n === 1 ? 'place' : 'places'}`);
// What every part of the page shares.
export const app = {
  view: null,             // the editor
  pad: null,              // the keypad, once there is one
  current: null,          // id of the open sheet
  dirty: false,           // it has changes not saved yet
  query: '',              // the search in the list
};
