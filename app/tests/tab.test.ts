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

function press(line: number, shift = false) {
  let state = EditorState.create({ doc, extensions: langExt('md') });
  state = state.update({ selection: { anchor: state.doc.line(line).to } }).state;
  const view = { state, dispatch: (tr: Transaction) => { state = tr.state; } } as unknown as EditorView;
  const handled = (shift ? markdownTab.shift! : markdownTab.run!)(view);
  return { handled, text: state.doc.line(line).text };
}

assert.deepEqual(press(1), { handled: false, text: '# Title' });
assert.deepEqual(press(3), { handled: false, text: 'Some text.' });
assert.deepEqual(press(1, true), { handled: false, text: '# Title' });
assert.deepEqual(press(5), { handled: true, text: '  - one' });
assert.deepEqual(press(6, true), { handled: true, text: '- two' });
assert.deepEqual(press(9), { handled: true, text: '  let a = 1;' });
assert.deepEqual(press(10), { handled: true, text: '  ' });
assert.deepEqual(press(13), { handled: true, text: '      indented' });

console.log('tab: ok');
