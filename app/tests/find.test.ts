// Find in the page (editors/find.ts): the counter counts the whole document and knows the selected hit.
// The second part runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EditorState } from '@codemirror/state';
import { SearchQuery, getSearchQuery } from '@codemirror/search';
import { matchCount, findInPage } from '../src/editors/find';
import { makePattern, findMatches, type FindOptions } from '../src/core/search';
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

// The same switches find the same hits in the page and across pages (core/search.ts)
{
  const text = 'Lager und lager.\nab\nLäger Lager_x Größe\n\tTab a\\nb\n foo x foo\nxa\nb STRASSE straße';
  const page = EditorState.create({ doc: text, extensions: findInPage() });
  const inPage = (search: string, o: FindOptions) => {
    const cursor = new SearchQuery({ ...getSearchQuery(page), search, caseSensitive: o.caseSensitive, wholeWord: o.wholeWord, regexp: o.regex }).getCursor(page);
    const out: [number, number][] = [];
    for (let m = cursor.next(); !m.done; m = cursor.next()) if (m.value.to > m.value.from) out.push([m.value.from, m.value.to]);
    return out;
  };
  const acrossPages = (search: string, o: FindOptions) => findMatches(text, makePattern(search, o)!).map((m) => [m.start, m.end]);
  const cases: [string, FindOptions][] = [
    ['lager', {}], ['Lager', { caseSensitive: true }], ['straße', {}], ['\\n', {}], ['\\t', {}], ['a\\nb', {}],
    ['^Lager', { regex: true }], ['lager.$', { regex: true }], ['b$', { regex: true }], ['^\\s*foo', { regex: true }],
    ['a\\nb', { regex: true }], ['a.b', { regex: true }], ['a\\sb', { regex: true }], ['\\t\\w+', { regex: true }],
    ['ger', { wholeWord: true }], ['Größe', { wholeWord: true }], [' foo', { wholeWord: true }], ['foo ', { wholeWord: true }],
    ['\\w+', { regex: true, wholeWord: true }],
  ];
  for (const [search, o] of cases) {
    const hits = acrossPages(search, o);
    assert.deepEqual(inPage(search, o), hits, `${search} ${JSON.stringify(o)}`);
  }
  assert.ok(acrossPages('\\n', {}).length && acrossPages('b$', { regex: true }).length, 'the cases find something');
}
console.log('find (same as across pages): ok');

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
  const bubble = page.locator('.cm-sd-bubble');
  assert.equal(await bubble.count(), 0, 'no formatting menu at the selected hit');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.sd-find').count(), 0, 'Esc closes the bar');
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest('main .cm-content')), true, 'and the focus is back in the text');
  assert.equal(await bubble.count(), 1, 'the hit stays selected and gets the formatting menu as any selection');
  await page.keyboard.press('Control+f');
  for (const option of await page.locator('.sd-find-opt').all()) await option.click();
  await page.locator('.sd-find input[main-field]').fill('Kunde\\w*');
  const barHits = Number((await count.innerText()).match(/\d+/)![0]);
  assert.equal(barHits, before.match(/(?<![\p{L}\p{N}_])Kunde\w*(?![\p{L}\p{N}_])/gu)!.length);
  await page.getByText('In allen Seiten weitersuchen').click();
  const panel = page.locator('aside.srp');
  assert.equal(await panel.locator('input').first().inputValue(), 'Kunde\\w*', 'the search across all pages gets the term');
  assert.equal(await panel.locator('.opts button[aria-pressed="true"]').count(), 3, 'and the options');
  const row = panel.locator('section.page', { hasText: 'Diagramme' }).locator('.cnt');
  assert.equal(Number(await row.innerText()), barHits, 'and finds the same hits in the page');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+F');
  assert.equal(await panel.locator('.opts button[aria-pressed="true"]').count(), 0, 'opened directly, the options do not stick');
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
