// Does a drawn block show its text? One rule for all of them (livePreview.ts) and for what else depends on it: the code
// block view leaves out a Mermaid block while it is drawn (codeBlocks.ts).
import type { EditorState } from '@codemirror/state';
import { isEngaged } from './engaged';
import { isVisual, shownAsText } from './visual';

/**
 * A cursor exactly at the edge of a block keeps it drawn (keyboard: the block is "selected", Ctrl+Enter opens it). Only
 * a cursor inside it or a selection touching it shows the text. Before the first use of the cursor (engaged.ts) nothing
 * is touched, and the visual mode shows the text only on request (visual.ts).
 */
export function blockTouched(state: EditorState, from: number, to: number): boolean {
  if (isVisual(state)) return shownAsText(state, from, to);
  const sel = state.selection.main;
  return isEngaged(state) && (sel.empty ? sel.head > from && sel.head < to : sel.from <= to && sel.to >= from);
}
