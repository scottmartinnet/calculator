import type { Piece } from './editor.ts';
import { FONTS, SIZES, INK, SHADE, type PaperLook, type PaperRow, type Total } from './export.ts';

// Lines and their answers drawn as a picture, for pasting into a message. Always on white, twice the size for sharp screens.
const PAD = 24,
  GAP = 40;

export function toImage(rows: PaperRow[], { font, size, align, colours, numbers, total }: PaperLook & { total: Total }) {
  const px = SIZES[size][1] * 1.5,
    ROW = Math.round(px * 1.65),
    WIDEST = px * 34;
  const canvas = document.createElement('canvas'),
    g = canvas.getContext('2d')!;
  const all: PaperRow[] = total ? [...rows, { kind: 'sum', parts: [[total[0]]], answer: total[1] }] : rows;
  const type = (r: PaperRow) => `${['heading', 'total', 'sum'].includes(r.kind ?? '') ? 650 : 400} ${px}px ${FONTS[font][1]}`;
  const width = (t: string) => g.measureText(t).width;
  // Each line of text is a run of [words, colour], broken between words, or inside a word too long for a whole line.
  const wrap = (r: PaperRow) => {
    g.font = type(r);
    let line: Piece[] = [];
    const out = [line];
    let w = 0;
    for (const [text, c] of r.parts)
      for (const word of text.split(/(?<=\s)/))
        for (const t of width(word) > WIDEST ? word : [word]) {
          if (w && w + width(t.trimEnd()) > WIDEST) {
            out.push((line = []));
            w = 0;
          }
          line.push([t, c]);
          w += width(t);
        }
    return out;
  };
  const long = (line: Piece[]) => line.reduce((n, [t]) => n + width(t), 0);
  const lines = all.map((r) => ({ ...r, text: wrap(r) }));
  const wide = (get: (r: (typeof lines)[number]) => number) =>
    Math.max(
      0,
      ...lines.map((r) => {
        g.font = type(r);
        return get(r);
      }),
    );
  const margin = numbers ? px * 2.2 : 0,
    left = wide((r) => Math.max(...r.text.map(long))),
    right = wide((r) => width(r.answer));
  const w = Math.ceil(PAD * 2 + margin + left + (right ? GAP + right : 0)),
    h = PAD * 2 + ROW * lines.reduce((n, r) => n + r.text.length, 0);
  canvas.width = w * 2;
  canvas.height = h * 2;
  g.scale(2, 2);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle';
  let y = PAD;
  for (const r of lines) {
    if (r.hl) {
      g.fillStyle = SHADE[r.hl];
      g.fillRect(PAD / 2, y, w - PAD, ROW * r.text.length);
    }
    if (numbers && r.no) {
      g.font = `400 ${px * 0.75}px ${FONTS[font][1]}`;
      g.fillStyle = '#777';
      g.textAlign = 'right';
      g.fillText(String(r.no), PAD + margin - px * 0.8, y + ROW / 2);
    }
    g.font = type(r);
    if (r.kind === 'divider') {
      g.fillStyle = '#ccc';
      g.fillRect(PAD + margin, y + ROW / 2, w - PAD * 2 - margin, 1);
      y += ROW;
      continue;
    }
    if (r.kind === 'total') {
      g.fillStyle = '#999';
      g.fillRect(w - PAD - width(r.answer), y, width(r.answer), 1);
    }
    if (r.kind === 'sum') {
      g.fillStyle = '#999';
      g.fillRect(PAD, y, w - PAD * 2, 1);
    }
    g.textAlign = 'left';
    r.text.forEach((line, i) => {
      let x = PAD + margin + (left - long(line)) * { left: 0, center: 0.5, right: 1 }[align];
      for (const [t, c] of line) {
        g.fillStyle = (c && INK[c]) || '#1f2422';
        g.fillText(t, x, y + ROW * (i + 0.5));
        x += width(t);
      }
    });
    g.fillStyle = colours ? '#1f6f52' : '#1f2422';
    g.textAlign = 'right';
    g.fillText(r.answer, w - PAD, y + ROW / 2);
    y += ROW * r.text.length;
  }
  return new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('too large'))), 'image/png'));
}
