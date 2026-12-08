// GFM tables as text: cells of a row, display width, aligning the pipes.
// Only pure text functions here; the live preview uses them in editors/tableEdit.ts and editors/livePreview.ts.

export interface Span { from: number; to: number }

const TABLE_DELIM = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** Ranges of Markdown tables (header row + delimiter row + rows), outside of code blocks. */
export function tableRanges(text: string, from: number, to: number): Span[] {
  const out: Span[] = [];
  const lines = text.slice(from, to).split('\n');
  const starts: number[] = [];
  let p = from;
  for (const l of lines) { starts.push(p); p += l.length + 1; }
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { fence = !fence; continue; }
    if (fence) continue;
    if (lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TABLE_DELIM.test(lines[i + 1])) {
      let j = i + 2;
      while (j < lines.length && lines[j].trim() && lines[j].includes('|')) j++;
      out.push({ from: starts[i], to: starts[j - 1] + lines[j - 1].length });
      i = j - 1;
    }
  }
  return out;
}

/** Cells of a table row: the raw text between the pipes (padding included, `\|` stays inside a cell). */
export function splitRow(line: string): Span[] {
  const cells: Span[] = [];
  let start = /^\s*/.exec(line)![0].length;
  if (line[start] === '|') start++;
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') { cells.push({ from: start, to: i }); start = i + 1; }
  }
  if (line.slice(start).trim()) cells.push({ from: start, to: line.length });
  return cells;
}

const WIDE = /\p{Extended_Pictographic}|[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Columns a text takes in a monospace font: a character with its accents is one, CJK and emoji are two. */
export function textWidth(s: string): number {
  let w = 0;
  for (const { segment } of graphemes.segment(s)) w += WIDE.test(segment) ? 2 : 1;
  return w;
}

const isDelimiter = (cell: string) => /^\s*:?-+:?\s*$/.test(cell);

/**
 * Padding that lines up the pipes of `rows` (the lines of one table) without changing the text: per cell the number
 * of characters to show at `at` (in the line). In the delimiter row the dashes grow, elsewhere the space before the pipe.
 */
export function tablePads(rows: string[]): { row: number; at: number; text: string }[] {
  const cells = rows.map(splitRow);
  const widths: number[] = [];
  cells.forEach((r, i) => r.forEach((c, k) => { widths[k] = Math.max(widths[k] ?? 0, textWidth(rows[i].slice(c.from, c.to))); }));
  const out: { row: number; at: number; text: string }[] = [];
  cells.forEach((r, i) => r.forEach((c, k) => {
    const raw = rows[i].slice(c.from, c.to), n = widths[k] - textWidth(raw);
    if (n <= 0) return;
    const dash = i === 1 && isDelimiter(raw);
    out.push({ row: i, at: dash ? c.from + raw.lastIndexOf('-') + 1 : c.to, text: (dash ? '-' : ' ').repeat(n) });
  }));
  return out;
}

/** The table with every cell padded to the width of its column: `| a   | b |`, the delimiter row `| --- | :-: |`. */
export function alignTable(text: string): string {
  const rows = text.split('\n');
  const indent = rows.map((l) => /^\s*/.exec(l)![0]);
  const cells = rows.map((l) => splitRow(l).map((c) => l.slice(c.from, c.to).trim()));
  const n = cells[0].length;
  for (const r of cells) while (r.length < n) r.push('');
  const widths: number[] = [];
  cells.forEach((r, i) => r.forEach((c, k) => { widths[k] = Math.max(widths[k] ?? 3, i === 1 ? 3 : textWidth(c)); }));
  return cells.map((r, i) => indent[i] + '| ' + r.map((c, k) => {
    if (i !== 1) return c + ' '.repeat(widths[k] - textWidth(c));
    const left = c.startsWith(':'), right = c.length > 1 && c.endsWith(':');
    return (left ? ':' : '-') + '-'.repeat(widths[k] - 2) + (right ? ':' : '-');
  }).join(' | ') + ' |').join('\n');
}
