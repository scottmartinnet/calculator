// How numbers are written in each region. The engine works in the US form; sheets and answers are translated on the way in and out.
export const REGIONS = {
  us: { group: ',', point: '.', name: '1,234.56' },
  west: { group: '.', point: ',', name: '1.234,56' },
  east: { group: '\u00a0', point: ',', name: '1 234,56' },
};
const form = (region) => REGIONS[region] || REGIONS.us;
const RUN = /(?:\d|[.,](?=\d))(?:[\d.,]*\d)?/g;

export function toUS(text, region) {
  const { point } = form(region);
  if (point === '.') return text;
  if (region === 'east')
    text = text.replace(/(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)(?:[.,]\d+)?/g, (r) =>
      r.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'),
    );
  return text.replace(RUN, (r) => {
    if (region === 'west' && /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(r)) return r.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.'));
    return /^\d*,\d+$/.test(r) ? r.replace(',', '.') : r;
  });
}
export function fromUS(text, region) {
  const { group, point } = form(region);
  if (point === '.') return text;
  // A comma that only separates two numbers would now read as a decimal point, so it becomes a semicolon.
  return text.replace(RUN, (r) =>
    r
      .split(/,(?!\d{3}(?!\d))/)
      .map((n) => (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^\d*(?:\.\d+)?$/.test(n) ? n.replace(/[.,]/g, (c) => (c === ',' ? group : point)) : n))
      .join('; '),
  );
}
export const rewrite = (text, from, to) => (from === to ? text : fromUS(toUS(text, from), to));

const esc = (c) => (c === '.' ? '\\.' : c);
export const numberPattern = (region) => {
  const { group, point } = form(region),
    g = esc(group),
    p = esc(point);
  return new RegExp(`\\d{1,3}(?:${g}\\d{3})+(?:${p}\\d+)?|\\d+(?:${p}\\d+)?|${p}\\d+`, 'g');
};
export const separators = form;
