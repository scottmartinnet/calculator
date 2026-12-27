// The calculator without the page: lines of text in, answers out. src/engine/ has the parts, from values up to whole sheets.
export { calculate, lineRefs, NAMED } from './engine/sheet.ts';
export { summarize, sheetTotal, lastTotal, rangeTotal } from './engine/totals.ts';
export { plural } from './engine/amounts.ts';
export { bare, shortens } from './engine/write.ts';
export type { Result } from './engine/sheet.ts';
export type { Kind } from './engine/totals.ts';
export type { Value } from './engine/values.ts';
export type { Names, Rates, Format, Options, Spans, System } from './engine/context.ts';
