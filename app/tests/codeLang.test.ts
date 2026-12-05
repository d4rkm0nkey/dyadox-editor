import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { codeLangSource } from '../src/editors/codeLangComplete';
import { languageFor, codeHtml } from '../src/core/codeHighlight';
import { parseInfo } from '../src/core/codeInfo';
import { linksIn } from '../src/core/store';
import { resolveLink, relativeFrom } from '../src/core/paths';

// Language for the info string, also via short names and the title
assert.equal(languageFor(parseInfo('csharp'))?.name, 'C#');
assert.equal(languageFor(parseInfo('cs'))?.name, 'C#');
assert.equal(languageFor(parseInfo('diff ts'))?.name, 'TypeScript');
assert.equal(languageFor(parseInfo('bash'))?.name, 'Shell');
assert.equal(languageFor(parseInfo('dockerfile'))?.name, 'Dockerfile');
assert.equal(languageFor(parseInfo('title="Program.cs"'))?.name, 'C#');
assert.equal(languageFor(parseInfo('text')), null);
assert.equal(languageFor(parseInfo('gibtsnicht')), null);

// HTML without a loaded language: lines, numbers, marking, diff; nothing unescaped
const html = codeHtml('+ <a>\n- b\nc', { desc: null, diff: true, numbers: true, marks: [42], firstLine: 40 });
assert.ok(html.includes('data-ln="40"') && html.includes('data-ln="42"'));
assert.ok(html.includes('sd-cl-add') && html.includes('sd-cl-del') && html.includes('sd-cl-mark'));
assert.ok(html.includes('&lt;a&gt;') && !html.includes('<a>'));

// Completion after ```
function complete(doc: string) {
  const state = EditorState.create({ doc });
  return codeLangSource(new CompletionContext(state, doc.length, false));
}
const r = complete('Text\n\n```cs');
assert.ok(r && r.options.some((o) => o.label === 'csharp'));
assert.equal(r!.from, 'Text\n\n```'.length);
assert.ok(complete('```')!.options.some((o) => o.label === 'ts'));
// closing fence: no suggestions
assert.equal(complete('```ts\ncode\n```'), null);
// after the language: options
const o = complete('```ts ');
assert.ok(o && o.options.some((x) => x.label === 'title') && o.options.some((x) => x.label === 'collapse=false'));
assert.ok(!complete('```ts lines ')!.options.some((x) => x.label === 'lines'));
assert.equal(complete('Kein Zaun'), null);

// Link index: <code-file> may point out of the space, inside code it is only an example
const text = 'a <code-file src="../src/X.cs" lines="40-72"></code-file>\n`<code-file src="../y.cs">`\n```\n<code-file src="../z.cs">\n```\n![b](bild.png)';
const links = linksIn('Retoure/Seite.md', text);
assert.deepEqual(links.map((l) => [l.target, l.kind ?? '', l.lines ?? '']), [['src/X.cs', 'code-file', '40-72'], ['Retoure/bild.png', '', '']]);
assert.equal(text.slice(links[0].start, links[0].end), '../src/X.cs');
assert.equal(linksIn('Seite.md', '<code-file src="../src/X.cs">')[0].target, '../src/X.cs');
assert.equal(resolveLink('Seite.md', '../src/X.cs'), 'src/X.cs');
assert.equal(resolveLink('Seite.md', '../src/X.cs', true), '../src/X.cs');
assert.equal(resolveLink('a/b/Seite.md', '../../../src/X.cs', true), '../src/X.cs');
// Moving the page: the relative path adapts
assert.equal(relativeFrom('a/b/Seite.md', '../src/X.cs'), '../../../src/X.cs');

console.log('codeLang: ok');
