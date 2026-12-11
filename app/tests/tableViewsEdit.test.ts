// Editing the tables of bars and decision table in the properties editor: a cell typed in place, rows and (decision
// table, as in a Markdown table) columns added and removed; each change rewrites the text.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator } from 'playwright';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`tableViewsEdit: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Zahlen.md');
  /** Opens `text` as its own .viz file in the type's editor and returns a check for the saved file. */
  const open = async (name: string, text: string) => {
    const file = path.join(h.root, name);
    fs.writeFileSync(file, text);
    await page.evaluate((f) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: f, start: 0 } })), name);
    return async (re: RegExp, msg: string) => {
      for (let i = 0; i < 40 && !re.test(fs.readFileSync(file, 'utf8')); i++) await page.waitForTimeout(100);
      assert.match(fs.readFileSync(file, 'utf8'), re, msg);
    };
  };
  /** Types `text` into a cell and leaves it with Enter; waits first, the preview draws again right after opening. */
  const type = async (cell: Locator, text: string) => {
    await cell.waitFor();
    await page.waitForTimeout(300);
    await cell.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  };

  // Bars: a value with decimal comma, a new row with as many zeros, a row removed
  let saved = await open('Orders.viz', '<bars>\n  Mo: 12, 3\n  Di: 5, 1\n</bars>\n');
  const bars = page.locator('.pe .pv sd-bars');
  await type(bars.locator('tr[data-line="2"] td[data-col="1"]'), '7,5');
  await saved(/\n {2}Di: 7,5, 1\n/, 'the value is written as typed');
  await bars.locator('button[data-act="add"]').click();
  await saved(/\n {2}Di: 7,5, 1\n {2}\S+: 0, 0\n<\/bars>/, 'a new row with two zeros');
  await bars.locator('tr[data-line="1"] button[data-act="remove"]').click();
  await saved(/<bars>\n {2}Di: 7,5, 1\n/, 'the first row is gone');

  // Decision table: a condition, a new column behind the first, a rule removed, a new rule
  saved = await open('Rules.viz', '<decisions>\n  | Kunde | Betrag | → Versand |\n  |---|---|---|\n  | Neu | < 50 | Standard |\n  | Neu | >= 50 | frei |\n</decisions>\n');
  const dec = page.locator('.pe .pv sd-decisions');
  await type(dec.locator('tr[data-line="3"] td[data-col="1"]'), '< 40');
  await saved(/\n {2}\| Neu \| < 40 \| Standard \|\n/, 'the condition is changed');
  await dec.locator('th button[data-act="addCol"][data-c="0"]').click();
  await saved(/\n {2}\| Kunde \| \S.* \| Betrag \| → Versand \|\n {2}\|---\| --- \|---\|---\|\n {2}\| Neu \| {5}\| < 40 \| Standard \|\n/, 'a column behind "Kunde"');
  await dec.locator('tr[data-line="4"] button[data-act="removeRow"]').click();
  await saved(/\| Standard \|\n<\/decisions>/, 'the second rule is gone');
  await dec.locator('button[data-act="addRow"]').click();
  await saved(/\| Standard \|\n {2}\|[ |]+\|\n<\/decisions>/, 'a new empty rule');
  await dec.locator('tbody tr').nth(1).waitFor();
  console.log('tableViewsEdit: ok');
} finally {
  await h.close();
}
