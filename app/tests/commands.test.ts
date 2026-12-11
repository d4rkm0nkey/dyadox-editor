// Commands at runtime without a browser: registering and running handlers (the last one wins, `enabled` decides),
// "recently used", the shortcuts in effect (layout, preset, custom bindings) and their display, overlays that lock
// the keys (pushModal) and the recently opened files. All through the public module core/commands.
import assert from 'node:assert/strict';
import { setLocale } from '../src/core/i18n/index';
import {
  bindCommand, useCommands, hasHandler, canRun, runCommand, defineCommands, commandDef, allCommands,
  bindingsOf, shortcut, tip, formatBinding, isCustomized, userKeys, kb, preset, setLayout, setPreset,
  vimSettings, setVim, recent, tips, setTips, noteRecentFile, recentFiles, pushModal, modalOpen, currentConflicts,
} from '../src/core/commands';

setLocale('en');

// --- Registry ----------------------------------------------------------------------------------
defineCommands([{ id: 'test.one', title: 'One', category: 'Test', keys: ['Mod+Alt+1'] }, { id: 'test.hidden', title: 'Hidden', category: 'Test', palette: false }]);
assert.equal(commandDef('test.one')?.title, 'One', 'defineCommands adds definitions');
assert.ok(allCommands().some((d) => d.id === 'test.hidden'), 'allCommands lists them');
assert.ok(allCommands().some((d) => d.id === 'app.toggleTree'), 'and the built-in ones');

assert.ok(!hasHandler('test.one') && !canRun('test.one'), 'without a handler nothing runs');
assert.equal(runCommand('test.one'), false, 'runCommand without a handler returns false');
const calls: string[] = [];
const offA = bindCommand('test.one', (arg) => { calls.push(`a:${String(arg)}`); });
assert.ok(hasHandler('test.one') && canRun('test.one'));
assert.equal(runCommand('test.one', 1), true);
let enabled = false;
const offB = bindCommand('test.one', () => { calls.push('b'); }, () => enabled);
assert.equal(canRun('test.one'), false, 'the last handler decides, also when it is disabled');
assert.equal(runCommand('test.one'), false, 'a disabled handler does not run');
enabled = true;
runCommand('test.one');
offB();
offB(); // twice changes nothing
runCommand('test.one', 2);
assert.deepEqual(calls, ['a:1', 'b', 'a:2'], 'the last handler wins; unbinding it gives the turn back');
offA();
assert.ok(!hasHandler('test.one'), 'unbinding the last handler removes the command');

// useCommands outside a component returns its unbind function
const off = useCommands({ 'test.one': () => calls.push('c'), 'test.hidden': { run: () => calls.push('h'), enabled: () => true } });
assert.ok(hasHandler('test.one') && hasHandler('test.hidden'));
off();
assert.ok(!hasHandler('test.one') && !hasHandler('test.hidden'), 'the function of useCommands unbinds all');

// Recently used: commands of the palette, the newest first, without doubles; palette: false is not noted
const offR = useCommands({ 'test.one': () => {}, 'test.hidden': () => {} });
runCommand('test.hidden');
assert.ok(!recent.commands.includes('test.hidden'), 'palette: false is not noted');
runCommand('test.one');
runCommand('test.one');
assert.equal(recent.commands[0], 'test.one');
assert.equal(recent.commands.filter((x) => x === 'test.one').length, 1, 'no doubles');
for (let i = 0; i < 14; i++) { defineCommands([{ id: `test.r${i}`, title: `R${i}`, category: 'Test' }]); bindCommand(`test.r${i}`, () => {}); runCommand(`test.r${i}`); }
assert.equal(recent.commands.length, 12, 'at most 12');
offR();

// --- Shortcuts in effect -------------------------------------------------------------------------
setLayout('us');
assert.equal(kb.layout, 'us');
setPreset('standard');
assert.equal(preset.value, 'standard');
assert.deepEqual(bindingsOf('app.toggleTree'), ['Mod+Shift+B']);
assert.deepEqual(bindingsOf('test.hidden'), [], 'no keys: no bindings');
assert.equal(shortcut('test.hidden'), '', 'no shortcut: empty');
assert.equal(shortcut('app.toggleTree'), formatBinding('Mod+Shift+B'), 'shortcut shows the first binding');
assert.equal(tip('app.toggleTree', 'Tree'), `Tree (${formatBinding('Mod+Shift+B')})`, 'tip: title and shortcut');
assert.equal(tip('test.hidden'), 'Hidden', 'tip without shortcut: only the title');
assert.equal(tip('test.unknown'), 'test.unknown', 'tip of an unknown command: its id');
// The Vim preset adds hjkl to the arrow selection
assert.ok(!bindingsOf('graph.selectLeft').includes('H'));
setPreset('vim');
assert.ok(bindingsOf('graph.selectLeft').includes('H'), 'Vim preset: H selects to the left');
assert.equal(vimSettings.on, true, 'choosing the Vim preset switches on the Vim mode');
setPreset('standard');
setVim(false);
assert.equal(vimSettings.on, false);

// Custom bindings: add, remove one, remove all
userKeys.list = [{ key: 'Mod+Alt+T', command: 'app.toggleTree' }];
assert.deepEqual(bindingsOf('app.toggleTree'), ['Mod+Shift+B', 'Mod+Alt+T'], 'a custom binding is added');
assert.ok(isCustomized('app.toggleTree') && !isCustomized('md.bold'));
userKeys.list = [{ key: 'mod+shift+b', command: '-app.toggleTree' }];
assert.deepEqual(bindingsOf('app.toggleTree'), [], 'removing compares without case');
userKeys.list = [{ key: '', command: '-app.toggleTree' }, { key: 'F7', command: 'app.toggleTree' }];
assert.deepEqual(bindingsOf('app.toggleTree'), ['F7'], 'an empty key removes all defaults, then the new one');
userKeys.list = [{ key: 'Mod+Shift+B', command: 'app.focusTree' }];
assert.ok(currentConflicts().some((c) => c.includes('Mod+Shift+B') || c.includes(formatBinding('Mod+Shift+B'))), `a custom binding that collides is reported (${currentConflicts().join(' | ')})`);
userKeys.list = [];
assert.deepEqual(currentConflicts(), [], 'the built-in bindings do not collide');

// Tips can be switched off
setTips(false);
assert.equal(tips.on, false);
setTips(true);
assert.equal(tips.on, true);

// --- Overlays lock the keys ----------------------------------------------------------------------
assert.equal(modalOpen.value, false);
const closeA = pushModal('palette');
const closeB = pushModal('fullscreen');
assert.equal(modalOpen.value, true);
closeA();
closeA();
assert.equal(modalOpen.value, true, 'closing one overlay keeps the other');
closeB();
assert.equal(modalOpen.value, false, 'all closed');

// --- Recently opened files -------------------------------------------------------------------------
noteRecentFile('a.md');
noteRecentFile('b.md');
noteRecentFile('a.md');
assert.deepEqual(recentFiles().slice(0, 2), ['a.md', 'b.md'], 'newest first, without doubles');
for (let i = 0; i < 20; i++) noteRecentFile(`f${i}.md`);
assert.equal(recentFiles().length, 15, 'at most 15');

console.log('commands: ok');
process.exit(0);
