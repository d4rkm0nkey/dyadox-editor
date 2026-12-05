// Cursor and scroll position of a page as long as it is on the stack: Ctrl+Enter opens a diagram, the
// page editor is torn down in the process. Going back with Esc rebuilds it, and it should be where one was.
//
// What is remembered is where on the screen the cursor line was (usually the opened diagram), not
// the scroll position in pixels: renderings above the cursor draw asynchronously after the rebuild and have
// estimated heights until then. A scroll snapshot of CodeMirror therefore lands off target.
import { EditorSelection, type StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

interface Memory {
  selection: EditorSelection;
  /** distance of the cursor line from the top edge of the editor; null = cursor was not visible */
  offset: number | null;
  /** fallback if the cursor was not visible */
  snapshot: StateEffect<unknown>;
}

// Key: id of the stack entry. A newly opened page has a new id and starts at the top.
const memory = new Map<number, Memory>();

export function rememberView(id: number, view: EditorView) {
  const head = view.state.selection.main.head;
  const box = view.scrollDOM.getBoundingClientRect();
  const block = view.lineBlockAt(head);
  const top = block.top + view.documentTop - box.top;
  const visible = top + block.height > 0 && top < box.height;
  memory.set(id, { selection: view.state.selection, offset: visible ? top : null, snapshot: view.scrollSnapshot() });
  // Abandoned pages (navigated elsewhere) never come back: keep only the last few
  while (memory.size > 20) memory.delete(memory.keys().next().value!);
}

/** Restores cursor and position; false if there was nothing. */
export function restoreView(id: number, view: EditorView): boolean {
  const m = memory.get(id);
  if (!m) return false;
  memory.delete(id);
  const len = view.state.doc.length;
  if (m.selection.ranges.some((r) => r.to > len)) return false;
  const head = m.selection.main.head;
  const scroll = () => (m.offset === null ? m.snapshot
    : EditorView.scrollIntoView(EditorSelection.cursor(head), { y: 'start', yMargin: m.offset }));
  // Keep the page invisible until the position is settled: otherwise one sees it start at the top and slide
  // down in jumps while the renderings above get their real height. opacity instead of visibility,
  // so the focus can stay in the editor.
  const dom = view.scrollDOM;
  dom.style.opacity = '0';
  view.dispatch({ selection: m.selection, effects: scroll() });
  // Adjust per frame until someone scrolls, clicks, types or moves the cursor. Scroll events do not
  // count: they also come from CodeMirror itself.
  let stop = false;
  const events = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;
  const quit = () => { stop = true; dom.style.opacity = ''; for (const e of events) dom.removeEventListener(e, quit, true); };
  for (const e of events) dom.addEventListener(e, quit, { capture: true, passive: true });
  const t0 = performance.now();
  let steady = 0;
  const frame = () => {
    if (stop || !view.dom.isConnected || view.state.selection.main.head !== head) return quit();
    const y = view.lineBlockAt(head).top + view.documentTop - dom.getBoundingClientRect().top;
    if (m.offset !== null && Math.abs(y - m.offset) > 1) { steady = 0; view.dispatch({ effects: scroll() }); }
    else steady++;
    const t = performance.now() - t0;
    // Visible as soon as the position holds for five frames (at the latest after half a second)
    if (steady >= 5 || t > 500) dom.style.opacity = '';
    if (t > 1200) return quit();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return true;
}
