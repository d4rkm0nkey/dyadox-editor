import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';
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

// In the print view a linked diagram element gets a number, its target is listed under the diagram.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) console.log(`print: browser part skipped (${skip})`);
else {
  const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
  try {
    fs.writeFileSync(path.join(h.root, 'Notes.md'), '# Notes\n\n<c4-container>\n  [API](Darstellungen/Diagramme.md#verlinkte-elemente): eins\n  Plain: zwei\n  API -> Plain\n</c4-container>\n');
    const page = await h.open('#/Notes.md', { mode: 'read' });
    await page.locator('a.sd-link', { hasText: 'API' }).waitFor();
    await page.evaluate('window.print = () => {}');
    await page.keyboard.press('ControlOrMeta+Alt+P');
    const frame = page.frameLocator('iframe.sd-print-frame');
    await frame.locator('.sd-print-notes').waitFor();
    assert.deepEqual(await frame.locator('.sd-print-notes li').allInnerTexts(), ['Diagramme › Verlinkte Elemente (Darstellungen/Diagramme.md)']);
    assert.equal(await frame.locator('.sd-node[data-id="API"] .sd-print-note').innerText(), '1', 'the linked element has the number');
    assert.equal(await frame.locator('.sd-node[data-id="Plain"] .sd-print-note').count(), 0, 'no number without a link');
    await page.context().close();

    // Tables: the words of a short column stay whole beside long text, and a table with a token wider than the page is
    // shrunk (not measured: on screen the widths of small letters are rounded, in the PDF they are not)
    const long = 'A long sentence that fills the second column. '.repeat(8);
    fs.writeFileSync(path.join(h.root, 'Tables.md'), `| Mode | What for |\n|---|---|\n| **Reading** | ${long}|\n\n| Name | Value |\n|---|---|\n| Key | ${'x'.repeat(200)} |\n`);
    const tables = await h.open('#/Tables.md', { mode: 'read' });
    await tables.evaluate('window.print = () => {}');
    await tables.keyboard.press('ControlOrMeta+Alt+P');
    await tables.frameLocator('iframe.sd-print-frame').locator('table').nth(1).waitFor({ state: 'attached' });
    const drawn = await tables.evaluate(() => {
      const doc = document.querySelector<HTMLIFrameElement>('iframe.sd-print-frame')!.contentDocument!;
      return [...doc.querySelectorAll('table')].map((table) => {
        const range = doc.createRange();
        const lines = [...table.querySelectorAll('tr > :first-child')].map((cell) => {
          range.selectNodeContents(cell);
          return new Set([...range.getClientRects()].map((b) => Math.round(b.top))).size;
        });
        return { lines, shrunk: Boolean(table.closest('.sd-print-fig[style*="zoom:0"]')) };
      });
    });
    assert.deepEqual(drawn, [{ lines: [1, 1], shrunk: false }, { lines: [1, 1], shrunk: true }], 'the first column stays on one line');
    await tables.context().close();
  } finally {
    await h.close();
  }
}
