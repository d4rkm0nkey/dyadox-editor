// Delimit HTML and component blocks in the editor's Markdown parser the same way as segment() (core/scan.ts).
//
// According to CommonMark an HTML block like <c4-context> … </c4-context> runs until the next blank line.
// If text followed the closing tag directly, it belonged to the block, and **bold** or `code`
// in it was no longer recognized. SuperDoc, in contrast, ends the block at the closing tag (segment(),
// read mode, export, check). This parser makes sure the editor sees the same: the block ends
// with the line of the closing tag, and a line with an opening tag ends a paragraph.
// Without a closing tag (e.g. while typing) the normal behavior stays.
// <details> is transparent (readDetails in core/scan.ts): only the head line(s) and the line with </details> are
// HTML, the content in between is read as Markdown – even without a blank line after <summary>.
import type { BlockContext, Line, MarkdownConfig } from '@lezer/markdown';
import type { Input } from '@lezer/common';
import { findClose, readOpenTag, readDetails, INLINE_TAGS } from '../core/scan';

const CLOSE_DETAILS = /^<\/details\s*>\s*$/i;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** Absolute end of the element that starts in this line, or -1. */
function elementEnd(cx: BlockContext, line: Line): number {
  // Only at the top level (depth 1 = document), like segment()
  if (cx.depth > 1 || line.indent > 3 || line.next !== 60 /* < */) return -1;
  if (CLOSE_DETAILS.test(line.text.slice(line.pos))) return cx.lineStart + line.text.length;
  if (line.text.startsWith('<!--', line.pos) || line.text.startsWith('</', line.pos)) return -1;
  // The opening tag may span several lines, the element anyway: read the text from here.
  // `input` is internal in @lezer/markdown, but present at runtime.
  const input = (cx as unknown as { input?: Input }).input;
  if (!input) return -1;
  const from = cx.lineStart + line.pos;
  const head = readOpenTag(line.text, line.pos);
  if (head && INLINE_TAGS.has(head.name.toLowerCase())) return -1;
  const rest = input.read(from, input.length);
  const open = readOpenTag(rest, 0);
  if (!open || INLINE_TAGS.has(open.name.toLowerCase())) return -1;
  if (open.name.toLowerCase() === 'details') {
    const d = readDetails(rest, 0);
    if (d) return from + (rest[d.headEnd - 1] === '\n' ? d.headEnd - 1 : d.headEnd);
  }
  if (open.selfClosing || VOID.has(open.name.toLowerCase())) return from + open.end;
  const close = findClose(rest, open.name, open.end);
  return close ? from + close.outerEnd : -1;
}

export const htmlBlocks: MarkdownConfig = {
  parseBlock: [{
    name: 'SuperDocHTMLBlock',
    before: 'HTMLBlock',
    parse(cx, line) {
      const end = elementEnd(cx, line);
      if (end < 0) return false;
      const from = cx.lineStart + line.pos;
      // Read on up to the line with the closing tag; the block spans whole lines
      while (cx.lineStart + line.text.length < end && cx.nextLine()) { /* continue */ }
      const to = Math.max(end, cx.lineStart + line.text.length);
      cx.nextLine();
      cx.addElement(cx.elt('HTMLBlock', from, to));
      return true;
    },
    // As in segment(): an element at the start of a line ends a paragraph even without a blank line before it
    endLeaf: (cx, line) => elementEnd(cx, line) >= 0,
  }],
};
