import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bindingFromEvent, parseBinding, parseSequence, isSequence, matches, needsCodeFallback, displayKey, findConflicts, keysFor, fuzzyScore, layoutFromKey, localKey, type KeyInput } from '../src/core/keys';
import { COMMANDS, SCOPE_NAMES, commandKey } from '../src/core/commandDefs';
import { setLocale, hasMessage } from '../src/core/i18n/index';

// The display texts below are checked in German; English further down
setLocale('de');

const ev = (key: string, code: string, m: Partial<KeyInput> = {}): KeyInput =>
  ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m });
const hit = (binding: string, e: KeyInput, mac = false) => {
  const b = parseBinding(binding);
  return matches(b, e, mac) || (needsCodeFallback(e) && matches(b, e, mac, true));
};

// Notation
assert.deepEqual(parseBinding('Mod+Shift+P'), { mod: true, shift: true, alt: false, key: 'p' });
assert.deepEqual(parseBinding('+'), { mod: false, shift: false, alt: false, key: '+' });
assert.deepEqual(parseBinding('Mod++'), { mod: true, shift: false, alt: false, key: '+' });
assert.equal(parseBinding('Escape').key, 'Escape');
assert.throws(() => parseBinding('Strg+P'), /Zusatztaste/); // i18n-ok

// Letters: Shift must match
assert.ok(hit('Mod+P', ev('p', 'KeyP', { ctrlKey: true })));
assert.ok(!hit('Mod+P', ev('P', 'KeyP', { ctrlKey: true, shiftKey: true })));
assert.ok(hit('Mod+Shift+P', ev('P', 'KeyP', { ctrlKey: true, shiftKey: true })));
assert.ok(!hit('Mod+P', ev('p', 'KeyP', { ctrlKey: true, altKey: true })));
// macOS: Mod = ⌘
assert.ok(hit('Mod+P', ev('p', 'KeyP', { metaKey: true }), true));
assert.ok(!hit('Mod+P', ev('p', 'KeyP', { ctrlKey: true }), true));

// QWERTZ: Ctrl+Z is on the key "KeyY" – must not count as Ctrl+Y (redo)
const ctrlZde = ev('z', 'KeyY', { ctrlKey: true });
assert.ok(hit('Mod+Z', ctrlZde));
assert.ok(!hit('Mod+Y', ctrlZde));

// QWERTZ: Ctrl+Shift+7 produces "/" – matches Mod+Shift+7 (via the key) and Mod+/ (via the character)
const ctrlShift7de = ev('/', 'Digit7', { ctrlKey: true, shiftKey: true });
assert.ok(hit('Mod+Shift+7', ctrlShift7de));
assert.ok(hit('Mod+/', ctrlShift7de));
// US: Ctrl+/ is a key of its own and does not match Mod+Shift+7
const ctrlSlashUs = ev('/', 'Slash', { ctrlKey: true });
assert.ok(hit('Mod+/', ctrlSlashUs));
assert.ok(!hit('Mod+Shift+7', ctrlSlashUs));

// Symbols: Shift does not matter ("?" is Shift+key on both layouts)
assert.ok(hit('?', ev('?', 'Minus', { shiftKey: true })));
assert.ok(hit('?', ev('?', 'Slash', { shiftKey: true })));
assert.ok(!hit('?', ev('?', 'Minus', { shiftKey: true, ctrlKey: true })));
assert.ok(hit('Mod+#', ev('#', 'Backslash', { ctrlKey: true })));
assert.ok(hit('+', ev('+', 'BracketRight')));

// macOS: Alt changes the character, the key counts
assert.ok(hit('Alt+P', ev('π', 'KeyP', { altKey: true }), true));

// Display
assert.equal(displayKey('Mod+Shift+P', false), 'Strg+Umschalt+P'); // i18n-ok
assert.equal(displayKey('Mod+Shift+P', true), '⌘⇧P');
assert.equal(displayKey('Alt+ArrowLeft', false), 'Alt+←');
assert.equal(displayKey('Delete', false), 'Entf');

// Layouts
const shortcuts = COMMANDS.find((c) => c.id === 'app.shortcuts')!;
assert.deepEqual(keysFor(shortcuts.keys, 'de'), ['?', 'Mod+#']);
assert.deepEqual(keysFor(shortcuts.keys, 'us'), ['?', 'Mod+/']);

// No duplicate binding in the same scope, all shortcuts parseable, no duplicate ids
for (const l of ['de', 'us'] as const) {
  for (const pr of ['standard', 'vim'] as const) {
    assert.deepEqual(findConflicts(COMMANDS, l, pr), []);
    for (const c of COMMANDS) keysFor(c.keys, l, pr).forEach((k) => parseSequence(k));
  }
}

// Key sequences
assert.ok(isSequence('G H') && !isSequence('Mod+Shift+P') && !isSequence('Space'));
assert.equal(displayKey('G H', false), 'G dann H');
assert.deepEqual(findConflicts([{ id: 'a', keys: ['G'] }, { id: 'b', keys: ['G H'] }], 'de').length, 1, 'single key = start of a sequence');
assert.deepEqual(findConflicts([{ id: 'a', keys: ['G'], scope: 'tree' }, { id: 'b', keys: ['G H'] }], 'de').length, 0, 'another scope is allowed');
assert.deepEqual(findConflicts([{ id: 'a', keys: ['Mod+B'] }, { id: 'b', keys: ['Mod+b'] }], 'de').length, 1);
assert.equal(new Set(COMMANDS.map((c) => c.id)).size, COMMANDS.length);

// Recording
const rec = (key: string, code: string, m: Partial<KeyInput> = {}) => bindingFromEvent(ev(key, code, m), false);
assert.equal(rec('d', 'KeyD', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+D');
assert.equal(rec('/', 'Digit7', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+7');
assert.equal(rec('?', 'Minus', { shiftKey: true }), '?');
assert.equal(rec('F2', 'F2'), 'F2');
assert.equal(rec('ArrowLeft', 'ArrowLeft', { altKey: true, shiftKey: true }), 'Alt+Shift+ArrowLeft');
assert.equal(rec('Control', 'ControlLeft', { ctrlKey: true }), null);
assert.equal(rec(' ', 'Space'), 'Space');
assert.equal(bindingFromEvent(ev('π', 'KeyP', { altKey: true }), true), 'Alt+P');
// A recorded binding matches the same key press again
for (const [k, c, m] of [['d', 'KeyD', { ctrlKey: true, shiftKey: true }], ['/', 'Digit7', { ctrlKey: true, shiftKey: true }], ['?', 'Minus', { shiftKey: true }]] as const) {
  assert.ok(hit(rec(k, c, m)!, ev(k, c, m)), `${k} recognized again`);
}

// Fuzzy search
assert.ok(fuzzyScore('retgut', 'Retoure/Gutschrift.md') > 0);
assert.equal(fuzzyScore('xyz', 'Retoure'), -1);
assert.ok(fuzzyScore('gut', 'Gutschrift') > fuzzyScore('gut', 'Abgrenzung and Tests'));

// Lint: keys only via the command registry
const files: string[] = [];
const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p); else if (/\.(ts|vue)$/.test(e.name)) files.push(p);
});
walk('src');
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  if (!f.endsWith(path.join('core', 'commands', 'dispatch.ts'))) {
    assert.ok(!/addEventListener\(\s*['"]keydown/.test(text), `${f}: keydown listeners belong in core/commands/dispatch.ts (add the command in commandDefs.ts)`);
  }
  assert.ok(!/title="[^"]*\((Strg|Ctrl)\b/.test(text), `${f}: do not write shortcuts into tooltips by hand, use CmdButton or tip()`);
  assert.ok(!/'[^']*\((Strg|Ctrl)\+[^']*\)'/.test(text) || f.endsWith('keys.ts'), `${f}: do not write shortcuts into texts by hand, use tip()`);
}

console.log('keys: ok');

// Texts of the commands: every command has a title in the catalog, hints as well where the catalog has them
for (const c of COMMANDS) assert.notEqual(c.title, c.id, `${c.id}: title missing in the catalog (${commandKey(c.id)})`);
for (const k of ['cmdMdWidthReadable', 'cmdMdWidthWide', 'cmdMdWidthFull']) assert.ok(hasMessage(`core.${k}`));
const bold = COMMANDS.find((c) => c.id === 'md.bold')!;
assert.equal(bold.title, 'Fett'); // i18n-ok
assert.equal(SCOPE_NAMES.tree, 'Dateibaum'); // i18n-ok

// English
setLocale('en');
assert.equal(bold.title, 'Bold');
assert.equal(bold.category, 'Text');
assert.equal(COMMANDS.find((c) => c.id === 'graph.moveLeft')!.title, 'Move selected elements left');
assert.equal(COMMANDS.find((c) => c.id === 'app.quickOpen')!.hint, 'Search pages and views. With “>” commands, with “#” or “@” headings of the page.');
assert.equal(SCOPE_NAMES.tree, 'File tree');
assert.deepEqual(Object.keys(SCOPE_NAMES).slice(0, 2), ['global', 'tree']);
assert.equal(displayKey('Mod+Shift+P', false), 'Ctrl+Shift+P');
assert.equal(displayKey('Delete', false), 'Del');
assert.equal(displayKey('G H', false), 'G then H');
assert.throws(() => parseBinding('Strg+P'), /Unknown modifier/); // i18n-ok
assert.match(findConflicts([{ id: 'a', keys: ['Mod+B'] }, { id: 'b', keys: ['Mod+b'] }], 'de')[0], /twice in global: a and b/);
console.log('keys (English): ok');

// The layout from single key presses
{
  const k = (key: string, code: string, altKey = false) => layoutFromKey({ key, code, altKey });
  assert.equal(k('z', 'KeyY'), 'de');
  assert.equal(k('Z', 'KeyY'), 'de');
  assert.equal(k('y', 'KeyY'), 'us');
  assert.equal(k('#', 'Backslash'), 'de');
  assert.equal(k("'", 'Backslash'), 'de');
  assert.equal(k('-', 'Slash'), 'de');
  assert.equal(k('/', 'Slash'), 'us');
  assert.equal(k('ö', 'Semicolon'), 'de');
  assert.equal(k('a', 'KeyA'), undefined);
  assert.equal(k('\\', 'Backslash'), undefined);
  assert.equal(k('@', 'KeyQ', true), undefined);
  console.log('keys (layout from key): ok');
}

// Chrome on Linux sends Ctrl+ö as Ctrl+; (the US character): on QWERTZ the umlaut comes back, by the physical key
{
  const ev = (key: string, code: string, shiftKey = false): KeyInput => ({ key, code, ctrlKey: true, metaKey: false, altKey: false, shiftKey });
  assert.equal(localKey(ev(';', 'Semicolon'), 'de').key, 'ö'); // i18n-ok
  assert.equal(localKey(ev(':', 'Semicolon', true), 'de').key, 'Ö'); // i18n-ok
  assert.equal(localKey(ev("'", 'Quote'), 'de').key, 'ä'); // i18n-ok
  assert.equal(localKey(ev('[', 'BracketLeft'), 'de').key, 'ü'); // i18n-ok
  assert.equal(localKey(ev('-', 'Minus'), 'de').key, 'ß'); // i18n-ok
  assert.equal(localKey(ev(';', 'Semicolon'), 'us').key, ';', 'QWERTY keeps its semicolon');
  assert.equal(localKey(ev('-', 'Slash'), 'de').key, '-', 'the real minus of QWERTZ stays');
  assert.ok(matches(parseBinding('Mod+ö'), localKey(ev(';', 'Semicolon'), 'de'), false)); // i18n-ok
  assert.equal(bindingFromEvent(localKey(ev(';', 'Semicolon'), 'de'), false), 'Mod+ö'); // i18n-ok
  console.log('keys (umlauts with Ctrl): ok');
}
