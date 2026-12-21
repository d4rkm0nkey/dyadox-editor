// Pasting in the visual mode: HTML from Word, Google Docs, Confluence or a browser becomes Markdown
// (core/htmlToMarkdown.ts, loaded on the first paste), so headings, lists, tables, links and bold survive.
// Not in code, not for plain text, not for a picture alone (editors/media.ts); the Markdown mode pastes the text as before.
import { EditorView } from '@codemirror/view';
import { Prec, type EditorState, type TransactionSpec } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import type { Converted } from '../core/htmlToMarkdown';
import { isVisual } from './visual';

/** The change that puts converted Markdown in place of the selection: one paragraph into the line, blocks on lines of their own. */
export function pasteConverted(state: EditorState, c: Converted): TransactionSpec {
  const { doc } = state;
  let { from, to } = state.selection.main;
  const end = { userEvent: 'input.html', scrollIntoView: true };
  if (c.inline) return { changes: { from, to, insert: c.markdown }, selection: { anchor: from + c.markdown.length }, ...end };
  const a = doc.lineAt(from), b = doc.lineAt(to);
  let pre = '', post = '';
  // Text before the cursor stays a paragraph of its own; an empty rest of the line is replaced
  const before = doc.sliceString(a.from, from), after = doc.sliceString(to, b.to);
  if (before.trim()) {
    pre = '\n\n';
    from = a.from + before.trimEnd().length;
  }
  else {
    from = a.from;
    if (a.number > 1 && doc.line(a.number - 1).text.trim()) pre = '\n';
  }
  if (after.trim()) {
    post = '\n\n';
    to = b.to - after.trimStart().length;
  }
  else {
    to = b.to;
    if (b.number < doc.lines && doc.line(b.number + 1).text.trim()) post = '\n';
  }
  const insert = pre + c.markdown + post;
  return { changes: { from, to, insert }, selection: { anchor: from + pre.length + c.markdown.length }, ...end };
}

const CODE = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText']);
const inCode = (state: EditorState) => {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(state.selection.main.head, -1); n; n = n.parent) if (CODE.has(n.name)) return true;
  return false;
};

let loading: Promise<typeof import('../core/htmlToMarkdown')> | null = null;

/** The paste handler; before the one for files (editors/media.ts), which takes over for a picture without text. */
export const pasteHtml = Prec.highest(EditorView.domEventHandlers({
  paste(e, view) {
    const html = e.clipboardData?.getData('text/html');
    const { state } = view;
    if (!html || !isVisual(state) || !state.facet(EditorView.editable) || state.readOnly || inCode(state)) return false;
    // An inert document: no scripts run, no pictures load
    const body = new DOMParser().parseFromString(html, 'text/html').body;
    if (!body.textContent?.trim()) return false;
    e.preventDefault();
    void (loading ??= import('../core/htmlToMarkdown')).then(({ htmlToMarkdown }) => {
      const c = htmlToMarkdown(body);
      if (c.markdown && view.dom.isConnected) view.dispatch(view.state.update(pasteConverted(view.state, c)));
    });
    return true;
  },
}));
