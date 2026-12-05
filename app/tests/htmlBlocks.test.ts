// The editor's Markdown parser: HTML and component blocks end at the closing tag as in segment()
// (editors/htmlBlocks.ts), even without a blank line after it.
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { htmlBlocks } from '../src/editors/htmlBlocks';

/** Nodes as "Name:Text", only the interesting ones. */
function nodes(text: string): string[] {
  const state = EditorState.create({ doc: text, extensions: [markdown({ extensions: [htmlBlocks] })] });
  const out: string[] = [];
  ensureSyntaxTree(state, text.length, 5000)!.iterate({
    enter: (n) => { if (['Paragraph', 'HTMLBlock', 'CommentBlock', 'StrongEmphasis', 'FencedCode'].includes(n.name)) out.push(`${n.name}:${text.slice(n.from, n.to)}`); },
  });
  return out;
}

// Text directly after the closing tag is a normal paragraph
assert.deepEqual(nodes('<c4-context>\n  A -> B\n</c4-context>\nText mit **fett**.\n'), [ // i18n-ok: German test data
  'HTMLBlock:<c4-context>\n  A -> B\n</c4-context>', 'Paragraph:Text mit **fett**.', 'StrongEmphasis:**fett**', // i18n-ok: German test data
]);
// An element at the start of a line ends the paragraph before it
assert.deepEqual(nodes('Vorher **a**\n<kpi value="1"></kpi>\nNachher **b**\n'), [
  'Paragraph:Vorher **a**', 'StrongEmphasis:**a**', 'HTMLBlock:<kpi value="1"></kpi>', 'Paragraph:Nachher **b**', 'StrongEmphasis:**b**',
]);
// Blank lines and nesting inside the element belong to the block
assert.deepEqual(nodes('<columns>\n  <card>\n\nx\n\n  </card>\n</columns>\nDanach **c**\n').slice(0, 2), [
  'HTMLBlock:<columns>\n  <card>\n\nx\n\n  </card>\n</columns>', 'Paragraph:Danach **c**',
]);
// Opening tag across several lines
assert.equal(nodes('<kpi\n  label="x"\n  value="1"></kpi>\nDanach **d**\n')[1], 'Paragraph:Danach **d**');
// Without a closing tag (e.g. while typing): CommonMark, the block ends at the blank line
assert.deepEqual(nodes('<card title="t">\nnoch offen\n\nAbsatz **e**\n').slice(0, 2), ['HTMLBlock:<card title="t">\nnoch offen', 'Paragraph:Absatz **e**']);
// Inline HTML stays part of the paragraph, tags in a code block stay code
assert.equal(nodes('<kbd>Strg</kbd> und **f**\n')[0], 'Paragraph:<kbd>Strg</kbd> und **f**'); // i18n-ok: German test data
assert.equal(nodes('```html\n<card>\n</card>\n```\nDanach **g**\n')[1], 'Paragraph:Danach **g**');

// <details> is transparent: head and </details> are HTML, the content Markdown – even without blank lines
assert.deepEqual(nodes('<details>\n<summary>Mehr</summary>\nText **h**\n</details>\nDanach **i**\n'), [
  'HTMLBlock:<details>\n<summary>Mehr</summary>', 'Paragraph:Text **h**', 'StrongEmphasis:**h**', 'HTMLBlock:</details>', 'Paragraph:Danach **i**', 'StrongEmphasis:**i**',
]);
// Nested, with a code block containing </details>
assert.deepEqual(nodes('<details open><summary>A</summary>\n\n```html\n</details>\n```\n\n<details>\n<summary>B</summary>\n\n**j**\n\n</details>\n\n</details>\n'), [
  'HTMLBlock:<details open><summary>A</summary>', 'FencedCode:```html\n</details>\n```', 'HTMLBlock:<details>\n<summary>B</summary>',
  'Paragraph:**j**', 'StrongEmphasis:**j**', 'HTMLBlock:</details>', 'HTMLBlock:</details>',
]);
// Everything on one line stays an ordinary HTML block
assert.deepEqual(nodes('<details><summary>A</summary>kurz</details>\nDanach\n'), ['HTMLBlock:<details><summary>A</summary>kurz</details>', 'Paragraph:Danach']);

console.log('htmlBlocks: ok');
