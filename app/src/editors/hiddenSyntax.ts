// What the live preview hides of the Markdown syntax, taken from the syntax tree alone, and the prefixes a line starts
// with (#, >, -, 1.). The live preview draws from it (livePreview.ts) and the visual mode moves the cursor, deletes
// and splits paragraphs by it (visual.ts): both must agree on what cannot be seen.
import { syntaxTree } from '@codemirror/language';
import type { EditorState, Line } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { readOpenTag, INLINE_TAGS } from '../core/scan';
import { sanitizedTag } from '../core/trust';
import { taskBoxAfter } from '../core/tasks';

/**
 * hide: nothing drawn in its place. br: a line break. bullet: the dot of a list item. task, taskDone: a checkbox.
 * image: an inline image (drawn by media.ts), one step for the cursor.
 */
export type HiddenKind = 'hide' | 'br' | 'bullet' | 'task' | 'taskDone' | 'image';
export interface Hidden { from: number; to: number; kind: HiddenKind }

export interface HiddenOptions {
  /** Lines whose Markdown shows (Markdown mode: the cursor lines). */
  active?: (pos: number) => boolean;
  /** Visual mode: backslash escapes are hidden too, and inline images count as one step. */
  visual?: boolean;
}

const FORMAT_MARKS = new Set(['EmphasisMark', 'CodeMark', 'StrikethroughMark']);

/** The syntax hidden between `from` and `to`, in document order. */
export function hiddenSyntax(state: EditorState, from: number, to: number, o: HiddenOptions = {}): Hidden[] {
  const active = o.active ?? (() => false);
  const out: Hidden[] = [];
  const after = (pos: number) => (state.doc.sliceString(pos, pos + 1) === ' ' ? pos + 1 : pos);
  syntaxTree(state).iterate({
    from, to,
    enter: (node) => {
      const n = node.name;
      if (n === 'FencedCode' || n === 'FrontMatter') return false;
      if (n === 'HeaderMark') {
        if (!active(node.from)) out.push({ from: node.from, to: after(node.to), kind: 'hide' });
        return undefined;
      }
      if (FORMAT_MARKS.has(n)) {
        if (!active(node.from)) out.push({ from: node.from, to: node.to, kind: 'hide' });
        return undefined;
      }
      if (n === 'Escape' && o.visual) {
        if (!active(node.from)) out.push({ from: node.from, to: node.from + 1, kind: 'hide' });
        return undefined;
      }
      if (n === 'HTMLTag') {
        const html = state.doc.sliceString(node.from, node.to);
        if (/^<br\s*\/?>$/i.test(html)) {
          if (!active(node.from)) out.push({ from: node.from, to: node.to, kind: 'br' });
          return undefined;
        }
        const pair = inlineTagPair(state, node.node);
        if (pair && !active(node.from)) {
          out.push({ from: node.from, to: node.to, kind: 'hide' });
          out.push({ from: pair.closeFrom, to: pair.closeTo, kind: 'hide' });
        }
        return undefined;
      }
      if (n === 'Link') {
        if (!active(node.from)) {
          for (let ch = node.node.firstChild; ch; ch = ch.nextSibling) {
            if (ch.name === 'LinkMark' || ch.name === 'URL' || ch.name === 'LinkTitle') out.push({ from: ch.from, to: ch.to, kind: 'hide' });
          }
        }
        return false;
      }
      if (n === 'Image' && o.visual) {
        out.push({ from: node.from, to: node.to, kind: 'image' });
        return false;
      }
      if (n === 'ListMark') {
        if (active(node.from)) return undefined;
        const line = state.doc.lineAt(node.to);
        const box = taskBoxAfter(state.doc.sliceString(node.to, line.to), node.to);
        if (box) {
          out.push({ from: node.from, to: after(box.end), kind: box.checked ? 'taskDone' : 'task' });
          return undefined;
        }
        const t = state.doc.sliceString(node.from, node.to);
        if (t === '-' || t === '*' || t === '+') out.push({ from: node.from, to: node.to, kind: 'bullet' });
        return undefined;
      }
      if (n === 'QuoteMark') {
        if (!active(node.from)) out.push({ from: node.from, to: after(node.to), kind: 'hide' });
        return undefined;
      }
      return undefined;
    },
  });
  return out.filter((h) => h.to > h.from).sort((a, b) => a.from - b.from || a.to - b.to);
}

/**
 * An inline HTML tag (<mark>, <kbd>, <span style> …) and its closing tag on the same line, as the built page shows it:
 * the content stays editable text. Not nested; null if the tag has no partner or is not allowed inline.
 */
export function inlineTagPair(state: EditorState, node: SyntaxNode) {
  const html = state.doc.sliceString(node.from, node.to);
  const open = readOpenTag(html, 0);
  const name = open?.name.toLowerCase() ?? '';
  if (!open || open.end !== html.length || open.selfClosing || !INLINE_TAGS.has(name) || ['a', 'br', 'img'].includes(name)) return null;
  const line = state.doc.lineAt(node.from);
  let close = node.nextSibling;
  for (; close && close.from <= line.to; close = close.nextSibling) {
    if (close.name !== 'HTMLTag') continue;
    const tag = state.doc.sliceString(close.from, close.to);
    if (new RegExp(`^</${name}\\s*>$`, 'i').test(tag)) break;
    if (readOpenTag(tag, 0)?.name.toLowerCase() === name) return null;
  }
  const el = close && close.to <= line.to && close.from > node.to ? sanitizedTag(html) : null;
  if (!close || !el) return null;
  return { el, closeFrom: close.from, closeTo: close.to };
}

// ---------------------------------------------------------------------------------------------
// Line prefixes

export type PrefixKind = 'quote' | 'list' | 'task' | 'heading' | 'indent';
export interface PrefixPiece { from: number; to: number; kind: PrefixKind }
export interface Prefix {
  /** Where the text of the line starts. */
  end: number;
  pieces: PrefixPiece[];
}

const PIECE = /([ \t]*)(>[ \t]?|[-*+][ \t]+\[[ xX]\](?:[ \t]+|$)|[-*+](?:[ \t]+|$)|\d{1,9}[.)](?:[ \t]+|$)|#{1,6}(?:[ \t]+|$))/y;
const MARK_OF: Record<Exclude<PrefixKind, 'indent'>, string> = { quote: 'QuoteMark', list: 'ListMark', task: 'ListMark', heading: 'HeaderMark' };
const NO_PREFIX = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock', 'FrontMatter', 'Table', 'CommentBlock', 'ProcessingInstructionBlock']);

/**
 * The prefix of a line: quote marks, a list or task marker or the # of a heading, each confirmed by the syntax tree
 * (a "# " in a code block is no prefix). An indented line inside a list item has its indentation as prefix.
 */
export function linePrefix(state: EditorState, line: Line): Prefix {
  const tree = syntaxTree(state);
  const pieces: PrefixPiece[] = [];
  let i = 0;
  for (;;) {
    PIECE.lastIndex = i;
    const m = PIECE.exec(line.text);
    if (!m) break;
    const at = line.from + i + m[1].length;
    const c = m[2][0];
    const kind: PrefixKind = c === '>' ? 'quote' : c === '#' ? 'heading' : m[2].includes('[') ? 'task' : 'list';
    const node = tree.resolveInner(at, 1);
    if (node.name !== MARK_OF[kind] || node.from !== at) break;
    pieces.push({ from: line.from + i, to: line.from + i + m[0].length, kind });
    i += m[0].length;
    if (kind === 'heading') break;
  }
  if (!pieces.length) {
    const ws = /^[ \t]*/.exec(line.text)![0].length;
    if (ws && ws < line.length && within(state, line.from + ws, 'ListItem')) pieces.push({ from: line.from, to: line.from + ws, kind: 'indent' });
  }
  return { end: pieces.length ? pieces[pieces.length - 1].to : line.from, pieces };
}

function within(state: EditorState, pos: number, name: string): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) {
    if (NO_PREFIX.has(n.name)) return false;
    if (n.name === name) return true;
  }
  return false;
}

/** Whether `pos` lies in running text: not in a code block, an HTML block, a table or the page header. */
export function inText(state: EditorState, pos: number, side: -1 | 1 = 1): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) {
    if (NO_PREFIX.has(n.name)) return false;
  }
  return true;
}

/** The text of a formatting between its marks (for a link: the link text). */
export function contentOf(n: SyntaxNode): { from: number; to: number } | null {
  const first = n.firstChild;
  if (!first || first.from !== n.from || !/Mark$/.test(first.name)) return null;
  if (n.name === 'Link') {
    let m = first.nextSibling;
    while (m && m.name !== 'LinkMark') m = m.nextSibling;
    return m ? { from: first.to, to: m.from } : null;
  }
  const last = n.lastChild;
  if (!last || last === first || last.to !== n.to || !/Mark$/.test(last.name)) return null;
  return { from: first.to, to: last.from };
}
