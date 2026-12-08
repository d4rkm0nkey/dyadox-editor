// Tables in the live preview. Source: whoever edited a table's text gets its pipes lined up on leaving it.
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { alignTable, tableRanges, type Span } from '../core/mdTable';
import { minimalChange } from './cm';
import { transact } from '../core/store';

/** The tables in the lines from..to, whole, outside of code blocks. */
export function tablesIn(state: EditorState, from: number, to: number): Span[] {
  const { doc } = state;
  let a = doc.lineAt(from).number, b = doc.lineAt(to).number;
  while (a > 1 && doc.line(a - 1).text.trim()) a--;
  while (b < doc.lines && doc.line(b + 1).text.trim()) b++;
  let start = doc.line(a).from;
  const end = doc.line(b).to;
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(start, 1); n; n = n.parent) if (n.name === 'FencedCode') start = n.to;
  return start < end ? tableRanges(doc.sliceString(start, end), 0, end - start).map((t) => ({ from: t.from + start, to: t.to + start })) : [];
}

const tableAt = (state: EditorState, pos: number) => tablesIn(state, pos, pos).find((t) => pos >= t.from && pos <= t.to);

/**
 * Typing in the source of a table (cursor inside, as the live preview shows it) marks it; when the cursor leaves it,
 * its cells are padded in one undoable step. Not for changes from outside, undo or read mode.
 */
export const alignOnLeave = ViewPlugin.fromClass(class {
  edited: Span | null = null;
  constructor(readonly view: EditorView) {}
  update(u: ViewUpdate) {
    const head = u.state.selection.main.head;
    if (this.edited && u.docChanged) this.edited = { from: u.changes.mapPos(this.edited.from, -1), to: u.changes.mapPos(this.edited.to, 1) };
    if (u.docChanged && u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete'))) {
      const t = tableAt(u.state, head);
      if (t && head > t.from && head < t.to) this.edited = t;
    }
    if (this.edited && (head < this.edited.from || head > this.edited.to)) {
      const from = this.edited.from;
      this.edited = null;
      setTimeout(() => this.align(from));
    }
  }
  align(from: number) {
    const { view } = this;
    const t = view.dom.isConnected && view.state.facet(EditorView.editable) ? tableAt(view.state, from) : null;
    if (!t || t.from !== from) return;
    const text = view.state.sliceDoc(t.from, t.to), c = minimalChange(text, alignTable(text));
    // Its own step in the history (core/store.ts), not merged with the typing before
    if (c.from < c.to || c.insert) void transact(() => view.dispatch({ changes: { from: t.from + c.from, to: t.from + c.to, insert: c.insert } }));
  }
});
