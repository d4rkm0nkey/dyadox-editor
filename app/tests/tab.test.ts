// Tab in the Markdown editor: indents in lists and code blocks, otherwise passes the focus on
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { langExt, markdownTab } from '../src/editors/cm';

const doc = [
  '# Title',         // 1
  '',
  'Some text.',      // 3
  '',
  '- one',           // 5
  '  - two',         // 6
  '',
  '```js',           // 8
  'let a = 1;',      // 9
  '',                // 10
  '```',
  '',
  '    indented',    // 13
].join('\n');

function run(text: string, line: number, shift = false, toLine = line) {
  let state = EditorState.create({ doc: text, extensions: langExt('md') });
  state = state.update({ selection: { anchor: state.doc.line(line).from, head: state.doc.line(toLine).to } }).state;
  const view = { state, dispatch: (tr: Transaction) => { state = tr.state; } } as unknown as EditorView;
  const handled = (shift ? markdownTab.shift! : markdownTab.run!)(view);
  return { handled, state };
}
function press(line: number, shift = false) {
  const { handled, state } = run(doc, line, shift);
  return { handled, text: state.doc.line(line).text };
}
// Lists: Tab nests under the preceding item (indent = width of its mark), Shift+Tab goes back to the parent item
const tab = (text: string, line: number, shift = false, toLine = line) => run(text, line, shift, toLine).state.doc.toString();
const lines = (...l: string[]) => l.join('\n');

assert.deepEqual(press(1), { handled: false, text: '# Title' });
assert.deepEqual(press(3), { handled: false, text: 'Some text.' });
assert.deepEqual(press(1, true), { handled: false, text: '# Title' });
assert.deepEqual(press(5), { handled: true, text: '  - one' });
assert.deepEqual(press(6, true), { handled: true, text: '- two' });
assert.deepEqual(press(9), { handled: true, text: '  let a = 1;' });
assert.deepEqual(press(10), { handled: true, text: '  ' });
assert.deepEqual(press(13), { handled: true, text: '      indented' });

// a new ordered sublist restarts at 1 (only "1." may interrupt the parent's paragraph)
assert.equal(tab(lines('1. a', '2. b'), 2), lines('1. a', '   1. b'));
assert.equal(tab(lines('10. a', '11. b'), 2), lines('10. a', '    1. b'));
assert.equal(tab(lines('1) a', '2) b'), 2), lines('1) a', '   1) b'));
assert.equal(tab(lines('1. a', '- b'), 2), lines('1. a', '   - b'));
assert.equal(tab(lines('- a', '1. b'), 2), lines('- a', '  1. b'));
assert.equal(tab(lines('- [ ] a', '- [ ] b'), 2), lines('- [ ] a', '  - [ ] b'));
assert.equal(tab(lines('1. a', '   1. b', '   2. c'), 3), lines('1. a', '   1. b', '      1. c'));
assert.equal(tab(lines('1. a', '   1. b', '2. c'), 3), lines('1. a', '   1. b', '   2. c'));
assert.equal(tab(lines('1. a', '2. b', '   1. c', '3. d'), 2, false, 3), lines('1. a', '   1. b', '      1. c', '3. d'));
assert.equal(tab(lines('1. a', '   1. b', '      1. c'), 3, true), lines('1. a', '   1. b', '   1. c'));
assert.equal(tab(lines('1. a', '   1. b'), 2, true), lines('1. a', '1. b'));
assert.equal(tab(lines('1. a'), 1, true), '1. a');

console.log('tab: ok');
