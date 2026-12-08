// Filtering a graph diagram by its free tags (plugins/stepPlayer.ts): a chip per tag that is no kind of the type, a
// click lights the elements with the tag and the connections between two of them, a second click shows all again.
// Also in the built site. Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';
import { runBuild } from '../server/build';
import { findRenderBrowser } from '../server/browser';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`tagFilter: skipped (${skip})`);
  process.exit(0);
}

// [person] and [extern] are kinds of c4-context: no chips for them
const C4 = '<c4-context>\n  Kunde [person, pii] -> Shop [pii]: bestellt\n  Shop -> Lager [extern]: meldet\n  Shop -> CRM [pii, cloud]: legt an\n  Lager -> CRM\n</c4-context>';
const NO_TAGS = '<c4-context>\n  Kunde [person] -> Shop\n</c4-context>';

/** Elements and connections (from>to) that are not dimmed, sorted, or 'all' when nothing is filtered. */
const bright = (el: Element) => {
  const r = el.shadowRoot!;
  if (!el.classList.contains('sd-filtering')) return 'all';
  return Array.from(r.querySelectorAll<HTMLElement>('.sd-node, .sd-edge'), (e) => (getComputedStyle(e).opacity === '1' ? e.dataset.id ?? `${e.dataset.from}>${e.dataset.to}` : ''))
    .filter(Boolean).sort().join(',');
};

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Tags.md'), `# Tags\n\n${C4}\n\n${NO_TAGS}\n`);
  const page = await h.open('#/Tags.md', { mode: 'read' });
  await page.waitForTimeout(1500);
  const c4 = page.locator('sd-c4-context').first();
  const bar = c4.getByRole('toolbar', { name: 'Filter by tag' });
  assert.deepEqual(await bar.getByRole('button').allInnerTexts(), ['pii', 'cloud'], 'free tags only, in the order of the text');
  assert.equal(await page.locator('sd-c4-context').nth(1).getByRole('toolbar').count(), 0, 'no chips without free tags');

  await bar.getByRole('button', { name: 'pii' }).click();
  await page.waitForTimeout(300);
  assert.equal(await c4.evaluate(bright), 'CRM,Kunde,Kunde>Shop,Shop,Shop>CRM', 'tagged elements and the connections between them');
  assert.equal(await bar.getByRole('button', { name: 'pii' }).getAttribute('aria-pressed'), 'true');
  await bar.getByRole('button', { name: 'cloud' }).click();
  await page.waitForTimeout(300);
  assert.equal(await c4.evaluate(bright), 'CRM', 'one tag at a time');
  await bar.getByRole('button', { name: 'cloud' }).click();
  assert.equal(await c4.evaluate(bright), 'all', 'second click: everything again');
  await page.context().close();
} finally {
  await h.close();
}

// built site: the chips come as HTML, the page script makes them work
const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-tags-docs-'));
fs.mkdirSync(path.join(docs, 'components'));
fs.copyFileSync('fixtures/handbuch/components/architektur/c4-context.plugin.yaml', path.join(docs, 'components/c4-context.plugin.yaml'));
fs.writeFileSync(path.join(docs, 'README.md'), `# Start\n\n${C4}\n`);
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-tags-out-'));
await runBuild(docs, dist, { out });
const browser = await chromium.launch({ executablePath: findRenderBrowser()! });
try {
  const site = await browser.newPage();
  const errors: string[] = [];
  site.on('pageerror', (e) => errors.push(e.message));
  await site.goto('file://' + path.join(out, 'index.html'));
  await site.locator('sd-c4-context').getByRole('button', { name: 'cloud' }).click();
  await site.waitForTimeout(300);
  assert.equal(await site.locator('sd-c4-context').evaluate(bright), 'CRM', 'filters in the built site');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log('tagFilter: ok');
