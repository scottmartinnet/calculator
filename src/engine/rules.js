/* Rewriting rules, applied in the order they are listed:
     [example, pattern, replacement]   the replacement is a string, or a function given cx before what replace() would give it
     [example, function]               the function takes the text and cx, and gives the text back
   The test runs every example, and fails if its rule was not used. */
export const watch = { used: null };          // for the test: called with each rule that did something

export function rewrite(rules, s, cx) {
  for (const rule of rules) {
    const [, pattern, to] = rule, was = s;
    s = typeof pattern === 'function' ? pattern(s, cx) : s.replace(pattern, typeof to === 'function' ? (...m) => to(cx, ...m) : to);
    if (watch.used && s !== was) watch.used(rule);
  }
  return s;
}
