// Tables in the live preview: cells edited in the drawn table; whoever edited a table's source gets its pipes lined up on leaving it.
import { EditorView, ViewPlugin, keymap, type ViewUpdate } from '@codemirror/view';
import { Prec, type EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { alignTable, tableRanges, cellText, setCell, insertRow, deleteRow, moveRow, insertColumn, deleteColumn, moveColumn, type Span, type Change } from '../core/mdTable';
import { minimalChange } from './cm';
import { transact } from '../core/store';
import { openPicker, runCommand } from '../core/commands';
import { t } from '../core/i18n';
import { iconEl } from '../ui/iconDom';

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

// ---------------------------------------------------------------------------------------------
// Drawn table: a click into a cell edits its Markdown in a text field; Tab/Enter/arrows move on, Esc goes back to the
// text. Handles at the row and the column (and Shift+F10 in a cell) insert, move and delete. Every step is one
// change of the text (core/mdTable.ts) and its own step in the history; the table is then drawn anew.

/** Cell to edit again after the table was drawn anew (it was a change of the table itself). */
const resume = new WeakMap<EditorView, { from: number; row: number; col: number; select: boolean; time: number }>();
/** Starts editing in a drawn table (key: its box), for Tab at the table's edge. */
const starters = new WeakMap<HTMLElement, (last: boolean) => void>();

let cellSheet: CSSStyleSheet | null = null;
const CELL_CSS = `td.sd-editing, th.sd-editing { padding: 0; }
.sd-editing input { font: inherit; color: inherit; background: var(--doc-bg); border: 0; border-radius: var(--doc-radius-s, 6px); padding: 8px 12px;
  margin: 0; width: 100%; box-sizing: border-box; field-sizing: content; outline: 2px solid var(--ui-accent, var(--doc-primary)); outline-offset: -2px; }`;

export function editableTable(view: EditorView, box: HTMLElement, root: ShadowRoot, text: string) {
  // Where the table starts: text typed above it moves it; after it was drawn anew (a menu step) the last known place
  let from = view.posAtDOM(box);
  const pos = () => (box.isConnected ? (from = view.posAtDOM(box)) : from);
  const editable = () => view.state.facet(EditorView.editable);
  const showSource = () => {
    view.focus();
    view.dispatch({ selection: { anchor: pos() + Math.min(2, text.length) }, userEvent: 'select' });
  };
  // The source stays at hand: this button, → at the table's edge, or the text view
  const src = document.createElement('button');
  src.className = 'cm-lp-tablesrc';
  src.title = t('editor.blockShowSource');
  src.setAttribute('aria-label', src.title);
  src.append(iconEl('code', 14));
  src.onclick = showSource;
  box.append(src);
  let clickCell: ((cell: HTMLTableCellElement) => void) | null = null;
  box.addEventListener('mousedown', (e) => {
    const path = e.composedPath();
    // Links in the table keep working; in read mode nothing changes
    if (path.some((x) => x instanceof HTMLAnchorElement || x instanceof HTMLButtonElement || x instanceof HTMLInputElement) || !editable()) return;
    e.preventDefault();
    const cell = path.find((x): x is HTMLTableCellElement => x instanceof HTMLTableCellElement);
    if (cell && clickCell) clickCell(cell);
    else showSource();
  });

  const table = root.querySelector('table');
  // Cells only when the drawing has one row per line of the text (the delimiter row is not drawn)
  if (!table || table.rows.length !== text.split('\n').length - 1) return;
  if (!cellSheet) {
    cellSheet = new CSSStyleSheet();
    cellSheet.replaceSync(CELL_CSS);
  }
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, cellSheet];
  const cols = () => table.rows[0].cells.length;
  const line = (row: number) => (row ? row + 1 : 0);
  const header = (col: number) => table.rows[0].cells[col]?.textContent?.trim() ?? '';

  let editing: { row: number; col: number; input: HTMLInputElement; before: string; cell: HTMLTableCellElement; saved: Node[] } | null = null;

  /** Applies `op` to the current table text; afterwards edit `next` (row/column of the drawing). */
  const apply = (op: (text: string) => Change[], next?: { row: number; col: number; select?: boolean }) => {
    const at = pos(), tb = tableAt(view.state, at);
    if (!tb || tb.from !== at) return;
    const changes = op(view.state.sliceDoc(tb.from, tb.to)).map((c) => ({ from: c.from + at, to: c.to + at, insert: c.insert }));
    if (next) resume.set(view, { from: at, select: true, ...next, time: Date.now() });
    void transact(() => view.dispatch({ changes, selection: { anchor: at }, userEvent: 'input.table' }));
  };

  /** Ends editing; the new text of the cell, or null if it stayed the same. */
  const finish = () => {
    const e = editing;
    if (!e) return null;
    editing = null;
    e.cell.classList.remove('sd-editing');
    e.cell.style.minWidth = '';
    e.cell.replaceChildren(...e.saved);
    return e.input.value === e.before ? null : { row: e.row, col: e.col, value: e.input.value };
  };
  const edits = (v: ReturnType<typeof finish>) => (txt: string) => (v ? setCell(txt, line(v.row), v.col, v.value) : []);

  /** Moves to a cell, with `extra` (e.g. a new row) in the same step as the edited cell; `select`: its text (keyboard). */
  const go = (row: number, col: number, extra?: (text: string) => Change[], select = true) => {
    const v = finish();
    if (v || extra) apply((txt) => [...edits(v)(txt), ...(extra?.(txt) ?? [])], { row, col, select });
    else start(row, col, select);
  };

  /** Back to the text: the cursor before (dir -1) or after (1) the table. */
  const leave = (dir: 1 | -1) => {
    const v = finish();
    rowBtn.hidden = colBtn.hidden = true;
    if (v) apply(edits(v));
    const tb = tableAt(view.state, pos());
    if (!tb) return;
    const to = dir < 0 ? Math.max(0, tb.from - 1) : Math.min(view.state.doc.length, tb.to + 1);
    view.focus();
    view.dispatch({ selection: { anchor: to }, scrollIntoView: true, userEvent: 'select' });
  };

  const start = (row: number, col: number, select = true) => {
    const cell = table.rows[row]?.cells[col];
    if (!cell || !editable()) return;
    const before = cellText(text, line(row), col);
    const input = document.createElement('input');
    input.value = before;
    input.setAttribute('aria-label', t('editor.tableCell', { row: row + 1, column: header(col) }));
    input.title = t('editor.tableCellHint');
    const saved = [...cell.childNodes];
    cell.style.minWidth = `${cell.getBoundingClientRect().width}px`;
    cell.classList.add('sd-editing');
    cell.replaceChildren(input);
    editing = { row, col, input, before, cell, saved };
    input.onkeydown = (e) => onKey(e, row, col, input, before);
    input.addEventListener('blur', () => {
      if (editing?.input !== input) return;
      const v = finish();
      if (v) apply(edits(v));
    });
    input.focus();
    if (select) input.select();
    place(row, col);
  };
  starters.set(box, (last) => (last ? start(table.rows.length - 1, cols() - 1) : start(0, 0)));

  const onKey = (e: KeyboardEvent, row: number, col: number, input: HTMLInputElement, before: string) => {
    const n = cols(), last = table.rows.length - 1, mod = e.ctrlKey || e.metaKey;
    const caret = input.selectionStart === input.selectionEnd ? input.selectionStart : null;
    const addRow = (txt: string) => insertRow(txt, txt.split('\n').length);
    const next = () => (col < n - 1 ? go(row, col + 1) : row < last ? go(row + 1, 0) : go(row + 1, 0, addRow));
    const prev = () => (col > 0 ? go(row, col - 1) : row > 0 ? go(row - 1, n - 1) : leave(-1));
    if (e.key === 'Tab') (e.shiftKey ? prev : next)();
    else if (e.key === 'Enter' && !mod && !e.shiftKey) row < last ? go(row + 1, col) : go(row + 1, col, addRow);
    else if (e.key === 'Escape') leave(1);
    else if (e.key === 'ArrowUp') row > 0 ? go(row - 1, col) : leave(-1);
    else if (e.key === 'ArrowDown') row < last ? go(row + 1, col) : leave(1);
    else if (e.key === 'ArrowLeft' && caret === 0) prev();
    else if (e.key === 'ArrowRight' && caret === input.value.length) col < n - 1 || row < last ? next() : leave(1);
    else if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') menu(row, col, true, true);
    // Undo/redo: in the field for what was typed there, otherwise the page's history (core/store.ts)
    else if (mod && input.value === before && /^[zy]$/i.test(e.key)) {
      resume.set(view, { from: pos(), row, col, select: true, time: Date.now() });
      runCommand(e.key.toLowerCase() === 'y' || e.shiftKey ? 'app.redo' : 'app.undo');
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // Handles: at the row and the column under the mouse or being edited
  const rowBtn = handle(), colBtn = handle();
  let at = { row: 0, col: 0 };
  const place = (row: number, col: number) => {
    const cell = table.rows[row]?.cells[col];
    if (!cell || !editable()) return;
    at = { row, col };
    const b = box.getBoundingClientRect(), r = cell.getBoundingClientRect(), tb = table.getBoundingClientRect();
    const w = box.querySelector('.cm-lp-tablewrap')!.getBoundingClientRect();
    rowBtn.style.left = `${Math.max(tb.left, w.left) - b.left - 22}px`;
    rowBtn.style.top = `${r.top + r.height / 2 - b.top - 9}px`;
    colBtn.style.left = `${Math.min(Math.max(r.left + r.width / 2, w.left), w.right) - b.left - 9}px`;
    colBtn.style.top = `${tb.top - b.top - 9}px`;
    rowBtn.setAttribute('aria-label', t('editor.tableRowMenu', { n: row + 1 }));
    colBtn.setAttribute('aria-label', t('editor.tableColumnMenu', { name: header(col) }));
    rowBtn.title = rowBtn.getAttribute('aria-label')!;
    colBtn.title = colBtn.getAttribute('aria-label')!;
    rowBtn.hidden = colBtn.hidden = false;
  };
  rowBtn.onclick = () => menu(at.row, at.col, true, false);
  colBtn.onclick = () => menu(at.row, at.col, false, true);
  box.append(rowBtn, colBtn);
  // In the shadow root: moving between its cells does not reach the box
  root.addEventListener('mouseover', (e) => {
    const cell = e.composedPath().find((x): x is HTMLTableCellElement => x instanceof HTMLTableCellElement);
    if (cell && !editing) place((cell.parentElement as HTMLTableRowElement).rowIndex, cell.cellIndex);
  });
  box.addEventListener('mouseleave', () => { if (!editing) rowBtn.hidden = colBtn.hidden = true; });
  box.querySelector('.cm-lp-tablewrap')!.addEventListener('scroll', () => { if (!rowBtn.hidden) place(at.row, at.col); });

  /** Menu for the row and/or column of a cell (picker of core/commands). */
  const menu = (row: number, col: number, rowItems: boolean, colItems: boolean) => {
    const n = cols(), last = table.rows.length - 1, body = row > 0;
    const v = finish();
    if (v) apply(edits(v));
    const item = (label: string, icon: string, op: (txt: string) => Change[], next: { row: number; col: number }) =>
      ({ key: label, label, icon, run: () => apply(op, next) });
    const items = [
      ...(rowItems ? [
        ...(body ? [item(t('editor.tableRowAbove'), 'plus', (x) => insertRow(x, line(row)), { row, col })] : []),
        item(t('editor.tableRowBelow'), 'plus', (x) => insertRow(x, line(row) + (body ? 1 : 2)), { row: row + 1, col }),
        ...(row > 1 ? [item(t('editor.tableRowUp'), 'chevron-up', (x) => moveRow(x, line(row), -1), { row: row - 1, col })] : []),
        ...(body && row < last ? [item(t('editor.tableRowDown'), 'chevron-down', (x) => moveRow(x, line(row), 1), { row: row + 1, col })] : []),
        ...(body ? [item(t('editor.tableRowDelete'), 'trash', (x) => deleteRow(x, line(row)), { row: Math.min(row, last - 1), col })] : []),
      ] : []),
      ...(colItems ? [
        item(t('editor.tableColumnLeft'), 'plus', (x) => insertColumn(x, col), { row, col }),
        item(t('editor.tableColumnRight'), 'plus', (x) => insertColumn(x, col + 1), { row, col: col + 1 }),
        ...(col > 0 ? [item(t('editor.tableColumnMoveLeft'), 'arrow-left-right', (x) => moveColumn(x, col, -1), { row, col: col - 1 })] : []),
        ...(col < n - 1 ? [item(t('editor.tableColumnMoveRight'), 'arrow-left-right', (x) => moveColumn(x, col, 1), { row, col: col + 1 })] : []),
        ...(n > 1 ? [item(t('editor.tableColumnDelete'), 'trash', (x) => deleteColumn(x, col), { row, col: Math.min(col, n - 2) })] : []),
      ] : []),
    ];
    openPicker(rowItems && colItems ? t('editor.tableMenu') : rowItems ? t('editor.tableRowMenu', { n: row + 1 }) : t('editor.tableColumnMenu', { name: header(col) }), items);
  };

  clickCell = (cell) => go((cell.parentElement as HTMLTableRowElement).rowIndex, cell.cellIndex, undefined, false);

  // Drawn anew after a change of this table: continue in the cell
  const r = resume.get(view);
  if (r && r.from === from && Date.now() - r.time < 2000) {
    resume.delete(view);
    start(Math.min(r.row, table.rows.length - 1), Math.min(r.col, cols() - 1), r.select);
  }
}

function handle() {
  const b = document.createElement('button');
  b.className = 'cm-lp-tablehandle';
  b.tabIndex = -1;
  b.hidden = true;
  b.append(iconEl('more', 14));
  // Keeps the focus in the cell being edited until the menu opens
  b.addEventListener('mousedown', (e) => e.preventDefault());
  return b;
}

/** Tab at the edge of a drawn table edits its first cell, Shift+Tab its last one. */
const enterTable = (last: boolean) => (view: EditorView) => {
  const { main } = view.state.selection;
  if (!main.empty || !view.state.facet(EditorView.editable)) return false;
  const tb = tablesIn(view.state, main.head, main.head).find((x) => x.from === main.head || x.to === main.head);
  const box = tb && [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-lp-tablebox')].find((el) => view.posAtDOM(el) === tb.from);
  const start = box && starters.get(box);
  start?.(last);
  return !!start;
};
export const tableKeys = Prec.high(keymap.of([{ key: 'Tab', run: enterTable(false), shift: enterTable(true) }]));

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
