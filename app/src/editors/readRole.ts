// Read mode for assistive technology: the page is a document to read, not a text box to type in. Screen readers
// then use their browse mode (headings with H, links, lists) instead of the edit mode of a text field.
// CodeMirror always sets the attributes of a text box on its content; those that are not allowed on a document
// are taken away while the read mode is on and put back afterwards.
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

const TEXTBOX_ONLY = ['aria-multiline', 'aria-readonly', 'aria-autocomplete', 'aria-placeholder'];

const stripTextboxAttrs = ViewPlugin.fromClass(class {
  saved = new Map<string, string>();
  dead = false;
  // CodeMirror writes its attributes after the plugins: strip once it is done
  constructor(readonly view: EditorView) { queueMicrotask(() => this.strip()); }
  update() { queueMicrotask(() => this.strip()); }
  strip() {
    if (this.dead) return;
    const el = this.view.contentDOM;
    for (const name of TEXTBOX_ONLY) {
      const v = el.getAttribute(name);
      if (v === null) continue;
      // aria-readonly belongs to the read mode itself, CodeMirror removes it again on its own
      if (name !== 'aria-readonly') this.saved.set(name, v);
      el.removeAttribute(name);
    }
  }
  destroy() {
    this.dead = true;
    // CodeMirror only writes attributes that changed, so it would not set these again by itself
    for (const [name, v] of this.saved) this.view.contentDOM.setAttribute(name, v);
  }
});

/**
 * Extension for the read mode: the content as document. It stays focusable (CodeMirror takes the tab stop away from
 * content that cannot be edited), so the arrow keys scroll it and the app's shortcuts know which page is meant.
 */
export function readRole(): Extension {
  return [EditorView.contentAttributes.of({ role: 'document', tabindex: '0' }), stripTextboxAttrs];
}
