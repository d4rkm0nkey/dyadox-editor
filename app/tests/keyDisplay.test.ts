// What the key display shows for key presses (src/core/keyDisplay.ts): text as one piece, shortcuts as keys.
import assert from 'node:assert/strict';
import { addKey, type KeyEntry } from '../src/core/keyDisplay';

type Mods = { ctrl?: boolean; alt?: boolean; shift?: boolean; code?: string; altGraph?: boolean };
const press = (list: KeyEntry[], key: string, typing: boolean, m: Mods = {}) =>
  addKey(list, { key, code: m.code ?? '', ctrlKey: !!m.ctrl, metaKey: false, altKey: !!m.alt, shiftKey: !!m.shift }, false, typing, m.altGraph);
const show = (list: KeyEntry[]) => list.map((k) => (k.text ?? k.binding) + (k.count > 1 ? `×${k.count}` : ''));

// Text grows in one entry; a special key ends it
let l: KeyEntry[] = [];
for (const c of 'Hi ü') l = press(l, c, true, { shift: c === 'H' });
l = press(l, 'Enter', true);
l = press(l, 'a', true);
assert.deepEqual(show(l), ['Hi ü', 'Enter', 'a']);

// Outside a text field a letter is a key; repeated keys are counted
l = press(press([], 'g', false), 'h', false);
assert.deepEqual(show(l), ['G', 'H']);
l = press(press(press([], 'ArrowDown', false), 'ArrowDown', false), 'ArrowDown', false);
assert.deepEqual(show(l), ['ArrowDown×3']);

// Shortcuts are keys also while typing; modifiers alone and dead keys show nothing
l = press([], 'Control', true, { ctrl: true });
l = press(l, 'Dead', true);
assert.deepEqual(l, []);
l = press(l, 'P', true, { ctrl: true, shift: true, code: 'KeyP' });
assert.deepEqual(show(l), ['Mod+Shift+P']);

// AltGr types a character, also where it reports Ctrl+Alt
assert.deepEqual(show(press([], '@', true, { ctrl: true, alt: true, altGraph: true, code: 'KeyQ' })), ['@']);

// Long text keeps its end, the list its last four entries with unique ids
l = [];
for (let i = 0; i < 50; i++) l = press(l, String(i % 10), true);
assert.equal(l[0].text!.length, 32);
assert.ok(l[0].text!.startsWith('…') && l[0].text!.endsWith('789'));
l = [];
for (const k of ['a', 'b', 'c', 'd', 'e', 'f']) l = press(l, k, false);
assert.deepEqual(show(l), ['C', 'D', 'E', 'F']);
assert.equal(new Set(l.map((k) => k.id)).size, 4);

console.log('keyDisplay ok');
