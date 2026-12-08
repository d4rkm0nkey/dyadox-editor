import assert from 'node:assert/strict';
import {
  headingSlug, headingsOf, anchorsOf, linksIn, checkLinks, suggestTarget, suggestTargets, suggestAnchor, pairRenames, relinkText, planRelinks,
  renamedHeading, rewriteLinks, rawFor, linkSuffix, editDistance, lineCol, headingAt, headingLink, type FsEvent,
} from '../src/core/linkCheck';
import { setLocale } from '../src/core/i18n/index';

// Messages are checked in German (the texts from before the translation); English is checked below.
setLocale('de');

// --- Anchors like GitLab ---------------------------------------------------------------------
assert.equal(headingSlug('Gutschrift'), 'gutschrift');
assert.equal(headingSlug('Größe & Gewicht'), 'größe-gewicht');
assert.equal(headingSlug('1. `dyadox check`'), '1-dyadox-check');
assert.equal(headingSlug('Was ist [Dyadox](README.md)?'), 'was-ist-dyadox');
assert.equal(headingSlug('**Fett** und _snake_case_'), 'fett-und-_snake_case_');
assert.equal(headingSlug('a  -  b'), 'a-b');

const page = '# Retoure\n\n## Ablauf\n\n```md\n# kein Titel\n```\n\n## Ablauf\n\nZweiter\n---\n\n<a id="sonder"></a>\n';
const hs = headingsOf(page);
assert.deepEqual(hs.map((h) => h.slug), ['retoure', 'ablauf', 'ablauf-1', 'zweiter']);
assert.deepEqual(hs.map((h) => h.line), [1, 3, 9, 11]);
assert.equal(hs[3].level, 2);
const anchors = anchorsOf(page);
assert.ok(anchors.has('ablauf-1') && anchors.has('sonder') && !anchors.has('kein-titel'));

// --- Finding links ---------------------------------------------------------------------------
const text = '[a.md](a.md) ![Bild](bilder/x.png "t") [Abschnitt](b.md#Gr%C3%B6%C3%9Fe) [eigen](#oben)\n`[c](c.md)`\n```\n[d](d.md)\n```\n<a href="e.md">e</a> [ext](https://x.de)';
const ls = linksIn('dir/s.md', text);
assert.deepEqual(ls.map((l) => l.target), ['dir/a.md', 'dir/bilder/x.png', 'dir/b.md', 'dir/e.md']);
// Link text equal to the target: the position still points at the target
assert.equal(text.slice(ls[0].start, ls[0].end), 'a.md');
assert.equal(ls[0].start, 7);
assert.equal(ls[0].label, 'a.md');
assert.equal(text.slice(ls[0].fullStart, ls[0].fullEnd), '[a.md](a.md)');
assert.equal(ls[1].image, true);
assert.equal(ls[2].anchor, 'Größe');
assert.equal(ls[3].fullStart, undefined);
const withSelf = linksIn('dir/s.md', text, { selfAnchors: true });
assert.ok(withSelf.some((l) => l.target === 'dir/s.md' && l.anchor === 'oben'));
// <code-file> may point out of the space
const cf = linksIn('Seite.md', '<code-file src="../src/X.cs" lines="3-4"></code-file>');
assert.equal(cf[0].kind, 'code-file');
assert.equal(cf[0].target, '../src/X.cs');

assert.deepEqual(lineCol('ab\ncd\nef', 4), { line: 2, column: 2 });

// --- Checking --------------------------------------------------------------------------------
const files = ['README.md', 'Retoure.md', 'Retoure', 'Retoure/Gutschrift.md', 'Retoure/kontext.viz', 'Bilder/logo.png'];
const texts = new Map([
  ['README.md', '# Start\n\n[G](Retoure/Gutschirft.md)\n[x](Retoure.md#gibtsnicht)\n[y](Retoure.md#ablauf)\n[z](Retoure/)\n[o](#start)\n[k](#nirgends)\n![K](Retoure/kontext.viz)\n'],
  ['Retoure.md', '# Retoure\n\n## Ablauf\n\n[G](Retoure/Gutschrift.md#gutschrift) [H](Retoure/Gutschrift.md#gutschirft)\n'],
  ['Retoure/Gutschrift.md', '# Gutschrift\n'],
  ['Retoure/kontext.viz', '<c4>\n</c4>\n'],
]);
const issues = checkLinks(files, texts);
assert.deepEqual(issues.map((i) => [i.file, i.line, i.code]), [
  ['README.md', 3, 'link-missing'],
  ['README.md', 4, 'anchor-missing'],
  ['README.md', 8, 'anchor-missing'],
  ['Retoure.md', 5, 'anchor-missing'],
]);
assert.equal(issues[0].message, 'Link-Ziel Retoure/Gutschirft.md fehlt');
assert.equal(issues[0].suggestion, 'Retoure/Gutschrift.md');
assert.equal(issues[0].column, 5);
assert.equal(issues[3].suggestion, 'Retoure/Gutschrift.md#gutschrift');
// `[x](Retoure.md#gibtsnicht)` counts as broken (acceptance)
assert.match(issues[1].message, /#gibtsnicht/);
assert.deepEqual(checkLinks(files, texts, { only: ['Retoure/Gutschrift.md'] }), []);
// Embedded code outside: check lines if known
const code = new Map([['S.md', '<code-file src="../X.cs" lines="10-12"></code-file>']]);
assert.equal(checkLinks(['S.md'], code, { codeLines: () => 5 })[0].code, 'code-lines');
assert.equal(checkLinks(['S.md'], code, { codeLines: () => null })[0].code, 'link-missing');
assert.equal(checkLinks(['S.md'], code).length, 0);
assert.equal(checkLinks(['S.md'], code, { codeLines: () => 5 })[0].message, 'Zeilen 10-12 gibt es nicht, die Datei hat 5 Zeilen'); // i18n-ok
// Markdown links to code out of the space ("#L40-L72" like GitHub and GitLab), also as linked diagram elements
{
  const src = '[X](../src/X.cs#L40-L72) [Y](../src/Y.cs#L7)\n\n<c4-container>\n  [API](../src/X.cs#L9-12): eins\n  [DB](Z.md#fehlt): zwei\n  [Web](Z.md#ablauf)\n</c4-container>\n';
  const ls = linksIn('S.md', src);
  assert.deepEqual(ls.slice(0, 3).map((l) => [l.kind, l.target, l.lines]), [['code-file', '../src/X.cs', '40-72'], ['code-file', '../src/Y.cs', '7'], ['code-file', '../src/X.cs', '9-12']]);
  assert.equal(relinkText('S.md', 'd/S.md', src, (p) => p).slice(0, 26), '[X](../../src/X.cs#L40-L72');
  const found = checkLinks(['S.md', 'Z.md'], new Map([['S.md', src], ['Z.md', '# Z\n\n## Ablauf\n']]), { codeLines: (p) => (p === '../src/X.cs' ? 50 : null) });
  assert.deepEqual(found.map((i) => [i.line, i.code]), [[1, 'code-lines'], [1, 'link-missing'], [5, 'anchor-missing']]);
}
// The same findings in English: codes stay the same, messages are translated
setLocale('en');
{
  const en = checkLinks(files, texts);
  assert.deepEqual(en.map((i) => i.code), issues.map((i) => i.code));
  assert.equal(en[0].message, 'Link target Retoure/Gutschirft.md is missing');
  assert.equal(en[1].message, 'Section "#gibtsnicht" is missing in Retoure.md');
  assert.equal(en[2].message, 'Section "#nirgends" is missing in this page');
  assert.equal(en[3].suggestion, 'Retoure/Gutschrift.md#gutschrift');
  assert.equal(checkLinks(['S.md'], code, { codeLines: () => 5 })[0].message, 'Lines 10-12 do not exist, the file has 5 lines');
}
setLocale('de');

// --- "Did you mean …?" -----------------------------------------------------------------------
assert.equal(editDistance('gutschirft', 'gutschrift'), 1);
assert.equal(suggestTarget('Retoure/Gutschirft.md', files), 'Retoure/Gutschrift.md');
assert.equal(suggestTarget('Gutschrift.md', files), 'Retoure/Gutschrift.md');        // moved
assert.equal(suggestTarget('Retoure/Gutschr.md', files), 'Retoure/Gutschrift.md');   // abbreviated
assert.equal(suggestTarget('Retoure/kontxt.viz', files), 'Retoure/kontext.viz');
assert.equal(suggestTarget('Lager/Inventur.md', files), null);
assert.deepEqual(suggestTargets('Lager/Inventr.md', ['Inventur.md', 'Lager/Inventur.md', 'Lager/Kasse.md']), ['Lager/Inventur.md', 'Inventur.md']);   // most similar first
assert.equal(suggestAnchor('ablaf', texts.get('Retoure.md')!), 'ablauf');
assert.equal(suggestAnchor('zzz', texts.get('Retoure.md')!), null);

// --- Rewriting -------------------------------------------------------------------------------
assert.equal(linkSuffix('a.md#x?y'), '#x?y');
assert.equal(rawFor('Retoure/Gutschrift.md', 'Lager Halle/Index.md', 'alt.md#teil'), '../Lager%20Halle/Index.md#teil');
const map = (p: string) => (p === 'Retoure/Gutschrift.md' ? 'Archiv/Gutschrift.md' : p);
// The anchor is kept when rewriting
assert.equal(relinkText('README.md', 'README.md', '[G](Retoure/Gutschrift.md#betrag) [R](Retoure.md)', map), '[G](Archiv/Gutschrift.md#betrag) [R](Retoure.md)');
// The moved file itself: links were written at the old place
assert.equal(relinkText('Retoure/Gutschrift.md', 'Archiv/Gutschrift.md', '[Ü](../Retoure.md)', map), '[Ü](../Retoure.md)');
assert.equal(relinkText('Retoure/Gutschrift.md', 'Gutschrift.md', '[Ü](../Retoure.md)', (p) => p), '[Ü](Retoure.md)');
const plan = planRelinks([
  { at: 'README.md', now: 'README.md', text: '[G](Retoure/Gutschrift.md)' },
  { at: 'Retoure.md', now: 'Retoure.md', text: 'ohne Links' },
  { at: 'Retoure/Gutschrift.md', now: 'Archiv/Gutschrift.md', text: '[R](../Retoure.md)' },
], [{ from: 'Retoure/Gutschrift.md', to: 'Archiv/Gutschrift.md' }]);
assert.deepEqual([...plan], [['README.md', '[G](Archiv/Gutschrift.md)']]);
// Moving a folder takes its content along
const plan2 = planRelinks([{ at: 'README.md', now: 'README.md', text: '[G](Retoure/Gutschrift.md)' }], [{ from: 'Retoure', to: 'Alt/Retoure' }]);
assert.equal(plan2.get('README.md'), '[G](Alt/Retoure/Gutschrift.md)');
// Targeted rewriting (e.g. "redirect all links to this target"), including own anchors
const rw = rewriteLinks('S.md', '[a](#alt) [b](S.md#alt) [c](T.md#alt)', (l) => (l.target === 'S.md' && l.anchor === 'alt' ? l.raw.replace('#alt', '#neu') : null), { selfAnchors: true });
assert.equal(rw, '[a](#neu) [b](S.md#neu) [c](T.md#alt)');

// --- Heading renamed -------------------------------------------------------------------------
const before = headingsOf('# A\n## Gutschrift\n## C\n');
assert.deepEqual(renamedHeading(before, headingsOf('# A\n## Gutschrift erstellen\n## C\n')), { from: 'gutschrift', to: 'gutschrift-erstellen' });
assert.equal(renamedHeading(before, headingsOf('# A\n## Gutschrift\n## C\n## D\n')), null);    // new, not renamed
assert.equal(renamedHeading(before, headingsOf('# B\n## Gutschrift 2\n## C\n')), null);         // two changed
assert.equal(renamedHeading(before, headingsOf('# A\n## C\n## Gutschrift\n')), null);           // only reordered

// --- Renames from outside --------------------------------------------------------------------
const ev = (kind: FsEvent['kind'], path: string, time: number, text?: string): FsEvent => ({ kind, path, time, text });
// same content, different name (order does not matter)
assert.deepEqual(pairRenames([ev('add', 'Archiv/G.md', 100, '# G\n'), ev('unlink', 'Retoure/Gutschrift.md', 120, '# G\n')]), [{ from: 'Retoure/Gutschrift.md', to: 'Archiv/G.md' }]);
// same name, content unknown (e.g. image)
assert.deepEqual(pairRenames([ev('unlink', 'a/logo.png', 0), ev('add', 'b/logo.png', 50)]), [{ from: 'a/logo.png', to: 'b/logo.png' }]);
// too far apart
assert.deepEqual(pairRenames([ev('unlink', 'a/x.md', 0, 'x'), ev('add', 'b/x.md', 10_000, 'x')]), []);
// Name not unique and content different → no suggestion
assert.deepEqual(pairRenames([ev('unlink', 'a/x.md', 0, '1'), ev('add', 'b/x.md', 10, '2'), ev('add', 'c/x.md', 20, '3')]), []);
// File only rewritten (unlink + add at the same place) → no rename
assert.deepEqual(pairRenames([ev('unlink', 'a/x.md', 0, 'x'), ev('add', 'a/x.md', 10, 'x')]), []);

console.log('links ok');

// --- Copy link to section --------------------------------------------------------------------
{
  const doc = '# Retoure\n\nText\n\n## Größe & Gewicht\n\nmehr\n';
  assert.equal(headingAt(doc, 0)?.slug, 'retoure');
  assert.equal(headingAt(doc, doc.indexOf('mehr'))?.slug, 'größe-gewicht');
  assert.equal(headingAt('Vorspann\n\n# A\n', 2), null);
  const h = headingAt(doc, doc.length)!;
  assert.equal(headingLink('', 'Prozesse/Retoure.md', h), '[Größe & Gewicht](Prozesse/Retoure.md#größe-gewicht)');
  assert.equal(headingLink('Prozesse/Retoure.md', 'Prozesse/Retoure.md', h), '[Größe & Gewicht](#größe-gewicht)');
  assert.equal(headingLink('Handbuch/Start.md', 'Prozesse/Retoure.md', h), '[Größe & Gewicht](../Prozesse/Retoure.md#größe-gewicht)');
  assert.equal(headingLink('', 'a.md', { ...h, text: 'Was [ist] das' }), '[Was \\[ist\\] das](a.md#größe-gewicht)');
}
