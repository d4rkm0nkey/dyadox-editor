// Vim mode: Ctrl rule and clipboard (docs/19-vim-modus.md)
import assert from 'node:assert/strict';
import { ctrlOwner, pickPaste, writesClipboard, blockAction, verticalKey, BLOCK_KEYS, VIM_CTRL_KEYS, type VimMode } from '../src/editors/vimPolicy';
import { COMMANDS } from '../src/core/commandDefs';
import { keysFor, parseBinding } from '../src/core/keys';

const ctrl = (key: string, m: Partial<{ altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) =>
  ({ key, ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, ...m });
const modes: VimMode[] = ['normal', 'visual', 'insert'];

// Ctrl+V: always the browser (real paste), in every mode
for (const m of modes) assert.equal(ctrlOwner(ctrl('v'), m), 'browser', m);
// Ctrl+X: visual mode cut, normal mode Vim (decrement number), insert mode browser
assert.equal(ctrlOwner(ctrl('x'), 'visual'), 'browser');
assert.equal(ctrlOwner(ctrl('x'), 'normal'), 'vim');
assert.equal(ctrlOwner(ctrl('x'), 'insert'), 'browser');
// Ctrl+C is handled by the library itself (copies with a selection, otherwise Esc): no special treatment
for (const m of modes) assert.equal(ctrlOwner(ctrl('c'), m), null, m);
// Vim keys in normal/visual mode, the app in insert mode
for (const k of ['b', 'i', 'e', 'f', 'd', 'u', 'o', 'a', 'r']) {
  assert.equal(ctrlOwner(ctrl(k), 'normal'), 'vim', k);
  assert.equal(ctrlOwner(ctrl(k), 'visual'), 'vim', k);
  assert.equal(ctrlOwner(ctrl(k), 'insert'), null, k);
}
// The app stays responsible
for (const k of ['s', 'z', 'y', 'p', 'k']) for (const m of modes) assert.equal(ctrlOwner(ctrl(k), m), null, `${k} ${m}`);
// With Shift/Alt/⌘ or without Ctrl: no special rule
assert.equal(ctrlOwner(ctrl('B', { shiftKey: true }), 'normal'), null);
assert.equal(ctrlOwner(ctrl('v', { altKey: true }), 'normal'), null); // Ctrl+Alt+V = block selection in Vim
assert.equal(ctrlOwner({ ...ctrl('v'), ctrlKey: false, metaKey: true }, 'normal'), null);
assert.equal(ctrlOwner({ ...ctrl('b'), ctrlKey: false }, 'normal'), null);
// Upper case letter with caps lock
assert.equal(ctrlOwner(ctrl('V'), 'normal'), 'browser');

// The only global app shortcuts with Ctrl alone that Vim takes over in normal mode are the intended ones
const taken = new Set<string>();
for (const d of COMMANDS) {
  if (d.scope && d.scope !== 'global' && d.scope !== 'editor.md') continue;
  for (const k of keysFor(d.keys, 'de')) {
    if (/\s/.test(k)) continue;
    const b = parseBinding(k);
    if (b.mod && !b.shift && !b.alt && (VIM_CTRL_KEYS as readonly string[]).includes(b.key.toLowerCase())) taken.add(`${k} → ${d.id}`);
  }
}
assert.deepEqual([...taken].sort(), ['Mod+B → md.bold', 'Mod+E → md.code', 'Mod+F → editor.find', 'Mod+I → md.italic'].sort());

// Clipboard: new (foreign) wins, ending with \n = linewise
const reg = { text: 'from Vim\n', linewise: true };
assert.deepEqual(pickPaste('foreign', 'from Vim\n', reg), { text: 'foreign', linewise: false, fromClipboard: true });
assert.deepEqual(pickPaste('line\n', null, reg), { text: 'line\n', linewise: true, fromClipboard: true });
assert.deepEqual(pickPaste('from Vim\n', 'from Vim\n', reg), { ...reg, fromClipboard: false });
assert.deepEqual(pickPaste(null, null, reg), { ...reg, fromClipboard: false });
assert.deepEqual(pickPaste('', null, reg), { ...reg, fromClipboard: false });

// What writes to the clipboard (unnamedplus)?
assert.equal(writesClipboard(undefined, 'yank', false), true);
assert.equal(writesClipboard('"', 'yank', false), true);
assert.equal(writesClipboard(undefined, 'delete', true), true);
assert.equal(writesClipboard(undefined, 'delete', false), false);
assert.equal(writesClipboard(undefined, 'change', false), false);
assert.equal(writesClipboard('_', 'yank', true), false);
assert.equal(writesClipboard('a', 'yank', true), false);
assert.equal(writesClipboard('+', 'delete', false), true);

// Views: j/k stop there, letters trigger buttons
const key = (k: string, m: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) =>
  ({ key: k, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });
assert.equal(verticalKey(key('j')), 1);
assert.equal(verticalKey(key('ArrowDown')), 1);
assert.equal(verticalKey(key('k')), -1);
assert.equal(verticalKey(key('ArrowUp')), -1);
assert.equal(verticalKey(key('J', { shiftKey: true })), null); // J = join lines
assert.equal(verticalKey(key('j', { ctrlKey: true })), null);
assert.equal(blockAction(key('e')), 'edit');
assert.equal(blockAction(key('Enter')), 'edit');
assert.equal(blockAction(key('s')), 'src');
assert.equal(blockAction(key('f')), 'full');
assert.equal(blockAction(key('x')), 'export');
assert.equal(blockAction(key('E', { shiftKey: true })), null);
assert.equal(blockAction(key('x', { ctrlKey: true })), null);
assert.equal(blockAction(key('d')), null); // dd etc. stay with Vim
// Every button has its own letter, none of them is j/k/h/l
const letters = Object.values(BLOCK_KEYS);
assert.equal(new Set(letters).size, letters.length);
for (const l of letters) assert.ok(!'hjkl'.includes(l), l);

console.log('vim: ok');
