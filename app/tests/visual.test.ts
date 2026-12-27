// The visual mode (editors/visual.ts): cursor steps over hidden Markdown, deleting, Enter, line prefixes and the
// guards around blocks, on a plain EditorState. The drawing itself is checked in the browser (visualBrowser.test.ts).
import assert from 'node:assert/strict';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { langExt } from '../src/editors/cm';
import { hiddenSyntax, linePrefix } from '../src/editors/hiddenSyntax';
import { remoteCursors, setPeers } from '../src/editors/remoteCursors';
import { backspaceAt, deleteAt, enterAt, guards, isVisual, settle, stepLeft, stepRight, visualEditing } from '../src/editors/visual';

function make(doc: string, at = 0, visual = true): EditorState {
  const s = EditorState.create({ doc, selection: { anchor: at }, extensions: [langExt('md'), visual ? visualEditing() : []] });
  ensureSyntaxTree(s, s.doc.length, 5000);
  return s;
}
/** The text with | at the cursor after applying `spec`. */
function apply(state: EditorState, spec: TransactionSpec | null): string {
  assert.ok(spec, 'a change');
  const s = state.update(spec!).state;
  const p = s.selection.main.head;
  return `${s.doc.sliceString(0, p)}|${s.doc.sliceString(p)}`;
}
/** Doc with | marking the cursor → state. */
function at(marked: string): [EditorState, number] {
  const p = marked.indexOf('|');
  const s = make(marked.slice(0, p) + marked.slice(p + 1), p);
  return [s, p];
}
const show = (s: EditorState, p: number) => `${s.doc.sliceString(0, p)}|${s.doc.sliceString(p)}`;

// --- What is hidden ----------------------------------------------------------------------------
{
  const s = make('# Titel\n\nEin **fettes** und [Link](a.md) \\* x\n\n> - [ ] Aufgabe\n');
  const kinds = hiddenSyntax(s, 0, s.doc.length, { visual: true }).map((h) => `${h.kind}:${s.doc.sliceString(h.from, h.to)}`);
  assert.deepEqual(kinds, ['hide:# ', 'hide:**', 'hide:**', 'hide:[', 'hide:]', 'hide:(', 'hide:a.md', 'hide:)', 'hide:\\', 'hide:> ', 'task:- [ ] ']);
  // The Markdown mode keeps escapes and shows nothing hidden on the active lines
  const md = hiddenSyntax(s, 0, s.doc.length, { active: (p) => s.doc.lineAt(p).number === 1 }).map((h) => s.doc.sliceString(h.from, h.to));
  assert.ok(!md.includes('# ') && !md.includes('\\'));
  assert.ok(isVisual(s) && !isVisual(make('x', 0, false)));
}

// --- Prefixes ----------------------------------------------------------------------------------
{
  const s = make('## Kopf\n> > Zitat\n  - innen\n1. eins\n- [x] fertig\n\n```\n# kein Kopf\n```\n');
  const pre = (n: number) => { const l = s.doc.line(n); const p = linePrefix(s, l); return [s.doc.sliceString(l.from, p.end), p.pieces.map((x) => x.kind).join(',')]; };
  assert.deepEqual(pre(1), ['## ', 'heading']);
  assert.deepEqual(pre(2), ['> > ', 'quote,quote']);
  assert.deepEqual(pre(4), ['1. ', 'list']);
  assert.deepEqual(pre(5), ['- [x] ', 'task']);
  assert.deepEqual(pre(8), ['', ''], 'no prefix in a code block');
}

// --- Moving ------------------------------------------------------------------------------------
{
  const doc = 'ab **cd** e\n# Titel';
  const s = make(doc);
  const walk: string[] = [];
  for (let p = 0, i = 0; i < 12; i++) {
    walk.push(show(s, p).split('\n')[0]);
    const q = stepRight(s, p);
    if (q === p) break;
    p = q;
  }
  // Coming from the left the cursor stops inside the bold word, the next step crosses the hidden ** for free
  assert.deepEqual(walk.slice(0, 9), ['|ab **cd** e', 'a|b **cd** e', 'ab| **cd** e', 'ab |**cd** e', 'ab **c|d** e', 'ab **cd|** e', 'ab **cd** |e', 'ab **cd** e|', 'ab **cd** e']);
  // From the line end to the text of the heading, not before its #
  assert.equal(stepRight(s, doc.indexOf('\n')), doc.indexOf('Titel'));
  // Back: from the heading text to the end of the line before; coming from the right the cursor stays outside the bold
  assert.equal(stepLeft(s, doc.indexOf('Titel')), doc.indexOf('\n'));
  assert.equal(show(s, stepLeft(s, doc.indexOf('e'))).split('\n')[0], 'ab **cd**| e');
  assert.equal(show(s, stepLeft(s, doc.indexOf('cd') + 2 + 2)).split('\n')[0], 'ab **c|d** e', 'from after ** one visible character back');
}

// --- Settling: prefixes, hidden characters, code fences ---------------------------------------
{
  const doc = 'Text\n\n```js\ncode\n```\n\n# Kopf [x](y.md)\n';
  const s = make(doc);
  const gs = guards(s);
  const fence = doc.indexOf('```js');
  assert.equal(settle(s, gs, fence + 2, true), doc.indexOf('code'), 'on the opening fence, going down: the first code line');
  assert.equal(settle(s, gs, fence + 2, false), fence, 'going up: before the block');
  const close = doc.indexOf('```\n\n#');
  assert.equal(settle(s, gs, close + 1, true), close + 4, 'closing fence, going down: the line after');
  assert.equal(settle(s, gs, close + 1, false), close - 1, 'going up: end of the last code line');
  const head = doc.indexOf('# Kopf');
  assert.equal(settle(s, gs, head, true), head + 2, 'never before the #');
  const url = doc.indexOf('y.md');
  assert.equal(settle(s, gs, url + 1, true), doc.indexOf(')') + 1);
  assert.equal(settle(s, gs, url + 1, false), doc.indexOf('](') );
  // The transaction filter does it for every selection
  const moved = s.update({ selection: { anchor: head } }).state.selection.main.head;
  assert.equal(moved, head + 2);
  // In the Markdown mode nothing moves
  assert.equal(make(doc, 0, false).update({ selection: { anchor: head } }).state.selection.main.head, head);
}

// --- Backspace and Delete ----------------------------------------------------------------------
{
  let [s, p] = at('ab **c|** d');
  assert.equal(apply(s, backspaceAt(s, p)), 'ab | d', 'the last letter takes its ** along');
  [s, p] = at('ab **cd**| e');
  assert.equal(apply(s, backspaceAt(s, p)), 'ab **c|** e', 'over the hidden ** to the visible d');
  [s, p] = at('ab |**c** d');
  assert.equal(apply(s, deleteAt(s, p)), 'ab | d');
  [s, p] = at('[L|](x.md) y');
  assert.equal(apply(s, backspaceAt(s, p)), '| y', 'a link without text goes');
  [s, p] = at('Davor\n# |Kopf');
  assert.equal(apply(s, backspaceAt(s, p)), 'Davor\n\n|Kopf', 'heading → paragraph of its own');
  [s, p] = at('- a\n- |b');
  assert.equal(apply(s, backspaceAt(s, p)), '- a\n\n|b');
  [s, p] = at('> > |x');
  assert.equal(apply(s, backspaceAt(s, p)), '> |x', 'one quote level');
  [s, p] = at('Eins\n\n|Zwei');
  assert.equal(apply(s, backspaceAt(s, p)), 'Eins|Zwei', 'paragraphs join');
  [s, p] = at('Eins|\n\n- Zwei');
  assert.equal(apply(s, deleteAt(s, p)), 'Eins|Zwei', 'the list marker goes with the join');
  [s, p] = at('a **b**\n\n**|c** d');
  assert.equal(apply(s, backspaceAt(s, p)), 'a **b|c** d', 'Enter undone by Backspace: one bold word again');
  [s, p] = at('a **b|**\n\n**c** d');
  assert.equal(apply(s, deleteAt(s, p)), 'a **b|c** d');
  // Next to a code block nothing is deleted, so its fences stay whole
  [s, p] = at('```\nx\n```\n|y');
  assert.equal(apply(s, backspaceAt(s, p)), '```\nx\n```\n|y');
  [s, p] = at('```\n|x\n```');
  assert.equal(apply(s, backspaceAt(s, p)), '```\n|x\n```');
  [s, p] = at('```\nx|y\n```');
  assert.equal(backspaceAt(s, p), null, 'inside code the ordinary Backspace');
}

// --- Enter -------------------------------------------------------------------------------------
{
  let [s, p] = at('ab **c|d** e');
  assert.equal(apply(s, enterAt(s, p)), 'ab **c**\n\n**|d** e', 'the bold continues in the new paragraph');
  [s, p] = at('# Ti|tel');
  assert.equal(apply(s, enterAt(s, p)), '# Ti\n\n|tel');
  [s, p] = at('# |Titel');
  assert.equal(apply(s, enterAt(s, p)), '\n\n# |Titel', 'at the start: a paragraph above');
  [s, p] = at('x **ab|**');
  assert.equal(apply(s, enterAt(s, p)), 'x **ab**\n\n|', 'at the end: no empty ****');
  [s, p] = at('[Li|nk](a.md) x');
  assert.equal(apply(s, enterAt(s, p)), '[Link](a.md)\n\n| x', 'a link is not split');
  [s, p] = at('- a|');
  assert.equal(enterAt(s, p), null, 'lists: the Markdown keymap continues them');
  [s, p] = at('x\n\n|```\nc\n```');
  assert.equal(apply(s, enterAt(s, p)), 'x\n\n|\n\n```\nc\n```', 'before a code block: an empty paragraph above it');
}

// --- Typing at a block edge --------------------------------------------------------------------
{
  const [s, p] = at('x\n\n|```\nc\n```');
  const typed = s.update({ changes: { from: p, insert: 'n' }, selection: EditorSelection.cursor(p + 1), userEvent: 'input.type' }).state;
  assert.equal(typed.doc.toString(), 'x\n\nn\n\n```\nc\n```', 'a new paragraph, the fence stays whole');
  assert.equal(typed.selection.main.head, p + 1);
  const [e, q] = at('```\nc\n```|');
  const after = e.update({ changes: { from: q, insert: 'n' }, selection: EditorSelection.cursor(q + 1), userEvent: 'input.type' }).state;
  assert.equal(after.doc.toString(), '```\nc\n```\n\nn');
}

// --- Cursors of others -------------------------------------------------------------------------
{
  // Drawing them asks the guards, and the guards ask the decorations: the cursors must not be one of those a state
  // computes, else "Cyclic dependency" and nobody shows (e2e/together.mjs of the hub checks the drawing)
  const s = EditorState.create({ doc: 'x\n\n```\nc\n```', extensions: [langExt('md'), visualEditing(), remoteCursors()] });
  ensureSyntaxTree(s, s.doc.length, 5000);
  const ben = { client: 'c', user: 'u', name: 'Ben', color: 1, ranges: [{ anchor: 1, head: 1 }] };
  const shown = s.update({ effects: setPeers.of([ben]) }).state;
  assert.doesNotThrow(() => settle(shown, guards(shown), 1, true));
}

console.log('visual: ok');
