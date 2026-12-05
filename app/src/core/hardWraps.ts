// Finds hard line breaks in the middle of a sentence. Prose should wrap at the page edge, not through a
// character in the text: a break in the middle of a paragraph is invisible in the preview but makes the source
// restless, and every change to the sentence shifts the breaks of the following lines.
// Not checked are code blocks, component/HTML blocks (there every line is an element),
// tables, headings, standalone image/embed lines and intentional breaks
// (two spaces, backslash or <br> at the end of the line).

/** Inline tags that may stand in the middle of a sentence (no block). */
const INLINE = new Set(['kbd', 'b', 'i', 'em', 'strong', 'code', 'a', 'span', 'img', 'br', 'sub', 'sup', 'mark', 'small', 'u', 's']);
/** Transparent blocks (core/scan.ts, readDetails): their content is prose and is checked as well. */
const TRANSPARENT = new Set(['details']);
const CLOSE_LINE = /^\s*<\/[a-zA-Z][\w-]*\s*>/;
const TAG_START = /^\s*<([a-zA-Z][\w-]*)/;
const TAG_ANY = /<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g;
const LIST = /^\s*([-*+]|\d+[.)])\s/;
const FENCE = /^\s*(```|~~~)/;
const QUOTE = /^\s*>\s?/;
const LINK_DEF = /^\s*\[[^\]]+\]:\s/;
/**
 * Sentence end: punctuation, optionally followed by a closing bracket, quotation mark (German „…“, English "…",
 * '…', ‘…’, French «…») or emphasis.
 */
const SENTENCE_END = /[.!?:;…][)\]"'“”‘’»*_`]*\s*$/;

export interface HardWrap {
  /** Line (1-based) at whose end the break is */
  line: number;
  /** Column of the break (1-based) */
  column: number;
}

function blockTag(line: string): string | null {
  const m = TAG_START.exec(line);
  const name = m?.[1].toLowerCase();
  return name && !INLINE.has(name) ? name : null;
}

/** Line that is never joined to a previous one. */
function startsBlock(line: string): boolean {
  const s = line.trim();
  return !s || /^(#|\||!\[|<!--|---|\*\*\*)/.test(s) || FENCE.test(line) || LIST.test(line) || !!blockTag(line) || CLOSE_LINE.test(line) || LINK_DEF.test(line);
}

/** Line to which a following line may be joined (no intentional break at the end). */
function continues(line: string): boolean {
  const s = line.trim();
  if (!s || line.endsWith('  ') || line.endsWith('\\') || /<br\s*\/?>$/i.test(s)) return false;
  return !/^(#|\||!\[|<!--)/.test(s) && !/^(-{3,}|\*{3,}|_{3,})$/.test(s) && !FENCE.test(line) && !blockTag(line) && !CLOSE_LINE.test(line);
}

/** Tracks open block tags of a line (components can be nested). */
function track(line: string, stack: string[]) {
  for (const [, closing, raw, self] of line.matchAll(TAG_ANY)) {
    const name = raw.toLowerCase();
    if (INLINE.has(name) || TRANSPARENT.has(name) || self) continue;
    if (!closing) stack.push(name);
    else if (stack[stack.length - 1] === name) stack.pop();
  }
}

/**
 * All breaks in paragraphs, list items and quotes of Markdown text that stand in the middle of a sentence.
 * A break after a sentence end (one line per sentence) counts as intended and is not reported.
 */
export function hardWraps(text: string): HardWrap[] {
  const lines = text.split('\n');
  const out: HardWrap[] = [];
  const stack: string[] = [];
  let fence: string | null = null;
  // "prose line before": null if the previous line was not paragraph text
  let prev: string | null = null;
  // YAML front matter at the start (--- … ---) is not prose
  const fmEnd = lines[0]?.trim() === '---' ? lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l)) : -1;
  lines.forEach((line, i) => {
    const before = prev;
    prev = null;
    if (i <= fmEnd) return;
    if (fence) { if (line.trim().startsWith(fence)) fence = null; return; }
    if (stack.length) { track(line, stack); return; }
    const f = FENCE.exec(line);
    if (f) { fence = f[1]; return; }
    if (blockTag(line)) { track(line, stack); return; }
    const quoted = QUOTE.exec(line);
    const body = quoted ? line.slice(quoted[0].length) : line;
    const prevBody = before !== null ? before.replace(QUOTE, '') : null;
    const sameKind = before !== null && QUOTE.test(before) === !!quoted;
    if (prevBody !== null && sameKind && body.trim() && !startsBlock(body) && continues(prevBody) && !SENTENCE_END.test(prevBody)) {
      out.push({ line: i, column: before!.length + 1 });
    }
    prev = continues(body) ? line : null;
  });
  return out;
}
