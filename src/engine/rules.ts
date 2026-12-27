import type { Cx } from './context.ts';
import type { Value } from './values.ts';

/* Rewriting rules, applied in the order they are listed:
     [example, pattern, replacement]   the replacement is a string, or a function given cx before what replace() would give it
     [example, function]               the function takes the text and cx, and gives the text back
   The test runs every example, and fails if its rule was not used. */
type Example = string;
type Found = string; // one group of a match; undefined when it took no part, which the pattern tells and the type does not
export type Rule =
  [Example, pattern: RegExp, to: string | ((cx: Cx, ...found: Found[]) => string)] | [Example, (text: string, cx: Cx) => string];
export type Ev = (text: string) => Value; // works out part of a phrase
// A phrase and what it comes to: null when it is not one after all. A plain one does not count as a phrase in the answer.
export type Phrase = [Example, pattern: RegExp, (found: Found[], cx: Cx, ev: Ev) => Value | null | undefined | false, plain?: boolean];
export const watch: { used: ((rule: Rule | Phrase) => void) | null } = { used: null }; // for the test: called with each rule that did something

export function rewrite(rules: Rule[], s: string, cx: Cx) {
  for (const rule of rules) {
    const [, pattern, to] = rule,
      was = s;
    s =
      typeof pattern === 'function'
        ? pattern(s, cx)
        : typeof to === 'function'
          ? s.replace(pattern, (...m) => to(cx, ...m))
          : s.replace(pattern, to!);
    if (watch.used && s !== was) watch.used(rule);
  }
  return s;
}
