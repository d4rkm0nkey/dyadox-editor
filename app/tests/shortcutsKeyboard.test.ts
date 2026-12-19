// Shortcuts by keyboard: the hint bar shows the shortcut that works where the focus is (in the text editor
// Ctrl+# instead of "?"), and the shortcuts overview can be used without a mouse: arrows in the search field choose
// a row, Enter records a new shortcut for it, Esc cancels and leaves the focus in the search field.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`shortcutsKeyboard: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
// The hints below name the QWERTZ keys: fix the layout, the machine running the test may have another one
fs.mkdirSync(path.join(process.env.XDG_CONFIG_HOME!, 'dyadox'), { recursive: true });
fs.writeFileSync(path.join(process.env.XDG_CONFIG_HOME!, 'dyadox', 'settings.json'), JSON.stringify({ 'keyboard.layout': 'de' }));
try {
  const page = await h.open('#/Einstieg.md');
  // Keyboard mode (hint bar) starts with an F key: F6 cycles the regions, until the editor has the focus
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('F6');
    if (await page.evaluate(() => !!document.activeElement?.closest('main .cm-content'))) break;
  }
  const bar = page.locator('footer.hints');
  await bar.waitFor();
  const help = bar.locator('.h', { hasText: 'Tastenkürzel' });
  assert.equal((await help.locator('kbd').allInnerTexts()).join(' '), 'Strg+#', 'in the editor the hint names the chord, not "?"');

  await page.keyboard.press('Control+#');
  const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
  await dialog.waitFor();
  const search = dialog.locator('input.q');
  assert.ok(await search.evaluate((el) => el === document.activeElement), 'search field has the focus');
  const first = await dialog.locator('.row.on dt').innerText();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const third = await dialog.locator('.row.on dt').innerText();
  assert.notEqual(third, first, 'arrows move the chosen row');
  assert.equal(await dialog.locator('.row').nth(2).evaluate((el) => el.classList.contains('on')), true, 'third row chosen');
  await page.keyboard.press('Enter');
  await dialog.locator('.row.on .rec-sink').waitFor();
  assert.ok(await dialog.locator('.row.on .rec-sink').evaluate((el) => el === document.activeElement), 'Enter records for the chosen row');
  await page.keyboard.press('Escape');
  await dialog.locator('.rec-sink').waitFor({ state: 'detached' });
  assert.ok(await search.evaluate((el) => el === document.activeElement), 'after Esc the focus is back in the search field');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.context().close();
} finally {
  await h.close();
}
console.log('shortcutsKeyboard: ok');
