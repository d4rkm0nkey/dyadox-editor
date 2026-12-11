// The source pane shows a component's content relative to its tag, without the frame the tag puts around it:
//   - the line break after the opening tag (an empty first line) is hidden,
//   - the last line when it holds only the closing tag's indentation is hidden,
//   - the indentation all lines share in the file (usually two spaces under `<flow>`) is taken away.
// Writing puts all three back. Lines move by `offset` (1 when the first line is hidden): the pane converts between
// its lines and the lines of the raw text, which the editors use for selection ↔ source.
//
// Text on the same line as the opening tag (`<flow>A -> B`) stays as it is and is not dedented.

export interface SourceView {
  /** Text shown in the editor. */
  text: string;
  /** Indentation taken away from every line that has content. */
  indent: string;
  /** Hidden first line (rest of the opening tag's line, only whitespace), or null if shown. */
  head: string | null;
  /** Hidden last line (indentation of the closing tag), or null if shown. */
  tail: string | null;
  /** Line of the raw text = line in the editor + offset. */
  offset: number;
}

/** Longest common prefix of two whitespace strings (a tab and spaces do not match). */
function commonPrefix(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(0, i);
}

/** `fallback`: indentation to use when no line has content (e.g. all deleted), so typing stays indented. */
export function dedentSource(raw: string, fallback = ''): SourceView {
  const lines = raw.split('\n');
  const head = lines.length > 1 && !lines[0].trim() ? lines[0] : null;
  const body = head === null ? lines : lines.slice(1);
  // The closing tag's line: only if something is left above it (otherwise it is the opening tag's line)
  const last = body[body.length - 1];
  const tail = (head !== null ? body.length > 0 : body.length > 1) && !last.trim() ? last : null;
  if (tail !== null) body.pop();
  // Text on the opening tag's line is not part of the block below it
  const first = head === null ? 1 : 0;
  let indent: string | null = null;
  for (let i = first; i < body.length; i++) {
    if (!body[i].trim()) continue;
    const lead = /^[ \t]*/.exec(body[i])![0];
    indent = indent === null ? lead : commonPrefix(indent, lead);
  }
  const ind = indent ?? fallback;
  const text = body.map((l, i) => {
    if (i < first) return l;
    // Only whitespace: as much as goes beyond the indentation stays (a new line after Enter in a group keeps its column)
    if (!l.trim()) return l.startsWith(ind) ? l.slice(ind.length) : '';
    return l.slice(ind.length);
  }).join('\n');
  return { text, indent: ind, head, tail, offset: head === null ? 0 : 1 };
}

/** Puts the frame back: hidden first and last line, and the indentation in front of every line that is not empty. */
export function reindentSource(text: string, view: Pick<SourceView, 'indent' | 'head' | 'tail'>): string {
  const first = view.head === null ? 1 : 0;
  // An empty editor is no line at all (otherwise an empty component would grow a blank line)
  const body = text === '' && view.head !== null ? [] : text.split('\n').map((l, i) => (i < first || l === '' ? l : view.indent + l));
  return [...(view.head !== null ? [view.head] : []), ...body, ...(view.tail !== null ? [view.tail] : [])].join('\n');
}
