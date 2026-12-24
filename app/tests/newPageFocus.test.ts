// A page created with Mod+Alt+N opens with the focus in its editor, cursor below the heading: typing right away
// goes into the new page, without clicking into it first. An existing page with a YAML header opens with the cursor
// on its heading, not in the hidden header, and shows the "#" of that heading once the editor has the focus.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`newPageFocus: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Einstieg.md');
  await page.locator('main .cm-content').first().click();
  await page.keyboard.press('Control+Alt+KeyN');
  const input = page.getByRole('dialog').getByRole('textbox');
  await input.waitFor();
  await input.fill('Fokusprobe');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.closest('main .cm-content') !== null, null, { timeout: 2000 });
  await page.keyboard.type('Sofort getippt');
  await page.waitForTimeout(1500);
  const file = path.join(h.root, 'Einstieg', 'Fokusprobe.md');
  assert.equal(fs.readFileSync(file, 'utf8'), '# Fokusprobe\n\nSofort getippt', 'typed text lands below the heading of the new page');
  await page.context().close();

  // A page with a header: the cursor stands on the heading below it
  const adr = await h.open('#/Entscheidungen/0001-entscheidungen-festhalten.md');
  const active = adr.locator('main .cm-activeLine').first();
  await active.waitFor();
  assert.match(await active.innerText(), /Entscheidungen als Seiten festhalten/, 'the cursor starts on the heading');
  // Untouched, with the focus in the editor, the heading shows its "#": the cursor stands before it, and typing lands
  // where it appears
  await adr.locator('main .cm-content').first().focus();
  await adr.waitForFunction(() => /^# /.test((document.querySelector('main .cm-activeLine') as HTMLElement | null)?.innerText ?? ''));

  // A page chosen in the quick open (Mod+K) gets the focus like one opened from the tree: no click needed, and the
  // heading shows its "#" with the cursor before it (the palette keeps the focus while it fades out)
  await adr.keyboard.press('Control+KeyK');
  await adr.keyboard.type('Einstieg');
  await adr.waitForTimeout(200);
  await adr.keyboard.press('Enter');
  await adr.waitForFunction(() => document.activeElement?.closest('main .cm-content') !== null, null, { timeout: 2000 });
  await adr.waitForFunction(() => /^# Einstieg/.test((document.querySelector('main .cm-activeLine') as HTMLElement | null)?.innerText ?? ''));
  await adr.context().close();
} finally {
  await h.close();
}
console.log('newPageFocus: ok');
