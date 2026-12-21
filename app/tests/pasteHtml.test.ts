// Where pasted HTML goes in the visual mode (editors/pasteHtml.ts): one paragraph into the line at the cursor,
// blocks on lines of their own with blank lines to the text around.
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { pasteConverted } from '../src/editors/pasteHtml';

/** Doc with | at the cursor (or |…| around a selection), pasted → doc with | at the new cursor. */
function paste(marked: string, markdown: string, inline: boolean): string {
  const a = marked.indexOf('|'), b = marked.indexOf('|', a + 1);
  const s = EditorState.create({ doc: marked.replace(/\|/g, ''), selection: b < 0 ? { anchor: a } : { anchor: a, head: b - 1 } });
  const n = s.update(pasteConverted(s, { markdown, inline })).state;
  const p = n.selection.main.head;
  return n.doc.sliceString(0, p) + '|' + n.doc.sliceString(p);
}

assert.equal(paste('Die | wird', '**Retoure**', true), 'Die **Retoure**| wird', 'one paragraph: into the line');
assert.equal(paste('Die |alte| wird', 'neue', true), 'Die neue| wird', 'replaces the selection');
assert.equal(paste('Davor\n\n|\n\nDanach', '# T\n\n- a', false), 'Davor\n\n# T\n\n- a|\n\nDanach', 'on an empty line: in its place');
assert.equal(paste('Davor\n|\nDanach', '# T', false), 'Davor\n\n# T|\n\nDanach', 'blank lines to the text around');
assert.equal(paste('Die | wird', '# T\n\nx', false), 'Die\n\n# T\n\nx|\n\nwird', 'in the middle of a paragraph: it is split');
assert.equal(paste('|', '# T\n\nx', false), '# T\n\nx|', 'empty page');

console.log('pasteHtml: ok');
