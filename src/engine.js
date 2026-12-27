// The calculator without the page: lines of text in, answers out. src/engine/ has the parts, from values up to whole sheets.
export { calculate, summarize, sheetTotal, lastTotal, rangeTotal, lineRefs, NAMED } from './engine/sheet.js';
export { plural } from './engine/amounts.js';
export { bare, shortens } from './engine/write.js';
