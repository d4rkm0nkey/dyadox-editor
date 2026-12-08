// Highlight search matches in the page until Esc is pressed.
// The palette and search & replace define here what is highlighted and where to jump;
// MarkdownEditor includes `searchMarks(file)` and picks up the jump when opening.
// The graph editor picks up here the element that should be selected after a diagram match.
// Matches in drawn renderings (diagram, table, component) would be invisible as a text mark:
// there the widget gets a border with the match count, the text inside it a highlight (markWidgets).
import { reactive } from 'vue';
import { StateEffect, StateField, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { t } from '../core/i18n';

/** Finds ranges [from, to) in a piece of text; `offset` is its position in the document. */
export type RangeFinder = (text: string, offset: number) => [number, number][];

export const searchHighlight = reactive({
  /** file and finder of the current highlight (null = none) */
  file: '' as string,
  find: null as RangeFinder | null,
  /** counts up with every new highlight */
  seq: 0,
});

let pendingJump: { file: string; line: number } | null = null;
/** Target in the graph editor: node or group by id, connection by line in the block */
export type NodeTarget = { kind: 'node' | 'group'; id: string } | { kind: 'edge'; line: number };
let pendingNode: { file: string; start: number; target: NodeTarget } | null = null;

/** Set the highlight for a file (replaces the previous one). */
export function setHighlight(file: string, find: RangeFinder) {
  searchHighlight.file = file;
  searchHighlight.find = find;
  searchHighlight.seq++;
}

export function clearHighlight() {
  searchHighlight.file = '';
  searchHighlight.find = null;
  searchHighlight.seq++;
}

/** Jump to this line the next time the page is opened. */
export function setPendingJump(file: string, line: number) { pendingJump = { file, line }; }
export function takePendingJump(file: string): number | null {
  if (pendingJump?.file !== file) return null;
  const l = pendingJump.line;
  pendingJump = null;
  return l;
}

/** Select the element the next time the graph editor is opened for this block. */
export function setPendingNode(file: string, start: number, target: NodeTarget) { pendingNode = { file, start, target }; }
export function takePendingNode(file: string, start: number): NodeTarget | null {
  if (!pendingNode || pendingNode.file !== file || pendingNode.start !== start) return null;
  const target = pendingNode.target;
  pendingNode = null;
  return target;
}

// ---------------------------------------------------------------------------------------------
// CodeMirror

const setFinder = StateEffect.define<RangeFinder | null>();

const finderField = StateField.define<RangeFinder | null>({
  create: () => null,
  update: (v, tr) => {
    for (const e of tr.effects) if (e.is(setFinder)) v = e.value;
    return v;
  },
});

const mark = Decoration.mark({ class: 'sd-search-hit' });

function build(view: EditorView): DecorationSet {
  const find = view.state.field(finderField);
  if (!find) return Decoration.none;
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    // take whole lines so words at the edge are not cut
    const a = view.state.doc.lineAt(from).from, b = view.state.doc.lineAt(to).to;
    for (const [s, e] of find(view.state.sliceDoc(a, b), a)) if (e > s) out.push(mark.range(s, e));
  }
  return Decoration.set(out, true);
}

/**
 * Matches in renderings (diagram, table, component …): their source is replaced by a widget,
 * a text highlight would be invisible. Instead the widget gets a border and a badge with the
 * match count. Widgets are direct children of .cm-content that are not lines.
 */
function markWidgets(view: EditorView) {
  const find = view.state.field(finderField, false) ?? null;
  const ranges: AbstractRange[] = [];
  for (const top of view.contentDOM.querySelectorAll<HTMLElement>(':scope > :not(.cm-line):not(.cm-widgetBuffer)')) {
    // Spacing wrapper (blockSpace.ts): border around the visible element inside
    const el = top.classList.contains('cm-lp-spacer') && top.firstElementChild instanceof HTMLElement ? top.firstElementChild : top;
    let hits = 0;
    if (find) {
      try {
        const block = view.lineBlockAt(view.posAtDOM(top));
        if (block.to > block.from) hits = find(view.state.sliceDoc(block.from, block.to), block.from).filter(([s, e]) => e > s).length;
      } catch { /* widget no longer in the document */ }
    }
    el.classList.toggle('sd-search-hit-block', hits > 0);
    if (hits > 0) {
      el.dataset.searchHits = t('editor.searchHits', { n: hits });
      textRanges(el, find!, ranges);
    } else delete el.dataset.searchHits;
  }
  setWidgetHighlight(view, ranges);
}

/** Matches in the drawn widget (table cells, labels in the diagram) as DOM ranges. */
function textRanges(root: Node, find: RangeFinder, out: AbstractRange[]) {
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      if (text.trim()) for (const [s, e] of find(text, 0)) if (e > s && e <= text.length) {
        const r = document.createRange();
        r.setStart(node, s);
        r.setEnd(node, e);
        out.push(r);
      }
      return;
    }
    if (node instanceof Element && node.shadowRoot) walk(node.shadowRoot);
    for (const c of node.childNodes) walk(c);
  };
  walk(root);
}

// CSS Custom Highlight API: highlights text without touching the widgets' DOM (where the browser supports it)
const widgetRanges = new Map<EditorView, AbstractRange[]>();
function setWidgetHighlight(view: EditorView, ranges: AbstractRange[]) {
  const reg = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const H = (globalThis as { Highlight?: new (...r: AbstractRange[]) => unknown }).Highlight;
  if (!reg || !H) return;
  if (ranges.length) widgetRanges.set(view, ranges);
  else widgetRanges.delete(view);
  for (const v of [...widgetRanges.keys()]) if (!v.dom.isConnected) widgetRanges.delete(v);
  const all = [...widgetRanges.values()].flat();
  if (all.length) reg.set('sd-search', new H(...all));
  else reg.delete('sd-search');
}

const marksPlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  marked = false;
  constructor(view: EditorView) {
    this.decorations = build(view);
    this.schedule(view);
  }
  update(u: ViewUpdate) {
    const changed = u.startState.field(finderField) !== u.state.field(finderField);
    if (u.docChanged || u.viewportChanged || changed) this.decorations = build(u.view);
    // Widgets are redrawn on changes: set the border again afterwards
    if (changed || (u.state.field(finderField) && (u.docChanged || u.viewportChanged || u.geometryChanged || u.selectionSet))) this.schedule(u.view);
  }
  schedule(view: EditorView) {
    requestAnimationFrame(() => { if (view.dom.isConnected) markWidgets(view); });
  }
}, { decorations: (v) => v.decorations });

const theme = EditorView.baseTheme({
  '.sd-search-hit': { background: 'var(--ui-badge, #fff3c4)', borderRadius: '2px', boxShadow: '0 0 0 1px color-mix(in srgb, var(--ui-warn, #b45309) 35%, transparent)' },
  '.sd-search-hit-block': { outline: '2px solid color-mix(in srgb, var(--ui-warn, #b45309) 70%, transparent)', outlineOffset: '2px', borderRadius: 'var(--ui-r-l)', position: 'relative' },
  '.sd-search-hit-block::before': { content: 'attr(data-search-hits)', position: 'absolute', right: '8px', bottom: '6px', zIndex: '39',
    fontSize: '11.5px', fontFamily: 'var(--ui-font)', lineHeight: '18px', padding: '0 8px', borderRadius: 'var(--ui-r-s)',
    background: 'var(--ui-badge, #fff3c4)', color: 'var(--ui-text, #1f2937)', boxShadow: '0 0 0 1px color-mix(in srgb, var(--ui-warn, #b45309) 45%, transparent)', pointerEvents: 'none' },
});

/** Extension for the Markdown editor */
export function searchMarks(): Extension {
  return [finderField, marksPlugin, theme];
}

/** Set or remove the highlight in the editor */
export function applyHighlight(view: EditorView, find: RangeFinder | null) {
  view.dispatch({ effects: setFinder.of(find) });
}

export function hasMarks(view: EditorView): boolean {
  return !!view.state.field(finderField, false);
}
