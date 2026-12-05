// Toggle inline formatting (bold, italic, strikethrough, code) without CodeMirror – so it is testable.
//
// Asterisks are counted instead of just compared, because * and ** share the character:
//   *x*   = italic          (1 asterisk)
//   **x** = bold            (2 asterisks)
//   ***x*** = bold + italic (3 asterisks)
// So italic is on if the count is odd, bold if there are at least two.

export interface WrapEdit {
  changes: { from: number; to: number; insert: string }[];
  /** new selection (after applying the changes) */
  anchor: number;
  head: number;
}

function isOn(mark: string, n: number): boolean {
  if (mark === '*') return n % 2 === 1;
  if (mark === '**') return n >= 2;
  return n >= mark.length;
}

/** How many `c` follow in a row from `pos` in direction `dir`? */
function run(s: string, pos: number, dir: 1 | -1, c: string): number {
  let n = 0;
  for (let i = dir > 0 ? pos : pos - 1; i >= 0 && i < s.length && s[i] === c; i += dir) n++;
  return n;
}

export function wrapEdit(doc: string, from: number, to: number, mark: string, placeholder = 'Text'): WrapEdit {
  const len = mark.length;
  const c = mark[0];
  const uniform = [...mark].every((x) => x === c);
  const text = doc.slice(from, to);

  // Markers around the selection → remove
  const outside = uniform
    ? Math.min(run(doc, from, -1, c), run(doc, to, 1, c))
    : doc.slice(from - len, from) === mark && doc.slice(to, to + len) === mark ? len : 0;
  if (isOn(mark, outside)) {
    return { changes: [{ from: from - len, to: from, insert: '' }, { from: to, to: to + len, insert: '' }], anchor: from - len, head: to - len };
  }

  // Selection contains the markers itself → remove
  if (text.length > 2 * len) {
    const inside = uniform
      ? Math.min(run(text, 0, 1, c), run(text, text.length, -1, c))
      : text.startsWith(mark) && text.endsWith(mark) ? len : 0;
    if (inside < text.length / 2 && isOn(mark, inside)) {
      const inner = text.slice(len, -len);
      return { changes: [{ from, to, insert: inner }], anchor: from, head: from + inner.length };
    }
  }

  const inner = text || placeholder;
  return { changes: [{ from, to, insert: mark + inner + mark }], anchor: from + len, head: from + len + inner.length };
}

/** Applies a WrapEdit to a text (for tests). */
export function applyWrap(doc: string, e: WrapEdit): string {
  let out = doc;
  for (const ch of [...e.changes].sort((a, b) => b.from - a.from)) out = out.slice(0, ch.from) + ch.insert + out.slice(ch.to);
  return out;
}
