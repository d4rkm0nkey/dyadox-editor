// Line numbers for the text editors (setting editor.lineNumbers): off, absolute, or relative like Vim's
// `number relativenumber`: every line shows its distance to the cursor line, which shows its own number.
// Relative numbers count like j/k: a block that replaces several lines (a drawn diagram, folded code, the properties
// at the top, <details>) is one step, j jumps over it, so its hidden lines are not counted. It shows the number of
// its first line.
//
// Pages (Markdown) follow the setting, have none in read mode and count as code in text mode, where `dyadox check` and
// agents speak of lines; code editors always have numbers, relative if that is chosen. All open editors switch as soon
// as the setting changes (cm.ts).
import { BlockType, EditorView, GutterMarker, gutter, type BlockInfo } from '@codemirror/view';
import type { EditorState, Extension } from '@codemirror/state';
import { getSetting } from '../core/settings';

/** Which numbers an editor shows: a page follows the setting, code always has some, `none` never. */
export type NumbersKind = 'page' | 'code' | 'none';

class NumberMarker extends GutterMarker {
  constructor(readonly text: string, readonly current = false, readonly heading = 0) {
    super();
    // Headings have space above them in the page view: there the number moves down to the text (livePreview.ts)
    this.elementClass = heading ? `cm-gutH cm-gutH${heading}` : '';
  }
  eq(other: NumberMarker) { return other.text === this.text && other.current === this.current && other.heading === this.heading; }
  toDOM() {
    const el = document.createElement('span');
    el.textContent = this.text;
    if (this.current) el.className = 'cm-relCurrent';
    return el;
  }
}

/**
 * Lines j/k cannot stop on: those after the first line of a block that replaces several lines. Sorted list of
 * [first line, last line]; once per state, as it is asked for every visible line.
 */
const skippedCache = new WeakMap<EditorState, [number, number][]>();
export function skippedLines(view: EditorView): [number, number][] {
  const cached = skippedCache.get(view.state);
  if (cached) return cached;
  const doc = view.state.doc;
  const out: [number, number][] = [];
  for (const source of view.state.facet(EditorView.decorations)) {
    const set = typeof source === 'function' ? source(view) : source;
    for (const iter = set.iter(); iter.value; iter.next()) {
      if (!iter.value.spec.block || iter.to <= iter.from) continue;
      const a = doc.lineAt(iter.from).number, b = doc.lineAt(iter.to).number;
      if (b > a) out.push([a + 1, b]);
    }
  }
  out.sort((x, y) => x[0] - y[0]);
  skippedCache.set(view.state, out);
  return out;
}

/** How many j presses lie between two lines: the difference minus the lines j cannot stop on. */
function steps(view: EditorView, from: number, to: number): number {
  const [lo, hi] = from < to ? [from, to] : [to, from];
  let n = hi - lo;
  for (const [a, b] of skippedLines(view)) {
    if (a > hi) break;
    n -= Math.max(0, Math.min(b, hi) - Math.max(a, lo + 1) + 1);
  }
  return n;
}

/**
 * Own gutter instead of CodeMirror's lineNumbers(): it can count relative to the cursor, and a diagram that
 * replaces several lines (one block) gets the number of its first line instead of none.
 */
export function numberGutter(relative: boolean): Extension {
  const marker = (view: EditorView, block: BlockInfo) => {
    const doc = view.state.doc;
    const line = doc.lineAt(block.from);
    const heading = /^(#{1,6})\s/.exec(line.text)?.[1].length ?? 0;
    if (!relative) return new NumberMarker(String(line.number), false, heading);
    const cur = doc.lineAt(view.state.selection.main.head).number;
    return line.number === cur ? new NumberMarker(String(line.number), true, heading) : new NumberMarker(String(steps(view, cur, line.number)), false, heading);
  };
  const width = (view: EditorView) => new NumberMarker(String(view.state.doc.lines));
  return [
    gutter({
      class: relative ? 'cm-lineNumbers cm-relativeNumbers' : 'cm-lineNumbers',
      lineMarker: marker,
      // Only widgets that stand in for lines; widgets next to a line would repeat its number
      widgetMarker: (view, _widget, block) => (block.type === BlockType.WidgetRange ? marker(view, block) : null),
      // Relative numbers change with every cursor move
      lineMarkerChange: (u) => u.docChanged || (relative && u.selectionSet),
      initialSpacer: width,
      updateSpacer: (spacer, u) => ((spacer as NumberMarker).text.length === String(u.state.doc.lines).length ? spacer : width(u.view)),
    }),
    EditorView.theme({ '.cm-relCurrent': { color: 'var(--ui-text)', fontWeight: '600' } }),
  ];
}

/** The numbers for an editor of this kind under the current setting. */
export function lineNumbersFor(kind: NumbersKind): Extension {
  if (kind === 'none') return [];
  const mode = getSetting('editor.lineNumbers');
  if (mode === 'relative') return numberGutter(true);
  if (mode === 'on' || kind === 'code') return numberGutter(false);
  return [];
}
