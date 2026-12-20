// The visual mode (docs/30-editor-ohne-markdown.md): the live preview without any visible Markdown, for people who
// write as in Word. It is the same CodeMirror on the same file; what is saved is the same Markdown, and two people in
// different modes edit one page together, because both make the same text changes.
//
// What it adds to the live preview (livePreview.ts):
// - Nothing shows its Markdown, not even the cursor line (hiddenSyntax.ts says what is hidden).
// - ← and → step over hidden characters. At the edge of a formatting the direction one comes from decides whether new
//   text is formatted: coming from the bold word the cursor stays inside it, coming from outside it stays outside.
// - The cursor never stands in a line prefix (#, >, -, 1.), inside hidden characters or inside a block (code fence,
//   diagram, table, page header). Typing at the edge of a block starts a new paragraph instead of breaking the block.
// - Backspace and Delete remove visible characters. Backspace at the start of a heading, list item or quote removes
//   that format; a formatting left empty goes away with its characters.
// - Enter starts a new paragraph (a blank line in the text), and the formatting open at the cursor continues in it.
// - "Edit as text" shows one block as its source until the cursor leaves it.
import { EditorSelection, EditorState, Facet, Prec, StateEffect, StateField, Transaction, findClusterBreak, type ChangeSpec, type Extension, type Line, type Text, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { hiddenSyntax, inText, linePrefix } from './hiddenSyntax';
import { segment } from '../core/scan';
import { isPluginTag } from '../core/registry';
import { findFences, type Fence } from '../core/codeInfo';
import { peerPosition } from './remoteCursors';
import { vimIdleNormal } from './vim';

/** Set by visualEditing(): the live preview hides all Markdown, also on the cursor line. */
export const visualMode = Facet.define<boolean, boolean>({ combine: (v) => v.some(Boolean) });

export function isVisual(state: EditorState): boolean {
  return state.facet(visualMode);
}

// ---------------------------------------------------------------------------------------------
// "Edit as text": one block shows its source until the cursor leaves it

export const showAsText = StateEffect.define<{ from: number; to: number } | null>();

const asText = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(showAsText)) return e.value;
    if (!v) return v;
    const m = tr.docChanged ? { from: tr.changes.mapPos(v.from, -1), to: tr.changes.mapPos(v.to, 1) } : v;
    const s = tr.state.selection.main;
    return s.from >= m.from && s.to <= m.to ? m : null;
  },
});

/**
 * Whether the block from–to shows its source in the visual mode: only after "Edit as text", while the cursor is in it.
 * (In the Markdown mode the cursor touching a block is enough; the callers decide that themselves.)
 */
export function shownAsText(state: EditorState, from: number, to: number): boolean {
  const v = state.field(asText, false);
  return !!v && v.from <= to && v.to >= from;
}

// ---------------------------------------------------------------------------------------------
// Hidden characters of a line

interface Span { from: number; to: number }

function lineHidden(state: EditorState, line: Line): { hide: Span[]; widgets: Span[] } {
  const all = hiddenSyntax(state, line.from, line.to, { visual: true }).filter((h) => h.from >= line.from && h.to <= line.to);
  const hide: Span[] = [];
  for (const h of all) {
    if (h.kind !== 'hide') continue;
    const last = hide[hide.length - 1];
    if (last && h.from <= last.to) last.to = Math.max(last.to, h.to);
    else hide.push({ from: h.from, to: h.to });
  }
  return { hide, widgets: all.filter((h) => h.kind !== 'hide') };
}

/** Past hidden characters that start at or contain `p`. */
function skipForward(hide: Span[], p: number): number {
  for (const h of hide) if (h.from <= p && p < h.to) p = h.to;
  return p;
}

/** Back over hidden characters that end at or contain `p`. */
function skipBackward(hide: Span[], p: number): number {
  for (let i = hide.length - 1; i >= 0; i--) if (hide[i].from < p && p <= hide[i].to) p = hide[i].from;
  return p;
}

// ---------------------------------------------------------------------------------------------
// Blocks the cursor must not enter

/**
 * A range the cursor may stand at the edges of but not inside. `stop…`: the edge is a cursor position;
 * `pad…`: typing there starts a new paragraph next to the block instead of changing it.
 */
export interface Guard { from: number; to: number; stopFrom: boolean; stopTo: boolean; padFrom: boolean; padTo: boolean }

const fenceCache = new WeakMap<Text, Fence[]>();

function fencesOf(doc: Text): Fence[] {
  let out = fenceCache.get(doc);
  if (!out) {
    const text = doc.toString();
    out = [];
    for (const s of segment(text, isPluginTag)) if (s.kind === 'md') out.push(...findFences(text.slice(s.start, s.end), s.start));
    fenceCache.set(doc, out);
  }
  return out;
}

/** The guarded ranges of a page: the fence lines of code blocks and every block drawn in place of its text. */
export function guards(state: EditorState): Guard[] {
  const { doc } = state;
  const out: Guard[] = [];
  const fences = fencesOf(doc);
  for (const f of fences) {
    if (!f.lineStarts.length || f.closeFrom < 0) {
      out.push({ from: f.from, to: f.to, stopFrom: true, stopTo: true, padFrom: true, padTo: true });
      continue;
    }
    // Opening fence: before it (a new paragraph above) or on the first code line
    out.push({ from: f.from, to: f.openEnd + 1, stopFrom: true, stopTo: true, padFrom: true, padTo: false });
    // Closing fence: at the end of the last code line or on the line after it
    const after = f.to < doc.length;
    out.push({ from: f.closeFrom - 1, to: after ? f.to + 1 : f.to, stopFrom: true, stopTo: true, padFrom: false, padTo: !after });
  }
  for (const src of state.facet(EditorView.decorations)) {
    if (typeof src === 'function') continue;
    src.between(0, doc.length, (from, to, d) => {
      if (!d.point || !(d.spec as { block?: boolean }).block || to <= from) return;
      if (fences.some((f) => from >= f.from && to <= f.to)) return;
      // The page header must stay at the very top: nothing can be typed before it
      const header = from === 0 && /^---\s*$/.test(doc.line(1).text);
      out.push({ from, to, stopFrom: !header, stopTo: true, padFrom: !header, padTo: true });
    });
  }
  return out.sort((a, b) => a.from - b.from);
}

/** Where a cursor at `h` belongs: out of blocks, prefixes and hidden characters, on the side it came from. */
export function settle(state: EditorState, gs: Guard[], h: number, forward: boolean): number {
  const g = gs.find((x) => x.from <= h && h <= x.to);
  if (g) {
    if (h > g.from && h < g.to) return forward ? (g.stopTo ? g.to : g.from) : (g.stopFrom ? g.from : g.to);
    if (h === g.from && !g.stopFrom) return g.to;
    return h;
  }
  const line = state.doc.lineAt(h);
  const start = linePrefix(state, line).end;
  if (h < start) return start;
  const { hide, widgets } = lineHidden(state, line);
  const inside = [...hide, ...widgets].find((x) => x.from < h && h < x.to);
  if (inside) return forward ? inside.to : inside.from;
  return h;
}

// ---------------------------------------------------------------------------------------------
// Moving

/** One visible character to the right; from the end of a line to the text of the next. */
export function stepRight(state: EditorState, p: number): number {
  const { doc } = state;
  const line = doc.lineAt(p);
  const { hide, widgets } = lineHidden(state, line);
  const q = skipForward(hide, p);
  if (q >= line.to) return line.number < doc.lines ? linePrefix(state, doc.line(line.number + 1)).end : p;
  const w = widgets.find((x) => x.from === q);
  if (w) return w.to;
  return line.from + findClusterBreak(line.text, q - line.from, true);
}

/** One visible character to the left; from the start of the text to the end of the line before. */
export function stepLeft(state: EditorState, p: number): number {
  const { doc } = state;
  const line = doc.lineAt(p);
  const { hide, widgets } = lineHidden(state, line);
  const start = linePrefix(state, line).end;
  const q = skipBackward(hide, p);
  if (q <= start) return line.number > 1 ? doc.line(line.number - 1).to : p;
  const w = widgets.find((x) => x.to === q);
  if (w) return w.from;
  return line.from + findClusterBreak(line.text, q - line.from, false);
}

// ---------------------------------------------------------------------------------------------
// Editing

const FORMATS = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode', 'Link']);
const SPLITS = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode']);
const NOTHING: TransactionSpec = {};

/** The text of a formatting between its marks (for a link: the link text). */
function contentOf(n: SyntaxNode): Span | null {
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

/** Widens a deletion to whole formattings whose text it removes entirely, so no empty `****` stays behind. */
function widenEmpty(state: EditorState, from: number, to: number): Span {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1); n; n = n.parent) {
    if (!FORMATS.has(n.name)) continue;
    const c = contentOf(n);
    if (!c || c.from < from || c.to > to) break;
    from = n.from;
    to = n.to;
  }
  return { from, to };
}

const blank = (line: Line) => !line.text.trim();

function joinBackward(state: EditorState, line: Line): TransactionSpec {
  const { doc } = state;
  if (line.number === 1) return NOTHING;
  let k = line.number - 1;
  while (k >= 1 && blank(doc.line(k))) k--;
  if (k < 1) return { changes: { from: 0, to: line.from }, selection: { anchor: 0 }, userEvent: 'delete.backward' };
  const above = doc.line(k);
  if (!inText(state, above.to, -1)) return NOTHING;
  const j = seam(state, above, line);
  return { changes: { from: j.from, to: j.to }, selection: { anchor: j.from }, userEvent: 'delete.backward' };
}

/**
 * What joining two lines removes: the line break and the prefix of the lower line, and where the upper one ends with the
 * same formatting the lower one starts with (`**a**` and `**b**`, as Enter split them), its marks: `**ab**`.
 */
function seam(state: EditorState, upper: Line, lower: Line): Span {
  const start = linePrefix(state, lower).end;
  const close = skipBackward(lineHidden(state, upper).hide, upper.to);
  const open = skipForward(lineHidden(state, lower).hide, start);
  const a = state.doc.sliceString(close, upper.to), b = state.doc.sliceString(start, open);
  return a && a === b && /^[*_~`]+$/.test(a) ? { from: close, to: open } : { from: upper.to, to: start };
}

function joinForward(state: EditorState, line: Line): TransactionSpec {
  const { doc } = state;
  let k = line.number + 1;
  while (k <= doc.lines && blank(doc.line(k))) k++;
  if (k > doc.lines) return NOTHING;
  const below = doc.line(k);
  if (!inText(state, below.from)) return NOTHING;
  const j = seam(state, line, below);
  return { changes: { from: j.from, to: j.to }, selection: { anchor: j.from }, userEvent: 'delete.forward' };
}

/** Backspace at `p`; null where the ordinary command applies (code blocks). */
export function backspaceAt(state: EditorState, p: number, gs = guards(state)): TransactionSpec | null {
  const { doc } = state;
  // Right after a block: nothing, the block stays whole
  if (gs.some((g) => g.from < p && p <= g.to)) return NOTHING;
  const line = doc.lineAt(p);
  if (!inText(state, line.from + (line.text.length - line.text.trimStart().length))) return null;
  const pre = linePrefix(state, line);
  if (pre.pieces.length && p <= pre.end) {
    // At the start of a heading, list item or quote: the format goes, the text becomes a paragraph of its own
    const last = pre.pieces[pre.pieces.length - 1];
    const changes: ChangeSpec[] = [{ from: last.from, to: last.to }];
    const own = pre.pieces.length === 1 && line.number > 1 && !blank(doc.line(line.number - 1));
    if (own) changes.push({ from: line.from, insert: '\n' });
    return { changes, selection: { anchor: last.from + (own ? 1 : 0) }, userEvent: 'delete.backward' };
  }
  const { hide, widgets } = lineHidden(state, line);
  const a = skipBackward(hide, p);
  if (a <= pre.end) return joinBackward(state, line);
  const w = widgets.find((x) => x.to === a);
  const del = widenEmpty(state, w ? w.from : line.from + findClusterBreak(line.text, a - line.from, false), a);
  return { changes: del, selection: { anchor: del.from }, userEvent: 'delete.backward' };
}

/** Delete at `p`; null where the ordinary command applies. */
export function deleteAt(state: EditorState, p: number, gs = guards(state)): TransactionSpec | null {
  const { doc } = state;
  if (gs.some((g) => g.from <= p && p < g.to)) return NOTHING;
  const line = doc.lineAt(p);
  if (!inText(state, line.from + (line.text.length - line.text.trimStart().length))) return null;
  const { hide, widgets } = lineHidden(state, line);
  const a = skipForward(hide, Math.max(p, linePrefix(state, line).end));
  if (a >= line.to) return joinForward(state, line);
  const w = widgets.find((x) => x.from === a);
  const del = widenEmpty(state, a, w ? w.to : line.from + findClusterBreak(line.text, a - line.from, true));
  return { changes: del, selection: { anchor: del.from }, userEvent: 'delete.forward' };
}

/** Enter at `p`: a new paragraph. Null in lists, quotes and code, where the Markdown keymap continues them. */
export function enterAt(state: EditorState, p: number, gs = guards(state)): TransactionSpec | null {
  const { doc } = state;
  const g = gs.find((x) => (x.from === p && x.padFrom) || (x.to === p && x.padTo));
  if (g) return g.from === p && g.padFrom
    ? { changes: { from: p, insert: '\n\n' }, selection: { anchor: p }, userEvent: 'input' }
    : { changes: { from: p, insert: '\n\n' }, selection: { anchor: p + 2 }, userEvent: 'input' };
  const line = doc.lineAt(p);
  if (blank(line) || !inText(state, line.from + (line.text.length - line.text.trimStart().length))) return null;
  const pre = linePrefix(state, line);
  if (pre.pieces.some((x) => x.kind !== 'heading')) return null;
  const { hide } = lineHidden(state, line);
  // At the start of the text: a new paragraph above, the cursor stays with the text
  if (skipBackward(hide, p) <= pre.end) return { changes: { from: line.from, insert: '\n\n' }, selection: { anchor: p + 2 }, userEvent: 'input' };
  let at = p;
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(p, -1); n; n = n.parent) {
    // A link (or image) is not split: the new paragraph starts after it
    if ((n.name === 'Link' || n.name === 'Image') && n.from < p && p < n.to) at = n.to;
  }
  if (skipForward(hide, at) >= line.to) return { changes: { from: line.to, insert: '\n\n' }, selection: { anchor: line.to + 2 }, userEvent: 'input' };
  // In the middle: close the formattings open here and open them again in the new paragraph
  let close = '', open = '';
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(at, -1); n; n = n.parent) {
    if (!SPLITS.has(n.name)) continue;
    const c = contentOf(n);
    if (!c || at <= c.from || at >= c.to) continue;
    close += doc.sliceString(c.to, n.to);
    open = doc.sliceString(n.from, c.from) + open;
  }
  const insert = `${close}\n\n${open}`;
  return { changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent: 'input' };
}

/** Shift+Enter: a line break within the paragraph. */
export function lineBreakAt(state: EditorState, p: number): TransactionSpec | null {
  const line = state.doc.lineAt(p);
  if (!inText(state, line.from + (line.text.length - line.text.trimStart().length))) return null;
  return { changes: { from: p, insert: '<br>' }, selection: { anchor: p + 4 }, userEvent: 'input' };
}

// ---------------------------------------------------------------------------------------------
// The extension

/** Typing at the edge of a block: a new paragraph next to it, so the block keeps its text. */
function padInput(tr: Transaction): TransactionSpec | null {
  if (!['input.type', 'input.paste', 'input.drop', 'input.complete'].some((e) => tr.isUserEvent(e))) return null;
  const sel = tr.startState.selection;
  if (sel.ranges.length !== 1 || !sel.main.empty) return null;
  const p = sel.main.head;
  const parts: { fromA: number; toA: number; text: string }[] = [];
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => { parts.push({ fromA, toA, text: inserted.toString() }); });
  if (parts.length !== 1 || parts[0].fromA !== p || parts[0].toA !== p) return null;
  const g = guards(tr.startState).find((x) => (x.from === p && x.padFrom) || (x.to === p && x.padTo));
  if (!g) return null;
  const { text } = parts[0];
  const before = g.from === p && g.padFrom;
  return {
    changes: { from: p, insert: before ? `${text}\n\n` : `\n\n${text}` },
    selection: { anchor: before ? p + text.length : p + 2 + text.length },
    annotations: Transaction.userEvent.of(tr.annotation(Transaction.userEvent) ?? 'input.type'),
    scrollIntoView: true,
  };
}

/** Keeps cursors out of blocks, prefixes and hidden characters, whatever moved them (mouse, ↑/↓, a change by someone else). */
const guard = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged && !tr.selection) return tr;
  if (!tr.startState.facet(visualMode)) return tr;
  const padded = padInput(tr);
  if (padded) return padded;
  const { state } = tr;
  const old = tr.changes.mapPos(tr.startState.selection.main.head, 1);
  let gs: Guard[] | null = null;
  let moved = false;
  const ranges = state.selection.ranges.map((r) => {
    if (!r.empty) return r;
    gs ??= guards(state);
    const h = settle(state, gs, r.head, r.head >= old);
    if (h === r.head) return r;
    moved = true;
    return EditorSelection.cursor(h);
  });
  return moved ? [tr, { selection: EditorSelection.create(ranges, state.selection.mainIndex), sequential: true }] : tr;
});

const usable = (view: EditorView) => !vimIdleNormal(view) && view.state.selection.ranges.length === 1;

const move = (dir: 1 | -1, extend: boolean): Command => (view) => {
  if (!usable(view)) return false;
  const { state } = view;
  const r = state.selection.main;
  if (!extend && !r.empty) {
    view.dispatch({ selection: { anchor: dir > 0 ? r.to : r.from }, scrollIntoView: true, userEvent: 'select' });
    return true;
  }
  const head = dir > 0 ? stepRight(state, r.head) : stepLeft(state, r.head);
  if (head === r.head) return false;
  view.dispatch({ selection: extend ? EditorSelection.range(r.anchor, head) : EditorSelection.cursor(head), scrollIntoView: true, userEvent: 'select' });
  return true;
};

const edit = (f: (state: EditorState, p: number) => TransactionSpec | null): Command => (view) => {
  if (!usable(view) || !view.state.selection.main.empty || !view.state.facet(EditorView.editable) || view.state.readOnly) return false;
  const spec = f(view.state, view.state.selection.main.head);
  if (!spec) return false;
  if (spec !== NOTHING) view.dispatch(view.state.update({ ...spec, scrollIntoView: true }));
  return true;
};

const keys = Prec.high(keymap.of([
  { key: 'ArrowLeft', run: move(-1, false), shift: move(-1, true) },
  { key: 'ArrowRight', run: move(1, false), shift: move(1, true) },
  { key: 'Backspace', run: edit((s, p) => backspaceAt(s, p)) },
  { key: 'Delete', run: edit((s, p) => deleteAt(s, p)) },
  { key: 'Enter', run: edit((s, p) => enterAt(s, p)) },
  { key: 'Shift-Enter', run: edit(lineBreakAt) },
]));

/** Another person's cursor between hidden characters shows at the next visible one. */
const peers = peerPosition.of((state, pos) => settle(state, guards(state), pos, true));

/** The visual mode, added to the live preview by livePreview(…, { visual: true }). */
export function visualEditing(): Extension {
  return [visualMode.of(true), asText, guard, keys, peers];
}
