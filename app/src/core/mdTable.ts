// GFM tables as text: cells of a row, display width, aligning the pipes, changes for editing a drawn table.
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

// ---------------------------------------------------------------------------------------------
// Editing a drawn table: every step is a small change of the table text (positions in it). Rows are counted as lines:
// 0 the header, 1 the delimiter row, 2… the body.

export interface Change { from: number; to: number; insert: string }

interface Row { from: number; text: string; cells: Span[] }

function rowsOf(text: string): Row[] {
  let p = 0;
  return text.split('\n').map((l) => { const r = { from: p, text: l, cells: splitRow(l) }; p += l.length + 1; return r; });
}

/** Text of a cell as typed, a `\|` as a pipe. */
export function cellText(text: string, row: number, col: number): string {
  const r = rowsOf(text)[row], c = r?.cells[col];
  return c ? r.text.slice(c.from, c.to).trim().replace(/\\\|/g, '|') : '';
}

/** Sets the text of a cell; a pipe in it is escaped. A row that is too short gets the missing cells. */
export function setCell(text: string, row: number, col: number, value: string): Change[] {
  const r = rowsOf(text)[row], c = r.cells[col], v = value.trim().replace(/\|/g, '\\|');
  if (c) {
    const raw = r.text.slice(c.from, c.to);
    if (!raw.trim()) return v ? [{ from: r.from + c.from, to: r.from + c.to, insert: ` ${v} ` }] : [];
    return [{ from: r.from + c.from + raw.length - raw.trimStart().length, to: r.from + c.to - (raw.length - raw.trimEnd().length), insert: v }];
  }
  const end = r.text.trimEnd().length, closed = !r.cells.length || r.cells[r.cells.length - 1].to < end;
  return [{ from: r.from + end, to: r.from + end, insert: (closed ? '' : ' |') + '  |'.repeat(col - r.cells.length) + ` ${v} |` }];
}

/** An empty row before row `at` (2 … number of rows): as wide as the cells of the delimiter row, so an aligned table stays aligned. */
export function insertRow(text: string, at: number): Change[] {
  const rows = rowsOf(text), d = rows[1];
  const line = /^\s*/.exec(d.text)![0] + '|' + d.cells.map((c) => ' '.repeat(Math.max(2, c.to - c.from))).join('|') + '|';
  return at < rows.length ? [{ from: rows[at].from, to: rows[at].from, insert: line + '\n' }] : [{ from: text.length, to: text.length, insert: '\n' + line }];
}

export function deleteRow(text: string, row: number): Change[] {
  const rows = rowsOf(text);
  return [{ from: rows[row].from - 1, to: rows[row].from + rows[row].text.length, insert: '' }];
}

/** Swaps body row `row` with the one above (by -1) or below (by 1). */
export function moveRow(text: string, row: number, by: 1 | -1): Change[] {
  const rows = rowsOf(text), a = rows[Math.min(row, row + by)], b = rows[Math.max(row, row + by)];
  return [{ from: a.from, to: b.from + b.text.length, insert: b.text + '\n' + a.text }];
}

/** An empty column before column `at` (0 … number of columns); ` --- ` in the delimiter row, as wide in the others. */
export function insertColumn(text: string, at: number): Change[] {
  return rowsOf(text).flatMap((r, i) => {
    const cell = i === 1 ? ' --- ' : '     ', c = r.cells[at], last = r.cells[at - 1];
    if (c) return [{ from: r.from + c.from, to: r.from + c.from, insert: at === 0 && r.text[c.from - 1] !== '|' ? `|${cell}|` : `${cell}|` }];
    if (!last || r.cells.length !== at) return [];
    const closed = last.to < r.text.trimEnd().length;
    return [{ from: r.from + last.to, to: r.from + last.to, insert: closed ? `|${cell}` : ` |${cell}|` }];
  });
}

/** Removes column `col` with one of its pipes. */
export function deleteColumn(text: string, col: number): Change[] {
  return rowsOf(text).flatMap((r) => {
    const c = r.cells[col];
    if (!c) return [];
    return [col > 0 ? { from: r.from + c.from - 1, to: r.from + c.to, insert: '' } : { from: r.from + c.from, to: r.from + Math.min(c.to + 1, r.text.length), insert: '' }];
  });
}

/** Swaps column `col` with the one to the left (by -1) or right (by 1), in every row; the alignment goes along. */
export function moveColumn(text: string, col: number, by: 1 | -1): Change[] {
  const a = Math.min(col, col + by), b = Math.max(col, col + by);
  return rowsOf(text).flatMap((r) => {
    const ca = r.cells[a], cb = r.cells[b];
    if (!ca || !cb) return [];
    return [{ from: r.from + ca.from, to: r.from + cb.to, insert: r.text.slice(cb.from, cb.to) + '|' + r.text.slice(ca.from, ca.to) }];
  });
}
