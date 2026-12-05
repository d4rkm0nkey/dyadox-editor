// Text tools for the AI, purely functional (without store, testable):
// outline as a tree, find sections by headings, read lines with numbers,
// apply targeted changes and line diff for the review view.
// Outputs and error messages go to the model: fixed English, not translated.

// ---------------------------------------------------------------------------------------------
// Outline

export interface Heading {
  level: number;
  title: string;
  /** Heading path, e.g. "Returns > Responsibility" */
  path: string;
  /** Line of the heading (1-based) */
  line: number;
  /** last line of the section including subsections */
  end: number;
}

export function lines(text: string): string[] {
  return text.split('\n');
}

export function outline(text: string): Heading[] {
  const ls = lines(text);
  const out: Heading[] = [];
  const stack: Heading[] = [];
  let fence = '';
  let start = 0;
  if (ls[0] === '---') { // skip front matter
    const close = ls.indexOf('---', 1);
    if (close > 0) start = close + 1;
  }
  for (let i = start; i < ls.length; i++) {
    const f = /^\s*(```|~~~)/.exec(ls[i]);
    if (f) { fence = fence ? (ls[i].trim().startsWith(fence) ? '' : fence) : f[1]; continue; }
    if (fence) continue;
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(ls[i]);
    if (!m) continue;
    const level = m[1].length;
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const h: Heading = { level, title: m[2], path: [...stack.map((s) => s.title), m[2]].join(' > '), line: i + 1, end: ls.length };
    out.push(h);
    stack.push(h);
  }
  // End: line before the next heading of the same or a higher level
  for (let i = 0; i < out.length; i++) {
    const next = out.slice(i + 1).find((n) => n.level <= out[i].level);
    out[i].end = next ? next.line - 1 : ls.length;
  }
  // Do not count blank lines at the end of a section
  for (const h of out) while (h.end > h.line && !ls[h.end - 1].trim()) h.end--;
  return out;
}

/** Outline as an indented tree with line ranges. */
export function formatOutline(text: string): string {
  const hs = outline(text);
  const total = lines(text).length;
  if (!hs.length) return `(no headings, ${total} lines)`;
  const minLevel = Math.min(...hs.map((h) => h.level));
  const body = hs.map((h) => `${'  '.repeat(h.level - minLevel)}- ${'#'.repeat(h.level)} ${h.title}  (lines ${h.line}–${h.end})`).join('\n');
  const intro = hs[0].line > 1 ? `Introduction before the first heading: lines 1–${hs[0].line - 1}\n` : '';
  return `${intro}${body}\n(${total} lines in total)`;
}

/** Finds a section: full path ("A > B") or unique title, case-insensitive and without #. */
export function findSection(text: string, section: string): Heading {
  const hs = outline(text);
  const norm = (s: string) => s.replace(/^#+\s*/, '').replace(/\s*>\s*/g, ' > ').trim().toLowerCase();
  const want = norm(section);
  const byPath = hs.filter((h) => h.path.toLowerCase() === want);
  if (byPath.length === 1) return byPath[0];
  const byTail = hs.filter((h) => h.path.toLowerCase().endsWith(want) && (h.path.length === want.length || h.path.toLowerCase().endsWith(' > ' + want)));
  if (byTail.length === 1) return byTail[0];
  if (byTail.length > 1) throw new Error(`Section "${section}" is ambiguous: ${byTail.map((h) => `"${h.path}"`).join(', ')}. Give the full path.`);
  throw new Error(`Section "${section}" not found. Available: ${hs.map((h) => `"${h.path}"`).join(', ') || 'no headings'}.`);
}

/** Lines with numbers ("  12| Text"), 1-based and inclusive. */
export function numbered(text: string, from = 1, to = Infinity): string {
  const ls = lines(text);
  const a = Math.max(1, from);
  const b = Math.min(ls.length, to);
  const w = String(b).length;
  const out: string[] = [];
  for (let i = a; i <= b; i++) out.push(`${String(i).padStart(w)}| ${ls[i - 1]}`);
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Changes

export type EditOp =
  | { kind: 'replace'; old: string; new: string }
  | { kind: 'replace_section'; section: string; content: string }
  | { kind: 'insert'; text: string; section?: string; position: 'start' | 'end' };

export class EditError extends Error {}

/** Removes line numbers in case the AI copied them from the read output. */
function stripNumbers(s: string): string {
  return s.split('\n').map((l) => l.replace(/^\s*\d+\| ?/, '')).join('\n');
}

function count(hay: string, needle: string): number {
  let n = 0;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) n++;
  return n;
}

/** Applies a change. Throws EditError with a message the AI can learn from. */
export function applyEdit(text: string, op: EditOp): string {
  const ls = lines(text);
  switch (op.kind) {
    case 'replace': {
      if (!op.old) throw new EditError('old_text is empty. Use insert_text to insert.');
      let old = op.old;
      let n = count(text, old);
      if (n === 0 && /^\s*\d+\| /m.test(old)) { old = stripNumbers(old); n = count(text, old); }
      if (n === 0) throw new EditError('old_text does not occur in the text. Read the place again and copy the text exactly (without line numbers).');
      if (n > 1) throw new EditError(`old_text occurs ${n} times. Include more surrounding text so that the place is unique.`);
      const i = text.indexOf(old);
      return text.slice(0, i) + op.new + text.slice(i + old.length);
    }
    case 'replace_section': {
      const h = findSection(text, op.section);
      const content = op.content.replace(/\n+$/, '');
      return [...ls.slice(0, h.line - 1), ...lines(content), ...ls.slice(h.end)].join('\n');
    }
    case 'insert': {
      const ins = lines(op.text.replace(/\n+$/, ''));
      let at: number; // index before which to insert
      if (op.section) {
        const h = findSection(text, op.section);
        at = op.position === 'start' ? h.line : h.end;
      } else at = op.position === 'start' ? 0 : ls.length;
      // At the end of a text without a trailing blank line: insert before the last empty element
      if (!op.section && op.position === 'end' && ls[ls.length - 1] === '') at = ls.length - 1;
      const before = ls.slice(0, at);
      const after = ls.slice(at);
      // Separate paragraphs cleanly
      const pad = (x: string | undefined) => x !== undefined && x.trim() !== '';
      const block = [...(pad(before[before.length - 1]) ? [''] : []), ...ins, ...(pad(after[0]) ? [''] : [])];
      return [...before, ...block, ...after].join('\n');
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Line diff (LCS) for the review view

export interface DiffLine { type: ' ' | '-' | '+'; text: string; oldNo?: number; newNo?: number }
export interface Hunk { lines: DiffLine[] }

export function diffLines(a: string, b: string): DiffLine[] {
  const A = a === '' ? [] : lines(a);
  const B = b === '' ? [] : lines(b);
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  let s = 0;
  while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
  const a2 = A.slice(p, A.length - s);
  const b2 = B.slice(p, B.length - s);
  const n = a2.length, m = b2.length;
  // LCS table from the back
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const out: DiffLine[] = [];
  for (let k = 0; k < p; k++) out.push({ type: ' ', text: A[k], oldNo: k + 1, newNo: k + 1 });
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a2[i] === b2[j]) { out.push({ type: ' ', text: a2[i], oldNo: p + i + 1, newNo: p + j + 1 }); i++; j++; }
    // Show deleted lines before the new ones
    else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) { out.push({ type: '-', text: a2[i], oldNo: p + i + 1 }); i++; }
    else { out.push({ type: '+', text: b2[j], newNo: p + j + 1 }); j++; }
  }
  for (let k = 0; k < s; k++) out.push({ type: ' ', text: A[A.length - s + k], oldNo: A.length - s + k + 1, newNo: B.length - s + k + 1 });
  return out;
}

/** Only changed places with `context` lines around them. */
export function hunks(diff: DiffLine[], context = 2): Hunk[] {
  const keep = new Set<number>();
  diff.forEach((d, i) => {
    if (d.type === ' ') return;
    for (let k = Math.max(0, i - context); k <= Math.min(diff.length - 1, i + context); k++) keep.add(k);
  });
  const out: Hunk[] = [];
  let cur: Hunk | null = null;
  let last = -2;
  for (const i of [...keep].sort((x, y) => x - y)) {
    if (i !== last + 1 || !cur) { cur = { lines: [] }; out.push(cur); }
    cur.lines.push(diff[i]);
    last = i;
  }
  return out;
}

export function diffStats(diff: DiffLine[]): { added: number; removed: number } {
  return { added: diff.filter((d) => d.type === '+').length, removed: diff.filter((d) => d.type === '-').length };
}
