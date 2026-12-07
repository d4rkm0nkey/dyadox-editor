// Read mode must not change the page: no menu at the selection, and the formatting shortcuts do nothing.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';
import { COMMANDS } from '../src/core/commandDefs';
import { keysFor } from '../src/core/keys';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`readMode: skipped (${skip})`);
  process.exit(0);
}

const FORMAT = ['md.bold', 'md.italic', 'md.strike', 'md.code', 'md.link', 'md.paragraph', 'md.h1', 'md.h2', 'md.h3',
  'md.ul', 'md.ol', 'md.task', 'md.quote', 'md.table', 'md.rule'];

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Einstieg.md');
  const before = fs.readFileSync(file, 'utf8');
  const page = await h.open('#/Einstieg.md', { mode: 'read' });
  const content = page.locator('main .cm-content');
  const shown = await content.innerText();
  await content.getByText('Drei Ansichten einer Seite').dblclick();
  assert.ok(await page.evaluate(() => !!getSelection()?.toString()), 'text is selected');
  assert.equal(await page.locator('.cm-sd-bubble').count(), 0, 'no menu at the selection');
  for (const id of FORMAT) {
    for (const key of keysFor(COMMANDS.find((d) => d.id === id)!.keys, 'de')) await page.keyboard.press(key.replace('Mod', 'ControlOrMeta'));
  }
  await page.waitForTimeout(1500);
  assert.equal(await content.innerText(), shown, 'the page shows the same text');
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'the file is unchanged');
  await page.context().close();
} finally {
  await h.close();
}
console.log('readMode: ok');
