// A sheet: statements worked out from top to bottom.
import { toUS } from '../numbers.js';
import { zoneOffset } from '../zones.js';
import { findUnit, defineUnit } from './amounts.js';
import { plus, times } from './arithmetic.js';
import { configure, custom } from './context.js';
import { evaluateLine } from './entries.js';
import { TAX } from './phrases.js';
import { hold, esc, mentions } from './placeholders.js';
import { evaluate } from './read.js';
import { Totals, addUp, avg } from './totals.js';
import { CalcError, fail, isMoney } from './values.js';
import { toLocal, format, cents } from './write.js';

export const NAMED =
  /^\s*((?:\d+(?:st|nd|rd|th) |(?:19|20)\d\d )?\p{L}(?:[\p{L}\p{N}_ '’&-]|(?<=\p{L})\/(?=\p{L}[^=/]*=\s*[^\s=])|(?<=[\p{L} ])%|(?<= )\([\p{L} ]+\))*?)\s*([-+*/×÷])?=(?!=)/u; // also what the editor takes for a name
const NAME = new RegExp(NAMED.source + '\\s*(.*)$', 'u');
const LABEL = /^((?:[^:]*[\p{L})"][^:]*)):(?:\s+|$)(.*)$/u;
// Where a line mentions others by number, as in line3 + 5. Not in a label, a note or a quotation, or where line3 is a value's own name.
export function lineRefs(text, names) {
  const skip = LABEL.exec(text),
    from = skip ? text.length - skip[2].length : 0,
    end = /(^|\s)\/\/.*$/.exec(text)?.index ?? text.length;
  if (/^\s*#{1,6}\s/.test(text)) return [];
  return [...text.matchAll(/"[^"]*"|(?<![\p{L}\p{N}_#])line(\d+)(?![\p{L}\p{N}_])(?!\s*[-+]?=(?!=))/giu)]
    .filter((m) => m[1] && m.index >= from && m.index < end && !names.has(m[0].toLowerCase()))
    .map((m) => ({ from: m.index, to: m.index + m[0].length, n: +m[1] }));
}
// Lines that take something off: "Discount 10%", "Coupon $5".
const OFF =
  /^(?:[\p{L}' -]*\s)?(?:discount|coupon|rebate|voucher|markdown)\s*[:=]?\s*(?:\d[\d.,]*\s?%|[$€£¥₹]\s?\d[\d.,]*)$|^(?:less\s+)?(?:\d[\d.,]*\s?%|[$€£¥₹]\s?\d[\d.,]*)\s+(?:off|discount|coupon|rebate|voucher|markdown)$/iu;
const TITLE =
  /^(?:invoice|quote|order|week|day|month|year|trip|phase|part|chapter|room|section|version|project|budget|sprint|(?:party|table|group|class|team) of)\s+#?\d+$|^\p{L}[\p{L} ]* (?:19|20)\d\d$/iu;
const TAXNAME = new RegExp(`^${TAX}$`, 'i');

// Runs something that may not work out: null then, and anything but a wrong sum still stops the program.
const attempt = (f) => {
  try {
    return f();
  } catch (e) {
    if (e instanceof CalcError) return null;
    throw e;
  }
};

class Sheet {
  results = [];
  tags = {}; // tag -> the values that have it
  refs = {}; // line id -> its value and row, for linked answers
  defined = {}; // name -> the row that last gave it a value
  gone = new Set(); // names that ended at a divider
  totals = new Totals();
  prev = null; // the answer above, and where it is
  prevRow = -1;
  chained = -1; // the last row that carried on from the one above

  constructor(opts) {
    const at = opts.now ?? new Date(),
      zone = opts.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      utc = +at;
    this.opts = opts;
    this.vars = Object.assign(Object.create(null), opts.globals);
    this.names = new Set(Object.keys(this.vars));
    this.setting = {
      vars: this.vars,
      now: utc + zoneOffset(zone, utc) * 6e4,
      utc,
      zone,
      rates: opts.rates,
      past: opts.past,
      dayFirst: opts.dayFirst,
    };
  }
  has(name) {
    return name.toLowerCase() in this.vars;
  }
  use(row) {
    this.results[row].used = true;
  }
  count(rows) {
    for (const row of rows || []) this.results[row].summed = true;
  }

  add(raw, row) {
    const text = raw.replace(/(^|\s)\/\/.*$/, '');
    this.results.push(this.marker(text) || this.answer(text, row));
  }

  // Headings, dividers and blank lines.
  marker(text) {
    if (/^\s*#{1,6}\s/.test(text)) {
      this.totals.clear();
      this.prev = null;
      return { kind: 'heading' };
    }
    if (/^\s*-{3,}\s*$/.test(text)) {
      this.totals.clear();
      if (!this.opts.keepNames) this.forget();
      return { kind: 'divider' };
    }
    return text.trim() ? null : { kind: 'blank', canTotal: this.totals.items.length > 1 };
  }
  // A divider ends the names above it, apart from those defined for every sheet.
  forget() {
    const { globals = {} } = this.opts;
    this.tags = {};
    for (const n in this.vars) {
      if (this.vars[n] === globals[n]) continue;
      if (n in globals) this.vars[n] = globals[n];
      else {
        delete this.vars[n];
        this.gone.add(n);
      }
    }
  }

  answer(text, row) {
    // body is what is left to work out; the steps below take the rest of the line off it, or put answers into it.
    const line = {
      text,
      row,
      body: text,
      name: null,
      op: null,
      tags: [],
      cx: { ...this.setting, vals: [], hasInput: false, uses: new Set() },
      from: [], // the rows whose answers it uses by link or as the one above
    };
    try {
      this.readLinks(line);
      this.readLabel(line);
      const instead = this.readCondition(line) || this.readUnit(line) || this.readName(line);
      if (instead) return instead;
      this.readTags(line);
      this.readTotal(line);
      this.readPrevious(line);
      return this.record(line, this.workOut(line));
    } catch (e) {
      if (!(e instanceof CalcError)) throw e;
      return { kind: 'none', error: e.message || undefined, part: e.message ? this.soFar(line) : undefined, name: line.name };
    }
  }
  put(line, v) {
    line.cx.hasInput = true;
    return hold(v, line.cx);
  }

  // line3, and ⟦7⟧ for the answer of the line whose id is 7
  readLinks(line) {
    const { cx } = line,
      names = Object.keys(this.vars);
    for (const { from, to, n } of lineRefs(line.body, new Set(names)).reverse()) {
      if (!this.results[n - 1]?.value) fail(`line ${n} has no answer above`);
      line.body = `${line.body.slice(0, from)}⟦-${n}⟧${line.body.slice(to)}`;
    }
    // A linked answer beside another value has a sign missing: multiplying them would look like a real answer.
    if (/⟦/.test(line.body) && !/\b(?:max|min|sum|average|avg|mean|median|count|gcd|lcm|total)\b/i.test(line.body)) {
      const known = names.map(esc).join('|');
      const value = `[\\d$€£¥₹⟦]${known && `|(?:${known})(?![\\p{L}\\p{N}_])`}`,
        before = `[\\d%⟧]${known && `|(?<![\\p{L}\\p{N}_])(?:${known})`}`;
      if (new RegExp(`⟧\\s*(?:${value})|(?:${before})\\s*⟦`, 'iu').test(line.body)) fail('needs a sign between the values');
    }
    line.body = line.body.replace(/⟦(-?\d+)⟧/g, (r, id) => {
      const ref = id < 0 ? { v: this.results[-id - 1].value, row: -id - 1 } : this.refs[id] || fail('linked line has no answer above');
      line.from.push(ref.row);
      return ` ${this.put({ cx }, ref.v)} `;
    });
  }

  // "Lunch: $12" is $12, and "Total:" on its own is a total.
  readLabel(line) {
    const m = LABEL.exec(line.body);
    if (!m) return;
    const total = /^\s*(?:sub|grand )?total\s*:/i.test(line.body) && (this.totals.items.length || this.totals.subs.length);
    line.body = m[2] || (total ? m[1] : '');
  }

  // if … then x = 5 else x = 6
  readCondition(line) {
    const m = /^\s*if\s+(.+?)\s+then\s+(.+?)(?:\s+else\s+(.+))?\s*$/i.exec(line.body);
    if (!m || !NAME.test(m[2])) return null;
    line.cx.hasInput = true;
    const c = evaluate(m[1], line.cx);
    if (c.t !== 'bool') fail();
    line.body = c.b ? m[2] : m[3];
    return line.body ? null : { kind: 'blank' };
  }

  // 1 crate = 12 lb, signup = new unit
  readUnit(line) {
    let m = /^\s*1\s+(\p{L}[\p{L} -]*?)\s*=\s*(\S.*)$/u.exec(line.body);
    if (m && !findUnit(m[1])?.some(([u]) => u.cur || u.time)) {
      line.cx.hasInput = true;
      defineUnit(m[1], evaluate(m[2], line.cx), line.cx);
      return { kind: 'unit' };
    }
    m = /^\s*(\p{L}[\p{L} -]*?)\s*=\s*new unit\s*$/iu.exec(line.body);
    if (!m) return null;
    defineUnit(m[1], null, line.cx);
    return { kind: 'unit' };
  }

  // rent = $2,000, rent += $50, and "trip cost =" for the subtotal
  readName(line) {
    const { cx } = line,
      m = NAME.exec(line.body),
      above = this.totals.items.length;
    if (m && !/^if\s/i.test(m[1])) {
      line.name = m[1].trim().toLowerCase();
      line.op = m[2];
      line.body = m[3];
    }
    line.body = line.body.replace(/=\s*$/, '').trim();
    if (line.body) return null;
    if (line.name && !line.op) {
      // "half of 80 =" is a sum with its equals sign, not a name waiting for a value
      if (!(line.name in this.vars)) {
        const said = m[1].trim(),
          was = cx.hasInput;
        cx.hasInput = true;
        const v = attempt(() => evaluate(said, cx));
        cx.hasInput = was;
        if (v && !v.loose && (/\d/.test(said) || !above)) {
          line.name = null;
          line.body = said;
          return null;
        }
      }
      if (above) {
        line.body = 'total';
        return null;
      }
    }
    return { kind: line.name ? 'pending' : 'blank' };
  }

  // $12 lunch #food, total of #food
  readTags(line) {
    line.body = line.body.replace(/\b(total|sum|average|avg|mean) (?:of )?#([\p{L}\p{N}_-]+)/giu, (r, k, t) => {
      const vals = this.tags[t.toLowerCase()] || fail(`nothing tagged #${t} above`);
      line.isTagSum = true;
      return this.put(line, (/^(t|s)/i.test(k) ? addUp : avg)(vals, line.cx));
    });
    line.body = line.body.replace(/(?:^|\s)#([\p{L}][\p{L}\p{N}_-]*)/gu, (r, t) => {
      line.tags.push(t.toLowerCase());
      return ' ';
    });
  }

  // "total" and "average": a line that adds up, or one that uses a total in a sum
  readTotal(line) {
    const { totals } = this;
    // total × 15% is 15% of total
    const by = /^\s*(?:(?:sub)?total\s*[×*x]\s*(?<after>.+?)|(?<before>.+?)\s*[×*x]\s*(?:sub)?total)\s*$/i.exec(line.body)?.groups,
      rate = by && (by.after ?? by.before);
    if (rate && !this.has('total') && !this.has('subtotal') && this.rateOf(rate) < 1) line.body = `${rate} of total`;
    const { body } = line;
    const word =
      /^(total|subtotal|grand total|sum|average|avg)(?=\s*$|\s*[-+*/×÷^]|\s+(?:in|as|to|less|plus|minus|times|over|per|divided|split|rounded|with|by|for)\s)/i.exec(
        body,
      );
    const used = this.totalUsed(body, word);
    if (used && (totals.items.length || totals.last) && (used === word || /[\d%\uE001]$/.test(used[1]) || this.has(used[1])))
      this.useTotal(line, used, used === word);
    else if (word && !this.has(word[1])) this.makeTotal(line, word);
  }
  // Just under a total, or in the middle of a line, "total" is only being used: total / 3, 15% of total.
  totalUsed(body, word) {
    const { totals, results } = this;
    if ('total' in this.vars || ('subtotal' in this.vars && /\bsubtotal\b/i.test(body))) return null;
    const only = ({ v, row }) => v.ofSum || (results[row].name && mentions(results[row].name, body)); // lines that look at the total, or are named here
    if (/^(?:sub)?total(?=\s*\S)/i.test(body) && totals.subs.length < 2 && totals.last && totals.items.every(only)) return word;
    return /(?<=(\S+)\s*(?:\b(?:of|on|off)\b(?: the)?|[-+*/×÷])\s*)(?:sub)?total(?=$|\s+(?:as|in|to)\s+\S+$)/i.exec(body);
  }
  useTotal(line, used, first) {
    const { totals, results } = this,
      { cx, body } = line,
      before = body.slice(0, used.index),
      after = body.slice(used.index + used[0].length);
    cx.hasInput = true;
    if (!first && (totals.items.length > 1 || totals.last)) this.dropRate(/^\s*(.+?)\s*(?:[×*x]|\bo[nf](?: the)?)\s*$/i.exec(before)?.[1]);
    const takes = /[-−–]\s*$/,
      vals = totals.within(takes.test(before) ? before.replace(takes, '').trim().toLowerCase() : null);
    // How the line looks at the total, so that budget - total, twice, gives the same answer twice.
    line.ofSum = first ? false : /\bof(?: the)?\s*$/i.test(before) ? 'part' : /\bo(?:n|ff)(?: the)?\s*$/i.test(before) ? 'whole' : 'view';
    if (first) {
      // the same money said another way, so not added to the next total
      line.again = true;
      line.part = /^\s*(?:[/÷]|in\b|as\b|to\b)/i.test(after); // a share of it, or another currency: the total itself still counts
      if (!line.part) {
        this.use(totals.last.row);
        this.count(totals.last.open);
        if (!totals.items.some(({ row }) => results[row].name)) {
          this.count(totals.items.map((x) => x.row));
          totals.items = [];
        }
      }
    }
    line.body = before + hold(!first && vals.length ? addUp(vals, cx) : totals.last.v, cx) + after;
  }
  // 15%, or the percentage a name stands for, as a number; undefined for anything else.
  rateOf(name) {
    if (/^[\d.]+ ?%$/.test(name)) return parseFloat(name) / 100;
    const v = this.vars[name.toLowerCase()];
    return v?.t === 'pct' ? v.n : undefined;
  }
  // total + tax or tax of total, with tax = 8% among the lines above: once is enough
  dropRate(name) {
    if (name && !/%/.test(name) && this.rateOf(name) !== undefined)
      this.totals.items = this.totals.items.filter((x) => x.row !== this.defined[name.toLowerCase()]);
  }
  makeTotal(line, word) {
    const { totals, results } = this,
      { cx } = line,
      rest = line.body.slice(word[0].length);
    cx.hasInput = line.isTotal = true;
    line.isSub = /^sub/i.test(word[1]);
    line.isAverage = /^a/i.test(word[1]);
    this.dropRate(/^\s*[-+×*x]\s*(.+?)\s*$/i.exec(rest)?.[1]);
    const own = totals.items.map((x) => x.v),
      sum = line.isAverage ? { vals: own.length || !totals.last ? own : totals.last.vals } : totals.pool(word[1]);
    if (!sum.vals.length) fail('nothing above to add up');
    sum.v = (line.isAverage ? avg : addUp)(sum.vals, cx);
    // A share or another currency is only another look at the lines above, which still count themselves.
    line.part = !line.isAverage && /^\s*(?:[/÷]|in\b|as\b|to\b|per\b|split\b|divided\b)/i.test(rest);
    line.sum = sum;
    line.body = hold(sum.v, cx) + rest;
  }

  // The answer above: named, or understood when the line starts with a sign.
  readPrevious(line) {
    const { prev } = this;
    if (this.isBullet(line.body)) line.body = line.body.replace(/^\s*[*×]\s+/, '');
    if (prev && this.carriesOn(line)) {
      line.carried = true;
      line.from.push(this.prevRow);
      line.body = `${this.put(line, prev)} ${line.body}`;
    }
    line.body = line.body.replace(/\b(prev|previous|ans)\b/gi, (r) => {
      if (this.has(r)) return r;
      if (!prev) fail('no answer above');
      line.from.push(this.prevRow);
      return this.put(line, prev);
    });
  }
  // * Milk $3: a list
  isBullet(body) {
    if (/^\s*[*×]\s+[$€£¥₹]/.test(body)) return !this.prev || isMoney(this.prev);
    if (!/^\s*[*×]\s+\p{L}/u.test(body)) return false;
    const rest = body.trim().slice(1).trim().toLowerCase();
    return (
      !Object.keys(this.vars).some((n) => rest.startsWith(n)) &&
      !/^(?:\p{L}+\s*\(|(?:pi|half|a|an|the|one|two|three|twice|double|sqrt|square|cube)\b)/iu.test(rest)
    );
  }
  carriesOn({ body, row }) {
    if (this.opts.carry === false) return false;
    const s = body.trim(),
      below = this.prevRow === row - 1;
    if (/^[+*/×÷^]/.test(s)) return !(below && s[0] === '+' && this.prev.minus);
    // "- $20" under an amount is an amount of its own, unless that one is a total or already carried on.
    if (!/^[-−–]\s/.test(s) || !below || (this.chained !== this.prevRow && this.totals.last?.row !== this.prevRow)) return false;
    return /^[-−–]\s+[^\p{L}]/u.test(s) || this.has(s.slice(1).trim());
  }

  workOut(line) {
    const { cx, body, name, op } = line,
      { opts, vars } = this;
    cx.hasInput ||= /\d/.test(body) || Object.keys(vars).some((n) => mentions(n, body));
    if (/[-+*/×÷^=]/.test(body)) for (const n of this.gone) if (mentions(n, body)) fail(`${n} ended at the divider`);
    if (/^[a-df-z]\s*[-+]\s*\S/i.test(body) && !this.has(body[0])) fail(); // x + 1, before x has a value
    line.written = body;
    let v = evaluateLine(body, cx);
    delete v.group;
    if (v.loose) v = { ...v, loose: undefined };
    if (v.t === 'pct' && /\b(?:is|as|what|to|in|of)\b|[*/×÷+]/i.test(body)) v = { ...v, found: true };
    if (op) v = (/[-+]/.test(op) ? plus : times)(vars[name] || fail(`${name} has no value yet`), v, /[+*×]/.test(op) ? 1 : -1, cx);
    return opts.localUnits ? toLocal(v, body, opts.system, cx) : v;
  }

  // Writes the answer, and keeps what later lines need to know about it.
  record(line, v) {
    const { row, name, op, cx, text } = line,
      { opts, results, totals } = this;
    const look = { ...opts.format, ...opts.formats?.[row] },
      shown = format(v, cx, { ...look, exact: !!name });
    if (name) v = this.define(name, v, text);
    // tax = 8%, then $100 × tax: the tax is in that line now, and adding it to the total as well would charge it twice
    for (const k of [...line.from, ...[...cx.uses].filter((n) => n in this.defined).map((n) => this.defined[n])])
      if (results[k].value?.t === 'pct') {
        this.use(k);
        totals.items = totals.items.filter((x) => x.row !== k);
      }
    if (op && name in this.defined) {
      this.use(this.defined[name]);
      const item = totals.items.find((x) => x.row === this.defined[name]);
      if (item)
        Object.assign(item, { v, row }); // b += $2: the b above is this much now
      else if (!results[this.defined[name]].summed) totals.items.push({ v, row, name });
    }
    if (name) this.defined[name] = row;
    if (!name && !((look.dp ?? v.dp) > 2) && look.cents !== false) v = cents(v); // a name keeps the full amount, and shows it
    if (line.carried) {
      this.chained = row;
      // "+ $5" under an amount makes one amount of the two; "× 2" is an answer of its own, like one with a link in it
      if (/^\s*[-+−–]/.test(text)) {
        this.use(this.prevRow);
        totals.replace(this.prevRow);
      }
    }

    const said = text.replace(/#\S+/g, '').trim();
    if (!op && OFF.test(said)) v = { ...v, off: true };
    if (!name && TITLE.test(said)) v = { ...v, title: true };
    const aside = (line.isTotal && line.isAverage) || line.part || line.ofSum === 'view' || undefined, // budget - total only looks at the lines above
      sums = line.isTotal && !aside ? line.sum.rows : undefined;
    if (line.isTotal) this.closeTotal(line, v);
    else if (!op && !line.isTagSum && !line.again) {
      if (line.ofSum === 'whole') {
        this.count(totals.items.map((x) => x.row));
        totals.items = [];
      } // 8% on total: the new total
      totals.items.push({ v: line.ofSum ? { ...v, ofSum: line.ofSum, ofPart: line.ofSum === 'part' } : v, row, name });
    }
    for (const t of line.tags) (this.tags[t] ||= []).push(v);
    this.prev = /^[-−–]\s/.test(said) && !line.carried ? { ...v, minus: true } : v;
    this.prevRow = row;
    if (opts.ids?.[row]) this.refs[opts.ids[row]] = { v, row };
    return {
      kind: line.isTotal ? 'total' : 'value',
      text: shown,
      value: v,
      name,
      phrase: cx.phrase || undefined,
      canTotal: totals.items.length > 1 || undefined,
      used: line.isTagSum || undefined,
      sums,
      aside,
    };
  }
  define(name, v, text) {
    if (/(?:per|\/|each) ?(?:person|head|guest)?\s*$/i.test(text)) v = { ...v, each: true };
    if (v.t === 'pct' && TAXNAME.test(name)) v = { ...v, tax: true };
    this.vars[name] = v;
    this.names.add(name);
    this.gone.delete(name);
    return v;
  }
  closeTotal({ sum, part, isSub, isAverage, row }, v) {
    if (isAverage) return;
    const { totals, results } = this;
    if (!part) {
      this.count(sum.rows);
      for (const x of sum.from) {
        this.use(x.row);
        this.count(results[x.row].open);
      }
    }
    totals.last = { v: part ? sum.v : v, row, vals: sum.vals, open: part ? sum.rows : undefined };
    totals.subs = isSub && !part ? [...totals.subs.filter((x) => !sum.from.includes(x)), totals.last] : [];
    totals.items = [];
  }

  // While "200 kg in l" is on its way to "lb", the editor can show the part before it.
  soFar({ written, cx }) {
    const before = written?.replace(/\s*(?:\s(?:in|to|as)\s|[-+*/×÷−])\s*\S+\s*$/i, '');
    return before && before !== written ? (attempt(() => format(evaluateLine(before, cx), cx, this.opts.format)) ?? undefined) : undefined;
  }
}

export function calculate(source, opts = {}) {
  configure(opts);
  const sheet = new Sheet(opts);
  toUS(source, opts.format?.region)
    .split('\n')
    .forEach((raw, row) => sheet.add(raw, row));
  return { results: sheet.results, names: [...sheet.names], vars: sheet.vars, units: custom, canTotal: sheet.totals.items.length > 1 };
}
