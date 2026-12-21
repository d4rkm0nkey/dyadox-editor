// Vim mode at a drawn diagram in the page editor: dd removes the whole block, not only its first line (the opening
// tag); with a count the block counts as one line, like for j/k (editors/vimMode.ts, expandToLine).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`vimBlocks: skipped (${skip})`);
  process.exit(0);
}

const text = '# Vim\n\nBefore.\n\n<flow>\nA -> B\n</flow>\n\nAfter.\n';

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  await fetch(`${h.base}api/prefs?kind=settings`, { method: 'POST', body: JSON.stringify({ 'keyboard.preset': 'vim' }) });
  const file = path.join(h.root, 'Vim.md');

  /** Opens the page fresh, clicks into the line with `from`, presses `keys` and returns the saved text. */
  const run = async (from: string, keys: string[]) => {
    fs.writeFileSync(file, text);
    const page = await h.open('#/Vim.md');
    await page.locator('main .cm-line', { hasText: from }).click();
    for (const k of keys) await page.keyboard.press(k);
    let saved = text;
    for (let i = 0; i < 30 && saved === text; i++) {
      await page.waitForTimeout(200);
      saved = fs.readFileSync(file, 'utf8');
    }
    await page.context().close();
    return saved;
  };

  assert.equal(await run('Before.', ['j', 'j', 'd', 'd']), '# Vim\n\nBefore.\n\n\nAfter.\n', 'dd from above removes the whole diagram');
  assert.equal(await run('After.', ['k', 'k', 'd', 'd']), '# Vim\n\nBefore.\n\n\nAfter.\n', 'dd from below removes the whole diagram');
  assert.equal(await run('Before.', ['j', 'j', '2', 'd', 'd']), '# Vim\n\nBefore.\n\nAfter.\n', '2dd takes the diagram and the line after it');
  assert.equal(await run('Before.', ['3', 'd', 'd']), '# Vim\n\n\nAfter.\n', '3dd before a diagram counts it as one line');
} finally {
  await h.close();
}
console.log('vimBlocks: ok');
