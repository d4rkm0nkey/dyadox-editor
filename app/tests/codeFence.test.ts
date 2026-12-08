// The closing fence line of a code block shrinks to a small bottom padding (editors/codeBlocks.ts) and only opens
// when the cursor reaches it, e.g. with ArrowDown from the last code line. Edit and read mode.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`codeFence: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Fence.md'), '# Code\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\nBelow.\n');
  for (const mode of ['edit', 'read'] as const) {
    const page = await h.open('#/Fence.md', { mode });
    // Space from the surface edge to the text: above the header label, below the last code line
    // (a string, so tsx does not wrap the helper in a function the page does not know)
    const gaps = await page.evaluate(`(() => {
      const text = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
      const head = document.querySelector('main .cm-lp-codehead');
      const shut = document.querySelector('main .cm-lp-codeshut');
      return { top: text(head.querySelector('.cm-lp-codename')).top - head.getBoundingClientRect().top,
        bottom: shut.getBoundingClientRect().bottom - text(shut.previousElementSibling).bottom, fence: shut.getBoundingClientRect().height };
    })()`) as { top: number; bottom: number; fence: number };
    assert.ok(gaps.fence <= 8, `${mode}: closing fence line collapsed (${gaps.fence} px)`);
    assert.ok(Math.abs(gaps.bottom - gaps.top) <= 3, `${mode}: space below the code like above it (${gaps.bottom} vs ${gaps.top})`);
    if (mode === 'edit') {
      await page.getByText('const b = 2;').click();
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(200);
      const at = await page.evaluate(`(() => {
        const line = document.querySelector('main .cm-activeLine'), c = document.querySelector('main .cm-cursor').getBoundingClientRect();
        return { text: line.textContent, height: line.getBoundingClientRect().height, cursor: c.height };
      })()`) as { text: string; height: number; cursor: number };
      assert.equal(at.text, '```', 'ArrowDown from the last code line enters the closing fence');
      assert.ok(at.height > 15 && at.cursor > 10, `fence line opens with a visible cursor (line ${at.height} px, cursor ${at.cursor} px)`);
    }
    await page.context().close();
  }
  console.log('codeFence: ok');
} finally {
  await h.close();
}
