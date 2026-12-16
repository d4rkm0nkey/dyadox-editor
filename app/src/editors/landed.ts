// Where a jump landed (outline, #links, search hits on a heading): the line gets the class `sd-landed` for its short
// highlight (a 600 ms CSS animation, theme/app.css), which is dropped on animationend. A line decoration, so it
// survives CodeMirror drawing the line anew. The jump itself is instant; nothing waits for the highlight.
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

const land = StateEffect.define<number | null>();

const landedField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(land)) return e.value === null ? Decoration.none : Decoration.set([Decoration.line({ class: 'sd-landed' }).range(e.value)]);
    }
    return deco.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

const dropWhenDone = EditorView.domEventHandlers({
  animationend(e, view) {
    if (e.animationName === 'sd-landed' && view.state.field(landedField).size) view.dispatch({ effects: land.of(null) });
  },
});

export function landedHighlight() {
  return [landedField, dropWhenDone];
}

/** Highlight the line at `pos` briefly. Landing on a highlighted line again starts the highlight anew (a frame later). */
export function markLanded(view: EditorView, pos: number) {
  const from = view.state.doc.lineAt(pos).from;
  if (!view.state.field(landedField, false)) return;
  if (!view.state.field(landedField).size) { view.dispatch({ effects: land.of(from) }); return; }
  view.dispatch({ effects: land.of(null) });
  requestAnimationFrame(() => view.dispatch({ effects: land.of(from) }));
}
