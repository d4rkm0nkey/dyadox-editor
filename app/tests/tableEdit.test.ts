// Tables in the live preview (editors/tableEdit.ts): cells are edited in the drawn table, Tab/Enter move on and add
// rows, the handle menu adds columns, every step is undoable; read mode changes nothing; the source stays reachable.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`tableEdit: skipped (${skip})`);
  process.exit(0);
}

const PAGE = '# Tabelle\n\nDavor\n\n| Name | Ort |\n|---|---|\n| Anna | Köln |\n\nDanach\n';
const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Tabelle.md');
  fs.writeFileSync(file, PAGE);
  const saved = async (text: string) => {
    for (let i = 0; i < 40 && fs.readFileSync(file, 'utf8') !== text; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(fs.readFileSync(file, 'utf8'), text);
  };
  const page = await h.open('#/Tabelle.md');
  const box = page.locator('.cm-lp-tablebox');
  const field = box.getByRole('textbox');

  // Keyboard: ↓ stops at the table, Tab edits its first cell, Esc goes back to the text
  await page.getByText('Davor').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  assert.equal(await field.getAttribute('aria-label'), 'Zelle in Zeile 1, Spalte Name');
  await page.keyboard.press('Escape');
  assert.equal(await field.count(), 0);

  await box.getByText('Köln').click();
  assert.equal(await field.getAttribute('aria-label'), 'Zelle in Zeile 2, Spalte Ort');
  assert.equal(await field.inputValue(), 'Köln');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Bonn | Rhein');
  await page.keyboard.press('Tab');
  await field.waitFor();
  assert.equal(await field.getAttribute('aria-label'), 'Zelle in Zeile 3, Spalte Name', 'Tab in the last cell adds a row');
  await page.keyboard.type('Ben');
  await page.keyboard.press('Enter');
  await field.waitFor();
  await page.keyboard.press('Escape');
  await saved(PAGE.replace('| Anna | Köln |', '| Anna | Bonn \\| Rhein |\n| Ben |   |\n|   |   |'));
  assert.equal(await field.count(), 0, 'Esc leaves the table');

  // Handle at the column: insert a column to the right
  await box.getByText('Name', { exact: true }).hover();
  await box.getByRole('button', { name: 'Spalte „Name“' }).click();
  await page.getByText('Spalte rechts einfügen').click();
  await field.waitFor();
  assert.equal(await field.getAttribute('aria-label'), 'Zelle in Zeile 1, Spalte ', 'the new column is being edited');
  await page.keyboard.type('Alter');
  await page.keyboard.press('Escape');
  const withColumn = '| Name | Alter | Ort |\n|---| --- |---|\n| Anna |     | Bonn \\| Rhein |\n| Ben |     |   |\n|   |     |   |';
  await saved(PAGE.replace(/\| Name[\s\S]*Köln \|/, withColumn));
  await page.keyboard.press('ControlOrMeta+z');
  await saved(PAGE.replace(/\| Name[\s\S]*Köln \|/, withColumn.replace(' Alter ', '     ')));

  // The source: monospace, the pipes lined up by padding
  await box.hover();
  await box.getByRole('button', { name: 'Quelltext im Dokument anzeigen' }).click();
  const rows = page.locator('.cm-line.cm-lp-table');
  assert.equal(await rows.count(), 5);
  assert.match(await rows.first().evaluate((e) => getComputedStyle(e).fontFamily), /mono/i);
  // The closing pipes stand one below the other
  const ends = await rows.evaluateAll((els) => els.map((e) => {
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    while (walker.nextNode()) last = walker.currentNode as Text;
    const r = document.createRange();
    r.setStart(last!, last!.length - 1);
    r.setEnd(last!, last!.length);
    return Math.round(r.getBoundingClientRect().left);
  }));
  assert.ok(ends.every((x) => x === ends[0]), `pipes line up: ${ends.join(', ')}`);
  await page.context().close();

  // Read mode: a click edits nothing
  const read = await h.open('#/Tabelle.md', { mode: 'read' });
  await read.locator('.cm-lp-tablebox').getByText('Anna').click();
  assert.equal(await read.locator('.cm-lp-tablebox').getByRole('textbox').count(), 0, 'no text field when reading');
  assert.equal(await read.locator('.cm-lp-tablehandle:visible').count(), 0, 'no handles when reading');
  await read.context().close();
} finally {
  await h.close();
}
console.log('tableEdit: ok');
