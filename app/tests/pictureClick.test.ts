// A picture that loads after its page was drawn pushes the text below it down: a click there still hits the line it is
// on, also on a page shorter than the window (CodeMirror does not notice by itself, editors/livePreview.ts).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) { console.log(`pictureClick: skipped (${skip})`); process.exit(0); }

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Short.md');
  fs.writeFileSync(file, '# Short\n\n![Picture](Short/tall.svg)\n\nOne.\n\nTwo.\n\nThree.\n');
  fs.mkdirSync(path.join(h.root, 'Short'), { recursive: true });
  fs.writeFileSync(path.join(h.root, 'Short/tall.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="180"><rect width="200" height="180" fill="teal"/></svg>');
  const page = await h.open('#/Short.md');
  const text = page.locator('main .cm-content');
  await page.route(/tall\.svg/, async (r) => { await new Promise((ok) => setTimeout(ok, 800)); await r.continue(); });
  await page.reload();
  await text.locator('img[src*="tall.svg"]').first().evaluate(async (i: HTMLImageElement) => { await i.decode(); });
  await page.waitForTimeout(300);
  await text.getByText('One.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Here.');
  for (let i = 0; i < 40 && !fs.readFileSync(file, 'utf8').includes('Here.'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.match(fs.readFileSync(file, 'utf8'), /\n\nOne\. Here\.\n\nTwo\.\n/);
} finally {
  await h.close();
}
console.log('pictureClick: ok');
