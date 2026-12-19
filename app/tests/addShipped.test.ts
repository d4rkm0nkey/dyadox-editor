// Docs opened without `dyadox init` have no diagram types and templates. The page tree offers the shipped ones; one
// click adds what `dyadox init` would, in the document language: all starter types and the handbook's templates.
// Afterwards the offer is gone. Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without
// Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`addShipped: skipped (${skip})`);
  process.exit(0);
}

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-shipped-'));
fs.writeFileSync(path.join(fixture, 'dyadox.yaml'), 'lang: de\n');
fs.writeFileSync(path.join(fixture, 'Seite.md'), '# Seite\n\nText.\n');
const h = await startHarness(dist, fixture);
try {
  const page = await h.open('#/Seite.md');
  const offer = page.locator('.tree .shipped');
  await offer.waitFor();
  assert.equal(await offer.locator('span').first().innerText(), 'Noch keine Diagrammtypen und Vorlagen.');
  await offer.getByRole('button', { name: 'Mitgelieferte übernehmen' }).click();
  await offer.waitFor({ state: 'detached', timeout: 15000 });

  const list = (dir: string) => fs.readdirSync(path.join(h.root, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(plugin\.yaml|md)$/.test(f)).sort();
  const want = (dir: string) => fs.readdirSync(path.resolve('fixtures/handbuch', dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(plugin\.yaml|md)$/.test(f)).sort();
  assert.deepEqual(list('components'), want('components'), 'all German starter types, in their categories');
  assert.deepEqual(list('templates'), want('templates'), 'all templates of the handbook');
  assert.match(fs.readFileSync(path.join(h.root, 'components/architektur/c4-context.plugin.yaml'), 'utf8'), /^origin: c4-context@\d+\/de$/m, 'copies know their catalog version');
  // The tree lists them: the section opens onto the categories
  const types = page.locator('.tools [role="treeitem"]', { hasText: 'Diagrammtypen' }).first();
  await types.click();
  await page.locator('.tools [role="treeitem"]', { hasText: 'architektur' }).first().waitFor();
  // One undo step takes all of it back
  await page.locator('main .cm-content').first().click();
  await page.keyboard.press('Control+Z');
  await page.waitForFunction(() => !!document.querySelector('.tree .shipped'), null, { timeout: 10000 });
  assert.equal(fs.existsSync(path.join(h.root, 'components/architektur/c4-context.plugin.yaml')), false, 'undo removes the types');
  assert.equal(fs.existsSync(path.join(h.root, 'templates/entscheidung.md')), false, 'undo removes the templates');
  await page.context().close();
} finally {
  await h.close();
  fs.rmSync(fixture, { recursive: true, force: true });
}
console.log('addShipped: ok');
