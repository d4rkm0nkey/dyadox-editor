import assert from 'node:assert/strict';
import {
  subtreePages, hasSubpages, stripFrontmatter, pageTitle, pathSlug, pageAnchors, headingAnchor, resolveXref, anchorOfHref,
  shiftLevels, stripDarkMedia, countSheets, type PrintTreeNode,
} from '../src/core/printDoc';

// Page list of a subtree in tree order
const page = (name: string, file: string, children: PrintTreeNode[] = []): PrintTreeNode => ({ name, kind: 'page', file, children });
const tree: PrintTreeNode = page('Retoure', 'Retoure.md', [
  page('Annahme', 'Retoure/Annahme.md'),
  page('Gutschrift', 'Retoure/Gutschrift.md', [page('Buchung', 'Retoure/Gutschrift/Buchung.md')]),
  { name: 'Anhänge', kind: 'folder', children: [{ name: 'x.pdf', kind: 'file', file: 'Retoure/Anhänge/x.pdf', children: [] }] },
  { name: 'Archiv', kind: 'folder', children: [page('Alt', 'Retoure/Archiv/Alt.md')] },
  { name: 'kontext', kind: 'viz', file: 'Retoure/kontext.viz', children: [] },
]);
assert.deepEqual(subtreePages(tree).map((e) => [e.file ?? `(${e.title})`, e.depth]), [
  ['Retoure.md', 0],
  ['Retoure/Annahme.md', 1],
  ['Retoure/Gutschrift.md', 1],
  ['Retoure/Gutschrift/Buchung.md', 2],
  ['(Archiv)', 1],           // folder with pages as an intermediate title, the empty folder "Anhänge" is dropped (i18n-ok)
  ['Retoure/Archiv/Alt.md', 2],
]);
assert.deepEqual(subtreePages(tree, false).map((e) => e.file), ['Retoure.md']);
assert.equal(hasSubpages(tree), true);
assert.equal(hasSubpages(page('X', 'X.md')), false);
assert.deepEqual(subtreePages({ name: 'leer', kind: 'folder', children: [] }), []);

// Text: front matter removed, title from the first H1
assert.equal(stripFrontmatter('---\norder: [A, B]\n---\n# T\n'), '# T\n');
assert.equal(stripFrontmatter('# T\n\n---\nx\n---\n'), '# T\n\n---\nx\n---\n');
assert.equal(pageTitle('Retoure.md', '---\norder: [A]\n---\n# Retouren **Ablauf**\n'), 'Retouren Ablauf');
assert.equal(pageTitle('a/Gutschrift.md', 'Text ohne Titel\n# Später\n'), 'Gutschrift');
assert.equal(pageTitle('a/b.md', '# [Link](x.md) und `code`\n'), 'Link und code');
assert.equal(pageTitle('a/b.md', '---\ntitle: Eigener Titel\n---\n# H1\n'), 'Eigener Titel', 'title in the front matter wins over the H1');

// Anchors: unique across several pages
assert.equal(pathSlug('Retoure/Gutschrift.md'), 'retoure-gutschrift');
assert.equal(pathSlug('Über uns/Größe & Gewicht.md'), 'über-uns-größe-gewicht');
assert.equal(new Set(pageAnchors(['A b.md', 'A-b.md', 'a/b.md']).values()).size, 3);
assert.deepEqual([...pageAnchors(['A b.md', 'A-b.md', 'a/b.md']).values()], ['page-a-b', 'page-a-b-2', 'page-a-b-3']);
assert.equal(headingAnchor('page-retoure', 'ablauf'), 'page-retoure--ablauf');

// Links: included pages → jump (with section, if it exists), otherwise text with path
const pages = new Map([
  ['Retoure.md', { anchor: 'page-retoure', ids: new Set(['ablauf', 'fristen']) }],
  ['Retoure/Gutschrift.md', { anchor: 'page-retoure-gutschrift', ids: new Set(['buchung']) }],
]);
assert.deepEqual(resolveXref('Retoure/Gutschrift.md', undefined, pages), { kind: 'jump', href: '#page-retoure-gutschrift' });
assert.deepEqual(resolveXref('Retoure/Gutschrift.md', 'buchung', pages), { kind: 'jump', href: '#page-retoure-gutschrift--buchung' });
assert.deepEqual(resolveXref('Retoure.md', 'gibt-es-nicht', pages), { kind: 'jump', href: '#page-retoure' });
assert.deepEqual(resolveXref('Betrieb.md', undefined, pages), { kind: 'text', path: 'Betrieb.md' });
assert.deepEqual(resolveXref('Betrieb.md', 'alarm', pages), { kind: 'text', path: 'Betrieb.md#alarm' });
assert.equal(anchorOfHref('Gutschrift.md#gr%C3%B6%C3%9Fe'), 'größe');
assert.equal(anchorOfHref('Gutschrift.md'), undefined);
assert.equal(anchorOfHref('Gutschrift.md#'), undefined);

// Shift headings below the page title
assert.deepEqual(shiftLevels([1, 2, 3, 2]), [2, 3, 4, 3]);
assert.deepEqual(shiftLevels([2, 3]), [2, 3]);
assert.deepEqual(shiftLevels([3, 4]), [3, 4]);
assert.deepEqual(shiftLevels([1, 6]), [2, 6]);
assert.deepEqual(shiftLevels([]), []);

// The dark theme is dropped
assert.equal(stripDarkMedia(':root{--a:#fff}\n@media (prefers-color-scheme: dark) {\n  :root { --a: #000; }\n  .x { b: c }\n}\n.y{}'), ':root{--a:#fff}\n\n.y{}');
assert.equal(stripDarkMedia('@media print { a { b: c } }'), '@media print { a { b: c } }');

// Page numbers: sheets per section
assert.equal(countSheets([], 1000, 600), 1);
assert.equal(countSheets([{ top: 0, bottom: 900 }], 1000, 600), 1);
assert.equal(countSheets([{ top: 0, bottom: 2500 }], 1000, 600), 3);
// An unsplittable diagram moves to the next page
assert.equal(countSheets([{ top: 0, bottom: 700 }, { top: 710, bottom: 1110, avoid: true }], 1000, 600), 2);
assert.equal(countSheets([{ top: 0, bottom: 300 }, { top: 310, bottom: 610, avoid: true }], 1000, 600), 1);
// Landscape: own page, afterwards it continues on a new page
assert.equal(countSheets([{ top: 0, bottom: 100 }, { top: 110, bottom: 600, landscape: true }, { top: 610, bottom: 700 }], 1000, 600), 3);
assert.equal(countSheets([{ top: 0, bottom: 100 }, { top: 110, bottom: 600, landscape: true }], 1000, 600), 2);
// A heading at the end of a page moves along with what follows
assert.equal(countSheets([{ top: 0, bottom: 960 }, { top: 970, bottom: 995, keepWithNext: true }, { top: 1000, bottom: 1100 }], 1000, 600), 2);

console.log('print ok');
