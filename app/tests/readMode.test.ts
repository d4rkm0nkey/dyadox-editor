// Read mode must not change the page: no menu at the selection, and the formatting shortcuts do nothing. It reads like a page:
// no caret, the readable width and an outline of the sections.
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
  assert.ok(await page.locator('main .cm-cursor').evaluateAll((els) => els.every((e) => !(e as HTMLElement).checkVisibility())), 'no caret');

  // Outline at the right margin: the H2s of the page, a click scrolls there and marks the section
  const outline = page.getByRole('navigation', { name: 'Auf dieser Seite' });
  assert.deepEqual(await outline.getByRole('button').allInnerTexts(), ['Die Oberfläche', 'Drei Ansichten einer Seite', 'Speichern', 'Rückgängig', 'Links folgen']);
  await outline.getByRole('button', { name: 'Speichern' }).click();
  await page.waitForTimeout(800);
  assert.equal(await outline.locator('[aria-current]').innerText(), 'Speichern', 'the section is marked');
  const top = await content.locator('.cm-line', { hasText: /^Speichern/ }).evaluate((e) => e.getBoundingClientRect().top - e.closest('.cm-scroller')!.getBoundingClientRect().top);
  assert.ok(top >= 0 && top < 120, `the heading is at the top (${top})`);

  // Reading uses the readable width whatever the setting says; the setting applies when editing again
  const pageWidth = () => page.locator('main .host').evaluate((e) => e.style.getPropertyValue('--sd-page-width'));
  await page.keyboard.press('Control+,');
  await page.getByRole('dialog').getByRole('radio', { name: 'Breit', exact: true }).first().check();
  await page.keyboard.press('Escape');
  assert.equal(await pageWidth(), '740px', 'readable while reading');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  assert.equal(await pageWidth(), '1120px', 'the setting when editing');
  assert.equal(await outline.count(), 0, 'no outline when editing');
  await page.context().close();

  // A page that asks for its own width keeps it when read, and then has no outline
  fs.writeFileSync(path.join(h.root, 'Board.md'), '---\nwidth: wide\n---\n\n## A\n\n## B\n\n## C\n');
  const board = await h.open('#/Board.md', { mode: 'read' });
  assert.equal(await board.locator('main .host').evaluate((e) => e.style.getPropertyValue('--sd-page-width')), '1120px');
  assert.equal(await board.locator('main nav.outline').count(), 0);
  await board.context().close();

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
