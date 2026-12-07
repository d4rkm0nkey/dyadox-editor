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

  // Inline HTML appears as on the built page: <mark> as an element, the tags not as text; forbidden stays source
  fs.writeFileSync(path.join(h.root, 'Inline.md'), 'A <mark>marked **bold**</mark> word and <span onclick="x()">no</span>.\n');
  const inline = await h.open('#/Inline.md', { mode: 'read' });
  const text = inline.locator('main .cm-content');
  await text.getByText('marked').click();
  assert.equal(await text.locator('mark').innerText(), 'marked bold', 'mark element with the content');
  assert.ok(!(await text.innerText()).includes('<mark>'), 'the tags are not visible');
  assert.ok((await text.innerText()).includes('<span onclick="x()">'), 'a forbidden tag stays source');
  await inline.context().close();
} finally {
  await h.close();
}
console.log('readMode: ok');
