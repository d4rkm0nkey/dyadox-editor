// Toolbar and link window of the visual mode (editors/visualFormat.ts) on a plain EditorState: what applies at the
// cursor, the paragraph format, bold and the like as in Word, and links.
import assert from 'node:assert/strict';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { langExt } from '../src/editors/cm';
import { activeFormats, blockFormat, linkAt, makeLink, removeLink, setBlockFormat, setLinkTarget, toggleFormat } from '../src/editors/visualFormat';

/** Doc with | at the cursor (or |…| around a selection) → state. */
function at(marked: string): EditorState {
  const a = marked.indexOf('|'), b = marked.indexOf('|', a + 1);
  const doc = marked.replace(/\|/g, '');
  const s = EditorState.create({ doc, selection: b < 0 ? { anchor: a } : { anchor: a, head: b - 1 }, extensions: [langExt('md')] });
  ensureSyntaxTree(s, s.doc.length, 5000);
  return s;
}
function apply(s: EditorState, spec: TransactionSpec | null): string {
  assert.ok(spec, 'a change');
  const n = s.update(spec!).state;
  const r = n.selection.main;
  const d = n.doc.toString();
  return r.empty ? `${d.slice(0, r.head)}|${d.slice(r.head)}` : `${d.slice(0, r.from)}|${d.slice(r.from, r.to)}|${d.slice(r.to)}`;
}

// --- What applies at the cursor ----------------------------------------------------------------
assert.equal(blockFormat(at('## Ko|pf')), 'h2');
assert.equal(blockFormat(at('#### Ti|ef')), 'h3', 'deeper headings count as level 3');
assert.equal(blockFormat(at('> Zi|tat')), 'quote');
assert.equal(blockFormat(at('- Pun|kt')), 'p');
assert.equal(blockFormat(at('```\nco|de\n```')), 'code');
assert.deepEqual([...activeFormats(at('a **b *c|* d** e'))].sort(), ['bold', 'italic']);
assert.deepEqual([...activeFormats(at('a **bc|** d'))], ['bold'], 'at the inner edge: typing would be bold');
assert.deepEqual([...activeFormats(at('a **bc**| d'))], [], 'at the outer edge: not');
assert.deepEqual([...activeFormats(at('[Li|nk](a.md)'))], ['link']);

// --- Paragraph format ---------------------------------------------------------------------------
assert.equal(apply(at('Ti|tel'), setBlockFormat(at('Ti|tel'), 'h1')), '# Ti|tel');
let s = at('### Ti|tel');
assert.equal(apply(s, setBlockFormat(s, 'h2')), '## Ti|tel');
s = at('> ## Ti|tel');
assert.equal(apply(s, setBlockFormat(s, 'p')), 'Ti|tel', 'text removes heading and quote');
s = at('- Pun|kt');
assert.equal(apply(s, setBlockFormat(s, 'p')), '- Pun|kt', 'a list stays');
s = at('# Ti|tel');
assert.equal(apply(s, setBlockFormat(s, 'quote')), '> Ti|tel');
s = at('a\n|eins\nzwei|\nb');
assert.equal(apply(s, setBlockFormat(s, 'code')), 'a\n```\n|eins\nzwei|\n```\nb', 'code puts fences around the lines');
s = at('a\n```js\nein|s\nzwei\n```\nb');
assert.equal(apply(s, setBlockFormat(s, 'p')), 'a\nein|s\nzwei\nb', 'leaving code removes the fences');
s = at('```\nein|s\n```');
assert.equal(apply(s, setBlockFormat(s, 'h2')), '## ein|s');

// --- Bold and the like --------------------------------------------------------------------------
s = at('ein Wo|rt hier');
assert.equal(apply(s, toggleFormat(s, '**')), 'ein **Wo|rt** hier', 'the word at the cursor');
s = at('ein **Wo|rt** hier');
assert.equal(apply(s, toggleFormat(s, '**')), 'ein Wo|rt hier', 'off again');
s = at('a *b **c|** d* e');
assert.equal(apply(s, toggleFormat(s, '*')), 'a b **c|** d e', 'only the italic goes');
assert.equal(toggleFormat(at('ein |Wort'), '**'), null, 'not in a word: the ordinary toggle');
assert.equal(toggleFormat(at('|ein| Wort'), '**'), null, 'a selection: the ordinary toggle');

// --- Links --------------------------------------------------------------------------------------
s = at('Siehe [Re|touren](Prozesse/Retouren.md) dort');
const l = linkAt(s, s.selection.main.head)!;
assert.equal(l.href, 'Prozesse/Retouren.md');
assert.equal(s.doc.sliceString(l.text.from, l.text.to), 'Retouren');
assert.equal(apply(s, setLinkTarget(l, 'Neu/Seite mit Leerzeichen.md')), 'Siehe [Re|touren](<Neu/Seite mit Leerzeichen.md>) dort');
assert.equal(apply(s, removeLink(s, l)), 'Siehe Re|touren dort');
assert.equal(linkAt(at('Siehe| [x](y)'), 5), null);
s = at('ein Wo|rt');
const made = makeLink(s, 'Linktext');
assert.equal(apply(s, made.spec), 'ein [Wort|]()', 'the word becomes the link text, the target comes from the window');
assert.equal(made.at, 4);
s = at('ein |');
assert.equal(apply(s, makeLink(s, 'Linktext').spec), 'ein [|Linktext|]()');
const empty = s.update(makeLink(s, 'Linktext').spec).state;
ensureSyntaxTree(empty, empty.doc.length, 5000);
assert.equal(linkAt(empty, 6)?.href, '', 'a link without target is still a link');

console.log('visualFormat: ok');
