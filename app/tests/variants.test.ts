// Variants of a graph diagram (plugins/graph/model.ts): `variant: Name` lines, the base before them, "- " removes an
// element or connection of the base. Then the switch above the diagram (plugins/spotlight.ts), in read mode and in the
// built site; that part runs the built app in a headless Chromium (tests/a11y/harness.ts), skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { parseGraph, variantSections, variantText } from '../src/plugins/graph/model';
import { addEdge } from '../src/plugins/graph/edit';
import { skipReason, startHarness } from './a11y/harness';
import { runBuild } from '../server/build';
import { findRenderBrowser } from '../server/browser';

const d = { arrows: ['->', '-->'] };
const SRC = 'Shop -> Lager: bestellt\nLager [extern]\nShop -> Mail\nvariant: Soll\n- Lager\nShop -> Hub\nHub -> Lager\nVariante: Fehler\n- Shop -> Mail\nShop -> Hotline';
const lines = SRC.split('\n');
const edges = (text: string) => parseGraph(text, d).edges.map((e) => `${e.from}>${e.to}@${e.line}`).join(' ');

assert.deepEqual(variantSections(lines).map((s) => s.name), ['', 'Soll', 'Fehler'], 'base first, German keyword too');
// parseGraph reads the base: no element "variant", nothing from the variants
assert.deepEqual([...parseGraph(SRC, d).nodes.keys()], ['Shop', 'Lager', 'Mail']);
// a variant inherits the base; "- Lager" takes the element and its connections, the line numbers stay those of the text
assert.equal(edges(variantText(SRC, d, 'Soll')), 'Shop>Mail@2 Shop>Hub@5 Hub>Lager@6');
assert.equal(variantText(SRC, d, 'Soll').split('\n').length, lines.length);
assert.equal(edges(variantText(SRC, d, 'Fehler')), 'Shop>Lager@0 Shop>Hotline@9', '"- A -> B" takes one connection');
assert.equal(variantText(SRC, d, 'Unknown'), SRC);
// a variant line before any content only names the base
assert.deepEqual(variantSections('# Bestellung\nvariant: Ist\nA -> B\nvariant: Soll\nA -> C'.split('\n')).map((s) => s.name), ['Ist', 'Soll']);
assert.deepEqual([...parseGraph('variant: Ist\nA -> B\nvariant: Soll\nA -> C', d).nodes.keys()], ['A', 'B']);
// indented like the other lines (the content of a tag); further in, or another word, it stays an element
assert.equal(edges(variantText('  A -> B\n  variant: Soll\n  - A -> B\n  A -> C', d, 'Soll')), 'A>C@3');
assert.equal(variantSections(['A', '  variant: x', 'Variants: y']).length, 0);
// new connections go to the base, not to the end of the last variant
assert.equal(addEdge(SRC, d, 'Shop', 'Neu').split('\n')[3], 'Shop -> Neu');

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`variants: ok (browser part skipped: ${skip})`);
  process.exit(0);
}

const FLOW = `<flow>\n${SRC.replace(/^/gm, '  ')}\n</flow>`;
/** Shown variant and its elements. */
const shown = (el: Element) => {
  const box = el.shadowRoot!.querySelector<HTMLElement>('.sd-variant.sd-variant-on')!;
  return `${box.dataset.variant}: ${Array.from(box.querySelectorAll<HTMLElement>('.sd-node'), (n) => n.dataset.id).sort().join(',')}`;
};

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Varianten.md'), `# Varianten\n\n${FLOW}\n\n<flow>\nA -> B\n</flow>\n`);
  const page = await h.open('#/Varianten.md', { mode: 'read' });
  await page.waitForTimeout(1500);
  const flow = page.locator('sd-flow').first();
  const bar = flow.getByRole('toolbar', { name: 'Variants' });
  assert.deepEqual(await bar.getByRole('button').allInnerTexts(), ['Base', 'Soll', 'Fehler'], 'the base without a name of its own');
  assert.equal(await page.locator('sd-flow').nth(1).getByRole('toolbar').count(), 0, 'no switch without variants');
  assert.equal(await flow.evaluate(shown), ': Lager,Mail,Shop');
  await bar.getByRole('button', { name: 'Soll' }).click();
  assert.equal(await flow.evaluate(shown), 'Soll: Hub,Lager,Mail,Shop');
  assert.equal(await bar.getByRole('button', { name: 'Soll' }).getAttribute('aria-pressed'), 'true');
  const height = await flow.evaluate((el) => el.getBoundingClientRect().height);
  assert.ok(height > 100, 'the shown variant is laid out');
  await page.context().close();
} finally {
  await h.close();
}

// built site: all variants come as HTML, the page script switches
const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-variants-docs-'));
fs.mkdirSync(path.join(docs, 'components'));
fs.copyFileSync('fixtures/handbuch/components/prozesse/flow.plugin.yaml', path.join(docs, 'components/flow.plugin.yaml'));
fs.writeFileSync(path.join(docs, 'README.md'), `# Start\n\n${FLOW}\n`);
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-variants-out-'));
await runBuild(docs, dist, { out });
const browser = await chromium.launch({ executablePath: findRenderBrowser()! });
try {
  const site = await browser.newPage();
  const errors: string[] = [];
  site.on('pageerror', (e) => errors.push(e.message));
  await site.goto('file://' + path.join(out, 'index.html'));
  await site.locator('sd-flow').getByRole('button', { name: 'Fehler' }).click();
  assert.equal(await site.locator('sd-flow').evaluate(shown), 'Fehler: Hotline,Lager,Shop', 'switches in the built site');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log('variants: ok');
