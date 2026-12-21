// Formats for the toolbar and the link window of the visual mode (editors/visual.ts): what applies at the cursor, and
// how to change it as a small text change. Without the view, so it can be tested on a plain EditorState.
import { EditorSelection, type ChangeSpec, type EditorState, type Line, type TransactionSpec } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { contentOf, linePrefix } from './hiddenSyntax';
import { fencesOf } from './visual';
import { wrapEdit } from './wrap';

// ---------------------------------------------------------------------------------------------
// Paragraph format

/** The paragraph formats of the toolbar ("Absatzformat"). */
export type BlockFormat = 'p' | 'h1' | 'h2' | 'h3' | 'quote' | 'code';

function fenceAt(state: EditorState, pos: number) {
  return fencesOf(state.doc).find((f) => pos >= f.from && pos <= f.to);
}

/** The paragraph format at the cursor. Headings below level 3 count as level 3, lists as text. */
export function blockFormat(state: EditorState): BlockFormat {
  const head = state.selection.main.head;
  if (fenceAt(state, head)) return 'code';
  const pre = linePrefix(state, state.doc.lineAt(head));
  const heading = pre.pieces.find((p) => p.kind === 'heading');
  if (heading) {
    const level = /#+/.exec(state.doc.sliceString(heading.from, heading.to))![0].length;
    return level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
  }
  return pre.pieces.some((p) => p.kind === 'quote') ? 'quote' : 'p';
}

function selectedLines(state: EditorState): Line[] {
  const { from, to } = state.selection.main;
  const out: Line[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) out.push(state.doc.line(n));
  return out;
}

const HEADING: Partial<Record<BlockFormat, string>> = { h1: '# ', h2: '## ', h3: '### ' };

/**
 * Sets the paragraph format of the selected lines. A heading replaces quote and list marks, "Text" removes heading and
 * quote but keeps a list, "Quote" adds a quote mark, "Code" puts the lines between fences. Leaving a code block removes
 * its fences.
 */
export function setBlockFormat(state: EditorState, kind: BlockFormat): TransactionSpec {
  const { doc } = state;
  const changes: ChangeSpec[] = [];
  const fence = fenceAt(state, state.selection.main.head);
  if (fence) {
    if (kind === 'code') return {};
    // The fences go, the code lines become paragraphs of the chosen format
    const closeEnd = fence.closeFrom >= 0 ? fence.to : -1;
    changes.push({ from: fence.from, to: Math.min(fence.openEnd + 1, doc.length) });
    if (closeEnd >= 0) changes.push({ from: Math.max(fence.closeFrom - 1, fence.openEnd), to: closeEnd });
    const prefix = HEADING[kind] ?? (kind === 'quote' ? '> ' : '');
    if (prefix) for (const at of fence.lineStarts) if (doc.lineAt(at).length) changes.push({ from: at, insert: prefix });
    return { changes, userEvent: 'input.format' };
  }
  const lines = selectedLines(state).filter((l) => l.text.trim());
  if (!lines.length) return {};
  if (kind === 'code') {
    for (const l of lines) {
      const pre = linePrefix(state, l);
      if (pre.end > l.from) changes.push({ from: l.from, to: pre.end });
    }
    changes.push({ from: lines[0].from, insert: '```\n' }, { from: lines[lines.length - 1].to, insert: '\n```' });
    return { changes, userEvent: 'input.format' };
  }
  for (const l of lines) {
    const pre = linePrefix(state, l);
    const has = (k: string) => pre.pieces.some((p) => p.kind === k);
    if (HEADING[kind]) {
      changes.push({ from: l.from, to: pre.end, insert: HEADING[kind] });
    } else if (kind === 'p') {
      for (const p of pre.pieces) if (p.kind === 'heading' || p.kind === 'quote') changes.push({ from: p.from, to: p.to });
    } else if (kind === 'quote' && !has('quote')) {
      const h = pre.pieces.find((p) => p.kind === 'heading');
      if (h) changes.push({ from: h.from, to: h.to });
      changes.push({ from: l.from, insert: '> ' });
    }
  }
  return { changes, userEvent: 'input.format' };
}

// ---------------------------------------------------------------------------------------------
// Bold, italic, strikethrough, code

export type InlineFormat = 'bold' | 'italic' | 'strike' | 'code' | 'link';
const NODE_FORMAT: Record<string, InlineFormat> = { StrongEmphasis: 'bold', Emphasis: 'italic', Strikethrough: 'strike', InlineCode: 'code', Link: 'link' };
const MARK_NODE: Record<string, string> = { '**': 'StrongEmphasis', '*': 'Emphasis', '~~': 'Strikethrough', '`': 'InlineCode' };

/** The formattings around `pos`, innermost first, whose text contains it (the edges included). */
function around(state: EditorState, pos: number): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (!NODE_FORMAT[n.name]) continue;
    const c = contentOf(n);
    if (c && c.from <= pos && pos <= c.to) out.push(n);
  }
  return out;
}

/** The formattings that apply at the cursor: what typing there would get. */
export function activeFormats(state: EditorState): Set<InlineFormat> {
  return new Set(around(state, state.selection.main.head).map((n) => NODE_FORMAT[n.name]));
}

/**
 * Bold, italic, strikethrough or code, as in Word: with the cursor in a formatted word the formatting goes, with the
 * cursor in a plain word the whole word gets it. Null when the ordinary toggle applies (a selection, or no word).
 */
export function toggleFormat(state: EditorState, mark: '**' | '*' | '~~' | '`'): TransactionSpec | null {
  const r = state.selection.main;
  if (!r.empty || state.selection.ranges.length > 1) return null;
  const p = r.head;
  const node = around(state, p).find((n) => n.name === MARK_NODE[mark]);
  if (node) {
    const c = contentOf(node)!;
    return { changes: [{ from: node.from, to: c.from }, { from: c.to, to: node.to }], selection: { anchor: p - (c.from - node.from) }, userEvent: 'input.format' };
  }
  const line = state.doc.lineAt(p);
  const at = p - line.from;
  const word = /[\p{L}\p{N}_]/u;
  if (!word.test(line.text[at - 1] ?? '') || !word.test(line.text[at] ?? '')) return null;
  let a = at, b = at;
  while (a > 0 && word.test(line.text[a - 1])) a--;
  while (b < line.text.length && word.test(line.text[b])) b++;
  const e = wrapEdit(state.doc.toString(), line.from + a, line.from + b, mark);
  return { changes: e.changes, selection: { anchor: p + mark.length }, userEvent: 'input.format' };
}

// ---------------------------------------------------------------------------------------------
// Links

export interface LinkAt {
  from: number;
  to: number;
  /** The link text. */
  text: { from: number; to: number };
  /** The target as written, without < >. */
  href: string;
}

/** The link whose text contains `pos` (its edges included). */
export function linkAt(state: EditorState, pos: number): LinkAt | null {
  const n = around(state, pos).find((x) => x.name === 'Link');
  if (!n) return null;
  const url = n.getChild('URL');
  const raw = url ? state.doc.sliceString(url.from, url.to) : '';
  return { from: n.from, to: n.to, text: contentOf(n)!, href: raw.replace(/^<(.*)>$/, '$1') };
}

/** A target as it is written into the link: in < > when it has spaces. */
const written = (href: string) => (/[\s()]/.test(href) ? `<${href}>` : href);

/** Gives the link a new target; the text stays. */
export function setLinkTarget(link: LinkAt, href: string): TransactionSpec {
  return { changes: { from: link.text.to, to: link.to, insert: `](${written(href.trim())})` }, userEvent: 'input.format' };
}

/** Removes the link, its text stays as plain text. */
export function removeLink(state: EditorState, link: LinkAt): TransactionSpec {
  const head = state.selection.main.head;
  const inText = head >= link.text.from && head <= link.text.to;
  return {
    changes: [{ from: link.from, to: link.text.from }, { from: link.text.to, to: link.to }],
    selection: { anchor: inText ? head - (link.text.from - link.from) : link.from + (link.text.to - link.text.from) },
    userEvent: 'input.format',
  };
}

/**
 * Makes a link without a target from the selection, the word at the cursor or `placeholder`; the target is then
 * chosen in the link window. Returns the change and where the new link starts.
 */
export function makeLink(state: EditorState, placeholder: string): { spec: TransactionSpec; at: number } {
  const r = state.selection.main;
  let from = r.from, to = r.to;
  if (r.empty) {
    const line = state.doc.lineAt(r.head);
    const word = /[\p{L}\p{N}_-]/u;
    let a = r.head - line.from, b = a;
    while (a > 0 && word.test(line.text[a - 1])) a--;
    while (b < line.text.length && word.test(line.text[b])) b++;
    from = line.from + a;
    to = line.from + b;
  }
  const text = state.doc.sliceString(from, to) || placeholder;
  const insert = `[${text}]()`;
  return {
    spec: { changes: { from, to, insert }, selection: from === to ? EditorSelection.range(from + 1, from + 1 + text.length) : { anchor: from + 1 + text.length }, userEvent: 'input.format' },
    at: from,
  };
}
