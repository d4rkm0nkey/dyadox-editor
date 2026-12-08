// Changes from outside: the open page reports at once and shows the new text, changes to other files
// share a single notice with a count instead of one notice per file.
// The open page deleted outside shows the "does not exist" view and can be created again with its last text.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`outsideChange: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Einstieg.md');
  const toast = page.locator('.toasts .toast');
  for (const f of ['Anpassen.md', 'Bearbeiten.md', 'Befehl.md', 'KI.md', 'Schreiben.md']) {
    fs.appendFileSync(path.join(h.root, f), '\nOutside 1.\n');
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(1500);
  assert.equal(await toast.count(), 1, 'one notice');
  assert.equal(await toast.innerText(), '5 Dateien wurden außerhalb geändert und neu geladen.');

  fs.appendFileSync(path.join(h.root, 'Einstieg.md'), '\nOutside paragraph.\n');
  await page.waitForTimeout(1500);
  assert.equal(await toast.innerText(), 'Einstieg.md wurde außerhalb geändert und neu geladen.');
  await page.locator('main .cm-content').press('Control+End');   // the editor only renders lines near the view
  assert.ok((await page.locator('main .cm-content').innerText()).includes('Outside paragraph.'), 'the new text is shown');

  // Broken links follow pages added, deleted or changed outside (counter in the sidebar), without reloading
  const broken = page.locator('#sd-side .broken');
  assert.equal(await broken.count(), 0, 'no broken link at the start');
  fs.writeFileSync(path.join(h.root, 'Kaputt.md'), '# Kaputt\n\n[x](Fehlt.md)\n');
  await broken.waitFor({ timeout: 3000 });   // new page with a broken link
  fs.writeFileSync(path.join(h.root, 'Fehlt.md'), '# Fehlt\n');
  await broken.waitFor({ state: 'detached', timeout: 3000 });   // missing target created
  fs.rmSync(path.join(h.root, 'Fehlt.md'));
  await broken.waitFor({ timeout: 3000 });   // target deleted
  fs.rmSync(path.join(h.root, 'Kaputt.md'));
  await broken.waitFor({ state: 'detached', timeout: 3000 });
  fs.appendFileSync(path.join(h.root, 'Anpassen.md'), '\n[y](Nirgends.md)\n');
  await broken.waitFor({ timeout: 3000 });   // existing page changed

  // Deleted and written again at once (editors, git checkout): reloads, no "does not exist" view
  const ki = path.join(h.root, 'KI.md');
  await page.goto(`${h.base}?ui=de#/KI.md`);
  await page.locator('main .cm-content').waitFor();
  fs.rmSync(ki);
  fs.writeFileSync(ki, '# KI\n\nRewritten outside.\n');
  await page.waitForTimeout(1500);
  assert.ok((await page.locator('main .cm-content').innerText()).includes('Rewritten outside.'), 'rewritten text shown');

  // The open page is deleted outside right after typing: hint, the save does not bring the file back
  await page.locator('main .cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Last words.');
  fs.rmSync(ki);
  await page.waitForTimeout(1500);
  assert.ok((await page.locator('main').innerText()).includes('Sie wurde außerhalb von Dyadox gelöscht.'), 'deleted hint');
  await page.keyboard.type('more');
  await page.waitForTimeout(1000);
  assert.ok(!fs.existsSync(ki), 'stays deleted');
  await page.getByRole('button', { name: 'Wieder anlegen' }).click();
  await page.locator('main .cm-content').waitFor();
  await page.waitForTimeout(500);
  assert.equal(fs.readFileSync(ki, 'utf8'), '# KI\n\nRewritten outside.\n Last words.', 'created again with the last text');

  // Deleted, then back from outside later with other text: the page opens again with the text from disk
  await page.waitForTimeout(1500);   // the server counts events up to 1.5 s after an own write as own
  fs.rmSync(ki);
  await page.waitForTimeout(1500);
  assert.ok((await page.locator('main').innerText()).includes('Sie wurde außerhalb von Dyadox gelöscht.'), 'deleted hint again');
  fs.writeFileSync(ki, '# KI\n\nBack from outside.\n');
  await page.locator('main .cm-content').waitFor();
  await page.waitForTimeout(500);
  assert.ok((await page.locator('main .cm-content').innerText()).includes('Back from outside.'), 'opens again with the text from disk');

  // Renamed outside with the same text: the page follows
  fs.renameSync(ki, path.join(h.root, 'KI2.md'));
  await page.waitForFunction(() => location.hash === '#/KI2.md', null, { timeout: 5000 });   // follows the rename
  assert.ok((await page.locator('main .cm-content').innerText()).includes('Back from outside.'), 'renamed page shown');
  await page.context().close();
} finally {
  await h.close();
}
console.log('outsideChange: ok');
