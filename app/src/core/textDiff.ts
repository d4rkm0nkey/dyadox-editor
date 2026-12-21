// Difference of two texts as a ChangeSet of CodeMirror (@codemirror/state): line by line (Myers), and within the
// changed lines only the characters that differ. Live editing (core/live.ts) sends these changes to the server, and
// the undo history maps over them: a change by a visual editor at two distant places stays two small changes instead
// of one that replaces everything between them, so a change of another person in between keeps its place.
import { ChangeSet, type ChangeSpec } from '@codemirror/state';

/** Past this many changed lines the middle part is replaced as a whole; the diff stays fast for any text. */
const MAX_EDITS = 1000;

/** Lines with their line break: joined they give the text again. */
function splitLines(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (;;) {
    const i = text.indexOf('\n', start);
    if (i < 0) {
      out.push(text.slice(start));
      return out;
    }
    out.push(text.slice(start, i + 1));
    start = i + 1;
  }
}

interface Hunk { a0: number; a1: number; b0: number; b1: number }

/** Myers' O(ND) diff over line ids: the ranges of lines that differ, in order, or null past MAX_EDITS. */
function myers(a: number[], b: number[]): Hunk[] | null {
  const n = a.length, m = b.length, max = Math.min(n + m, MAX_EDITS), off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
  }
  if (found < 0) return null;
  // Walk back from the end: each step of d is one deleted or inserted line, the diagonals in between are equal.
  const hunks: Hunk[] = [];
  let x = n, y = m;
  const at = (d: number, k: number) => trace[d][k + d + 1];
  for (let d = found; d > 0; d--) {
    const k = x - y;
    const down = k === -d || (k !== d && at(d, k - 1) < at(d, k + 1));
    const pk = down ? k + 1 : k - 1;
    const px = at(d, pk), py = px - pk;
    while (x > px + (down ? 0 : 1) && y > py + (down ? 1 : 0)) { x--; y--; }
    // (px, py) → one line deleted (right) or inserted (down) → (x, y)
    const h = hunks[0];
    if (h && h.a0 === x && h.b0 === y) { h.a0 = px; h.b0 = py; }
    else hunks.unshift({ a0: px, a1: x, b0: py, b1: y });
    x = px; y = py;
  }
  return hunks;
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * The change from `a` to `b`. Unchanged lines stay untouched; a changed line is replaced only from its first to its
 * last differing character, never between the two halves of a character outside the Basic Multilingual Plane.
 */
export function diffChanges(a: string, b: string): ChangeSet {
  if (a === b) return ChangeSet.empty(a.length);
  const la = splitLines(a), lb = splitLines(b);
  // Equal lines at both ends need no diff; most changes touch a few lines in the middle.
  let pre = 0;
  while (pre < la.length && pre < lb.length && la[pre] === lb[pre]) pre++;
  let suf = 0;
  while (suf < la.length - pre && suf < lb.length - pre && la[la.length - 1 - suf] === lb[lb.length - 1 - suf]) suf++;
  const ids = new Map<string, number>();
  const id = (l: string) => { let i = ids.get(l); if (i === undefined) ids.set(l, i = ids.size); return i; };
  const ma = la.slice(pre, la.length - suf).map(id), mb = lb.slice(pre, lb.length - suf).map(id);
  const hunks = myers(ma, mb) ?? [{ a0: 0, a1: ma.length, b0: 0, b1: mb.length }];
  const offsets = (lines: string[]) => {
    const out = [0];
    for (const l of lines) out.push(out[out.length - 1] + l.length);
    return out;
  };
  const oa = offsets(la), ob = offsets(lb);
  const specs: ChangeSpec[] = [];
  for (const h of hunks) {
    let from = oa[pre + h.a0], to = oa[pre + h.a1], bFrom = ob[pre + h.b0], bTo = ob[pre + h.b1];
    // Only the characters that differ (keeps a typed word from replacing the whole line)
    while (from < to && bFrom < bTo && a.charCodeAt(from) === b.charCodeAt(bFrom)) { from++; bFrom++; }
    if (from > 0 && isHigh(a.charCodeAt(from - 1))) { from--; bFrom--; }
    while (to > from && bTo > bFrom && a.charCodeAt(to - 1) === b.charCodeAt(bTo - 1)) { to--; bTo--; }
    if (to < a.length && isLow(a.charCodeAt(to))) { to++; bTo++; }
    if (from === to && bFrom === bTo) continue;
    specs.push({ from, to, insert: b.slice(bFrom, bTo) });
  }
  return ChangeSet.of(specs, a.length);
}
