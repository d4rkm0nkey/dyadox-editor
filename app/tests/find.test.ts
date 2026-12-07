// Find in the page (editors/find.ts): the counter counts the whole document and knows the selected hit.
// The second part runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EditorState } from '@codemirror/state';
import { SearchQuery } from '@codemirror/search';
import { matchCount } from '../src/editors/find';
import { skipReason, startHarness } from './a11y/harness';

const doc = Array.from({ length: 2000 }, (_, i) => (i % 100 === 0 ? `Line ${i} Dyadox` : `line ${i}`)).join('\n');
const state = (anchor = 0, head = anchor) => EditorState.create({ doc, selection: { anchor, head } });
const q = (search: string, more: Partial<{ caseSensitive: boolean; regexp: boolean; wholeWord: boolean }> = {}) => new SearchQuery({ search, ...more });

assert.deepEqual(matchCount(state(), q('dyadox')), { n: 20, current: 0 }, 'all hits, also far below the visible part');
assert.deepEqual(matchCount(state(), q('Line', { caseSensitive: true })), { n: 20, current: 0 });
assert.deepEqual(matchCount(state(), q('line')), { n: 1001, current: 0 }, 'counting stops after the maximum');
assert.deepEqual(matchCount(state(), q('line'), 5000), { n: 2000, current: 0 });
const third = doc.indexOf('Dyadox', doc.indexOf('Dyadox', doc.indexOf('Dyadox') + 1) + 1);
assert.deepEqual(matchCount(state(third, third + 6), q('dyadox')), { n: 20, current: 3 }, 'the selected hit');
assert.deepEqual(matchCount(state(third, third + 3), q('dyadox')), { n: 20, current: 0 }, 'a selection that is no hit');
assert.deepEqual(matchCount(state(), q('(', { regexp: true })), { n: 0, current: 0 }, 'invalid expression');
assert.deepEqual(matchCount(state(), q('')), { n: 0, current: 0 });
assert.deepEqual(matchCount(state(), q('line 1', { wholeWord: true })), { n: 1, current: 0 });

console.log('find (count): ok');

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`find: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Darstellungen/Diagramme.md');
  const before = fs.readFileSync(file, 'utf8');
  const hits = before.match(/kunde/gi)!.length;
  const page = await h.open('#/Darstellungen/Diagramme.md');
  const count = page.locator('.sd-find-count');
  await page.locator('main .cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+f');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('main-field')), true, 'Ctrl+F puts the focus into the search field');
  await page.keyboard.type('Kunde');
  await page.waitForTimeout(200);
  assert.equal(await count.innerText(), `${hits} Treffer`, 'the counter covers the whole page');
  assert.ok(await page.locator('main .cm-searchMatch').count() < hits, 'some hits are outside the drawn part of the page');
  for (let i = 0; i < hits; i++) await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  assert.equal(await count.innerText(), `${hits} von ${hits}`);
  const scroller = (await page.locator('main .cm-scroller').boundingBox())!;
  const last = (await page.locator('main .cm-searchMatch-selected').boundingBox())!;
  assert.ok(last.y > scroller.y && last.y + last.height < scroller.y + scroller.height, 'Enter scrolls the last hit into view');
  await page.keyboard.press('Shift+Enter');
  assert.equal(await count.innerText(), `${hits - 1} von ${hits}`, 'Shift+Enter goes back');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.sd-find').count(), 0, 'Esc closes the bar');
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest('main .cm-content')), true, 'and the focus is back in the text');
  await page.keyboard.press('Control+f');
  await page.getByText('In allen Seiten weitersuchen').click();
  assert.equal(await page.locator('.srp input').first().inputValue(), 'Kunde', 'the search across all pages gets the term');
  await page.context().close();

  const read = await h.open('#/Darstellungen/Diagramme.md', { mode: 'read' });
  await read.keyboard.press('Control+f');
  await read.keyboard.type('Kunde');
  assert.equal(await read.locator('.sd-find-count').innerText(), `${hits} Treffer`, 'read mode finds');
  assert.equal(await read.getByPlaceholder('Ersetzen durch').isVisible(), false, 'but offers no replacing');
  await read.keyboard.press('Enter');
  await read.waitForTimeout(1500);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'the file is unchanged');
  await read.context().close();
} finally {
  await h.close();
}
console.log('find: ok');
