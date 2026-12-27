// The calculator without the page: lines of text in, answers out. src/engine/ has the parts, from values up to whole sheets.
export { calculate, lineRefs, NAMED } from './engine/sheet.js';
export { summarize, sheetTotal, lastTotal, rangeTotal } from './engine/totals.js';
export { plural } from './engine/amounts.js';
export { bare, shortens } from './engine/write.js';
