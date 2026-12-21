// Tables in the live preview: cells edited in the drawn table; whoever edited a table's source gets its pipes lined up on leaving it.
import { EditorView, ViewPlugin, keymap, type ViewUpdate } from '@codemirror/view';
import { Prec, type EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { alignTable, tableRanges, type Span } from '../core/mdTable';
import { minimalChange } from './cm';
import { transact } from '../core/store';
import { isVisual } from './visual';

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

export const tableAt = (state: EditorState, pos: number) => tablesIn(state, pos, pos).find((t) => pos >= t.from && pos <= t.to);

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

/** Cell to edit again after the table was drawn anew (it was a change of the table itself). */
export const resume = new WeakMap<EditorView, { from: number; row: number; col: number; select: boolean; time: number }>();
/** Starts editing in a drawn table (key: its box), for Tab at the table's edge. */
export const starters = new WeakMap<HTMLElement, (last: boolean) => void>();

// The editing of a drawn table (editors/tableEditView.ts) is loaded on demand, soon after a page opens,
// to keep the code at start small (tests/size.test.ts).
type ViewModule = typeof import('./tableEditView');
let viewModule: ViewModule | null = null;
let loading: Promise<ViewModule> | null = null;
export function loadTableView(): Promise<ViewModule> {
  return (loading ??= import('./tableEditView').then((m) => (viewModule = m)));
}

/** Makes the cells of a drawn table editable (box: the widget, root: the shadow root with the drawing). */
export function editableTable(view: EditorView, box: HTMLElement, root: ShadowRoot, text: string) {
  if (viewModule) viewModule.editableTable(view, box, root, text);
  else void loadTableView().then((m) => { if (box.isConnected) m.editableTable(view, box, root, text); });
}

/** Loads the table editing in the background a second after the editor started. */
export const preloadTableView = ViewPlugin.define(() => {
  const timer = setTimeout(() => void loadTableView(), 1000);
  return { destroy: () => clearTimeout(timer) };
});

/** Edits the first (or last) cell of the drawn table at `from`; false if it is not drawn. */
function startTable(view: EditorView, from: number, last: boolean): boolean {
  const box = [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-lp-tablebox')].find((el) => view.posAtDOM(el) === from);
  const start = box && starters.get(box);
  start?.(last);
  return !!start;
}

/** Tab at the edge of a drawn table edits its first cell, Shift+Tab its last one. */
const enterTable = (last: boolean) => (view: EditorView) => {
  const { main } = view.state.selection;
  if (!main.empty || !view.state.facet(EditorView.editable)) return false;
  const tb = tablesIn(view.state, main.head, main.head).find((x) => x.from === main.head || x.to === main.head);
  return !!tb && startTable(view, tb.from, last);
};

/**
 * The visual mode, where the cursor never stands in a table: the arrows lead into its cells instead of past it.
 * ↓ on the line above it (→ at that line's end) edits the first cell, ↑ on the line below it (← at its start) the last.
 */
const arrowIntoTable = (dir: 1 | -1, vertical: boolean) => (view: EditorView) => {
  const { state } = view, { main } = state.selection;
  if (!isVisual(state) || !main.empty || !state.facet(EditorView.editable)) return false;
  const line = state.doc.lineAt(main.head);
  if (!vertical && main.head !== (dir > 0 ? line.to : line.from)) return false;
  const near = tablesIn(state, Math.max(0, line.from - 1), Math.min(state.doc.length, line.to + 1));
  const tb = dir > 0 ? near.find((x) => x.from === main.head || x.from === line.to + 1) : near.find((x) => x.to === main.head || x.to === line.from - 1);
  return !!tb && startTable(view, tb.from, dir < 0);
};

/** After a new table was written (cursor in it): edit its first cell as soon as it is drawn. */
export function editNewTable(view: EditorView) {
  const head = view.state.selection.main.from;
  const tb = tablesIn(view.state, head, head).find((x) => head >= x.from && head <= x.to);
  if (!tb) return;
  resume.set(view, { from: tb.from, row: 0, col: 0, select: true, time: Date.now() });
  view.dispatch({ selection: { anchor: tb.from }, userEvent: 'select' });
}

export const tableKeys = [
  Prec.high(keymap.of([{ key: 'Tab', run: enterTable(false), shift: enterTable(true) }])),
  Prec.highest(keymap.of([
    { key: 'ArrowDown', run: arrowIntoTable(1, true) },
    { key: 'ArrowUp', run: arrowIntoTable(-1, true) },
    { key: 'ArrowRight', run: arrowIntoTable(1, false) },
    { key: 'ArrowLeft', run: arrowIntoTable(-1, false) },
  ])),
];

export const tableTheme = EditorView.theme({
  '.cm-lp-tablebox': { position: 'relative' },
  '.cm-lp-tablehandle, .cm-lp-tablesrc': { position: 'absolute', zIndex: '5', display: 'grid', placeItems: 'center', width: '18px', height: '18px',
    padding: '0', border: '1px solid var(--ui-border)', borderRadius: 'var(--ui-r-s)', background: 'var(--ui-raised)', color: 'var(--ui-muted)',
    cursor: 'pointer', boxShadow: 'var(--ui-shadow-1)' },
  '.cm-lp-tablehandle[hidden]': { display: 'none' },
  '.cm-lp-tablehandle:hover, .cm-lp-tablesrc:hover': { color: 'var(--ui-text)', borderColor: 'var(--ui-border-strong)' },
  // The source button at the bottom right, below the table, so it covers no handle
  '.cm-lp-tablesrc': { right: 'calc(var(--sd-gutter) - var(--sd-bleed))', bottom: '-6px', width: '24px', height: '24px', opacity: '0', transition: 'opacity var(--ui-fast)' },
  '.cm-lp-tablebox:hover .cm-lp-tablesrc, .cm-lp-tablesrc:focus-visible': { opacity: '1' },
  '&.sd-read .cm-lp-tablehandle, &.sd-read .cm-lp-tablesrc': { display: 'none' },
});
