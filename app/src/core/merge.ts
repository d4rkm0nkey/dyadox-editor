// Line-based three-way merge (diff3) for type descriptions: the team's changes and the changes of a new
// catalog version are combined on top of the version the team started from. Comments and order stay as
// written, which a merge of parsed YAML keys would lose. No DOM, also for the command line.
// Concept: docs/28-diagrammtypen-aktualisieren.md.

export type MergeHunk =
  | { kind: 'same'; lines: string[] }
  /** Taken from one side only (the other side kept the base). */
  | { kind: 'merged'; lines: string[]; from: 'local' | 'theirs' | 'both' }
  | { kind: 'conflict'; base: string[]; local: string[]; theirs: string[] };

export interface MergeResult { hunks: MergeHunk[]; conflicts: number }

/** For every line of `a`: index of the matching line in `b` (longest common subsequence), otherwise -1. */
export function matchLines(a: string[], b: string[]): number[] {
  const n = a.length, m = b.length;
  // Common head and tail are matched directly; only the middle needs the table
  let head = 0;
  while (head < n && head < m && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < n - head && tail < m - head && a[n - 1 - tail] === b[m - 1 - tail]) tail++;
  const out = new Array<number>(n).fill(-1);
  for (let i = 0; i < head; i++) out[i] = i;
  for (let i = 0; i < tail; i++) out[n - 1 - i] = m - 1 - i;
  const an = n - head - tail, bm = m - head - tail;
  if (an > 0 && bm > 0) {
    // lengths[i][j] = LCS of a[head+i..] and b[head+j..], as one flat array
    const w = bm + 1;
    const len = new Uint32Array((an + 1) * w);
    for (let i = an - 1; i >= 0; i--) {
      for (let j = bm - 1; j >= 0; j--) {
        len[i * w + j] = a[head + i] === b[head + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < an && j < bm) {
      if (a[head + i] === b[head + j]) { out[head + i] = head + j; i++; j++; }
      else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
      else j++;
    }
  }
  return out;
}

/** A change of one side, in lines of the base: base[start..end) became `lines` (start = end: an insertion). */
interface Change { start: number; end: number; lines: string[]; side: 'local' | 'theirs' }

/** Changes of `side` against `base`, from the matching lines. */
function changesOf(base: string[], side: string[], name: Change['side']): Change[] {
  const m = matchLines(base, side);
  const out: Change[] = [];
  let i = 0, j = 0;
  for (;;) {
    let k = i;
    while (k < base.length && m[k] < 0) k++;
    const jEnd = k < base.length ? m[k] : side.length;
    if (k > i || jEnd > j) out.push({ start: i, end: k, lines: side.slice(j, jEnd), side: name });
    if (k >= base.length) break;
    i = k + 1;
    j = m[k] + 1;
  }
  return out;
}

/**
 * Merges `local` and `theirs`, both derived from `base`. Where only one side changed a region, that change is
 * taken; where both made the same change, it is taken once; otherwise the region is a conflict. Unlike Git, an
 * insertion right before or after a line the other side changed is no conflict: descriptions often get a new
 * kind right below one the team recolored.
 */
export function merge3(base: string[], local: string[], theirs: string[]): MergeResult {
  const all = [...changesOf(base, local, 'local'), ...changesOf(base, theirs, 'theirs')]
    .sort((a, b) => a.start - b.start || (a.end - a.start) - (b.end - b.start));
  // Groups of overlapping changes: proper overlap, an insertion strictly inside a changed range, or two
  // insertions at the same place
  const groups: { start: number; end: number; changes: Change[] }[] = [];
  for (const c of all) {
    const g = groups[groups.length - 1];
    const overlaps = g && ((c.start < g.end && g.start < c.end) || (c.start === c.end && g.start === g.end && c.start === g.start));
    if (overlaps) { g.end = Math.max(g.end, c.end); g.changes.push(c); }
    else groups.push({ start: c.start, end: c.end, changes: [c] });
  }
  const hunks: MergeHunk[] = [];
  let conflicts = 0;
  const same = (lines: string[]) => {
    if (!lines.length) return;
    const last = hunks[hunks.length - 1];
    if (last?.kind === 'same') last.lines.push(...lines);
    else hunks.push({ kind: 'same', lines });
  };
  /** The group's base range with the changes of one side applied. */
  const region = (g: typeof groups[number], side: Change['side']) => {
    const out: string[] = [];
    let at = g.start;
    for (const c of g.changes.filter((x) => x.side === side)) { out.push(...base.slice(at, c.start), ...c.lines); at = c.end; }
    out.push(...base.slice(at, g.end));
    return out;
  };
  let pos = 0;
  for (const g of groups) {
    same(base.slice(pos, g.start));
    const hasL = g.changes.some((c) => c.side === 'local'), hasT = g.changes.some((c) => c.side === 'theirs');
    const l = region(g, 'local'), r = region(g, 'theirs');
    if (!hasT) hunks.push({ kind: 'merged', lines: l, from: 'local' });
    else if (!hasL) hunks.push({ kind: 'merged', lines: r, from: 'theirs' });
    else if (l.length === r.length && l.every((x, i) => x === r[i])) hunks.push({ kind: 'merged', lines: l, from: 'both' });
    else { hunks.push({ kind: 'conflict', base: base.slice(g.start, g.end), local: l, theirs: r }); conflicts++; }
    pos = g.end;
  }
  same(base.slice(pos));
  return { hunks, conflicts };
}

/** Text of a merge; conflicts as Git-style markers, so that they can be resolved in any editor. */
export function mergeText(r: MergeResult, labels = { local: 'local', theirs: 'new' }): string {
  const out: string[] = [];
  for (const h of r.hunks) {
    if (h.kind !== 'conflict') { out.push(...h.lines); continue; }
    out.push(`<<<<<<< ${labels.local}`, ...h.local, '=======', ...h.theirs, `>>>>>>> ${labels.theirs}`);
  }
  return out.join('\n');
}

/** Resolves every conflict to one side. */
export function resolveAll(r: MergeResult, side: 'local' | 'theirs'): string {
  return r.hunks.flatMap((h) => (h.kind === 'conflict' ? h[side] : h.lines)).join('\n');
}

/** Does the text still contain conflict markers from mergeText? */
export function hasConflictMarkers(text: string): boolean {
  return /^<{7} .*\n[\s\S]*?^={7}$[\s\S]*?^>{7} /m.test(text);
}

/**
 * Text with every conflict resolved as chosen (index = number of the conflict); conflicts without a choice keep
 * their markers.
 */
export function resolveWith(r: MergeResult, choices: (('local' | 'theirs') | undefined)[], labels = { local: 'local', theirs: 'new' }): string {
  const out: string[] = [];
  let i = 0;
  for (const h of r.hunks) {
    if (h.kind !== 'conflict') { out.push(...h.lines); continue; }
    const c = choices[i++];
    if (c) out.push(...h[c]);
    else out.push(`<<<<<<< ${labels.local}`, ...h.local, '=======', ...h.theirs, `>>>>>>> ${labels.theirs}`);
  }
  return out.join('\n');
}
