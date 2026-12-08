// Search & replace across pages: without a replacement the main button stays disabled, deleting matches is a side
// action behind a confirmation, and the notice afterwards undoes all pages at once, but only while the replace is the
// last step.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`searchReplace: skipped (${skip})`);
  process.exit(0);
}

const WORD = 'Tabelle';
const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const pages = fs.readdirSync(h.root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md') && fs.readFileSync(path.join(h.root, f), 'utf8').includes(WORD));
  assert.ok(pages.length > 1, 'the word occurs in several pages');
  const before = new Map(pages.map((f) => [f, fs.readFileSync(path.join(h.root, f), 'utf8')]));
  const page = await h.open('#/Einstieg.md');
  await page.keyboard.press('Control+Shift+F');
  const panel = page.locator('aside.srp');
  await panel.getByRole('textbox', { name: 'Suchen' }).fill(WORD);
  const main = panel.locator('button.primary');
  await assert.doesNotReject(panel.locator('section.page').first().waitFor());
  assert.ok(await main.isDisabled(), 'main button disabled without a replacement');
  assert.equal((await main.innerText()).trim(), 'Alle ersetzen');

  await panel.getByRole('button', { name: 'Treffer löschen …' }).click();
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.innerText(), new RegExp(`Stellen? in ${pages.length} Seiten löschen\\?`));
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await page.waitForTimeout(800);
  for (const [f, text] of before) assert.equal(fs.readFileSync(path.join(h.root, f), 'utf8'), text, `${f} unchanged after cancel`);

  await panel.getByRole('button', { name: 'Treffer löschen …' }).click();
  await dialog.getByRole('button', { name: 'Löschen' }).click();
  await page.waitForTimeout(1500);
  for (const f of pages) assert.ok(!fs.readFileSync(path.join(h.root, f), 'utf8').includes(WORD), `${f}: matches deleted`);

  await page.locator('button.act', { hasText: 'Rückgängig' }).click();
  await page.waitForTimeout(1500);
  for (const [f, text] of before) assert.equal(fs.readFileSync(path.join(h.root, f), 'utf8'), text, `${f} restored by the notice`);

  await panel.getByRole('textbox', { name: 'Ersetzen durch' }).fill('Tafel');
  await page.waitForTimeout(400);
  assert.ok(await main.isEnabled(), 'main button enabled with a replacement');

  // The undo button belongs to the replace step: typing afterwards takes it away and stays
  await main.click();
  const undoBtn = page.locator('button.act', { hasText: 'Rückgängig' });
  await undoBtn.waitFor();
  await page.locator('.cm-content').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Getippt');
  await page.waitForTimeout(1500);
  assert.equal(await undoBtn.count(), 0, 'undo button gone after typing');
  assert.ok(fs.readFileSync(path.join(h.root, 'Einstieg.md'), 'utf8').includes(' Getippt'), 'typed text kept');
  await page.context().close();
} finally {
  await h.close();
}
console.log('searchReplace: ok');
