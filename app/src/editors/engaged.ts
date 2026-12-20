// "Has the user already worked with the cursor?" – shared by all renderings of the live preview.
//
// On opening, the cursor is at the start of the text. Without this distinction a code block, a table or an
// image at the very start of the page showed the raw text right away. Therefore such a block only counts as
// "touched" once the user moves the cursor, types or clicks. (The Markdown of the cursor line, e.g. the "#" of a
// heading, shows as soon as the editor has the focus: livePreview.ts, inlineDecorations.) Programmatic
// setting (jump from the search, opening the page) does not count.
import { StateEffect, StateField, type EditorState, type Extension, type Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

const engage = StateEffect.define<null>();

const USER_EVENTS = ['select', 'input', 'delete', 'move', 'undo', 'redo'];

const engagedField = StateField.define<boolean>({
  create: () => false,
  update: (v, tr: Transaction) => v || tr.effects.some((e) => e.is(engage)) || USER_EVENTS.some((u) => tr.isUserEvent(u)),
});

/** true as soon as the user has used the cursor (without the extension: always true, as before). */
export function isEngaged(state: EditorState): boolean {
  return state.field(engagedField, false) ?? true;
}

/** Did "untouched" turn into "touched" in this step? (recompute decorations) */
export function engagedChanged(tr: { startState: EditorState; state: EditorState }): boolean {
  return isEngaged(tr.startState) !== isEngaged(tr.state);
}

function markEngaged(view: EditorView) {
  if (!isEngaged(view.state)) view.dispatch({ effects: engage.of(null) });
}

/**
 * Field plus events that do not arrive as a transaction with a user event (e.g. Vim motions):
 * a mouse button in the text or a key without Ctrl/Alt/Meta (except Esc and Tab) counts as use.
 */
export function engagement(): Extension {
  return [
    engagedField,
    EditorView.domEventHandlers({
      mousedown: (_e, view) => { markEngaged(view); return false; },
      keydown: (e, view) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Escape' || e.key === 'Tab' || e.key === 'Shift') return false;
        markEngaged(view);
        return false;
      },
    }),
  ];
}
