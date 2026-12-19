// The search button in the sidebar looks like a field: typing on it opens the search with the typed text in it,
// so nobody types into it and wonders why nothing happens.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`searchButtonType: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Einstieg.md');
  await page.locator('aside button.search').focus();
  await page.keyboard.type('Tast');
  const input = page.locator('[role="combobox"]');
  await input.waitFor();
  assert.equal(await input.inputValue(), 'Tast', 'all typed letters land in the search, none lost');
  await page.keyboard.type('a');
  assert.equal(await input.inputValue(), 'Tasta', 'the cursor is at the end');
  await page.keyboard.press('Escape');
  await input.waitFor({ state: 'detached' });
  // Enter still presses the button: empty search
  await page.locator('aside button.search').focus();
  await page.keyboard.press('Enter');
  await input.waitFor();
  assert.equal(await input.inputValue(), '', 'Enter opens an empty search');
  await page.context().close();
} finally {
  await h.close();
}
console.log('searchButtonType: ok');
