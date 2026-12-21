// The visual mode in the browser (editors/visual.ts): no Markdown character shows, also not on the cursor line; typing,
// the arrow keys, Backspace and Enter change the text as tests/visual.test.ts expects, and a code block keeps its fences.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`visualBrowser: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const config = path.join(process.env.XDG_CONFIG_HOME!, 'dyadox');
  fs.mkdirSync(config, { recursive: true });
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ 'editor.writing': 'visual' }));
  const file = path.join(h.root, 'Visuell.md');
  fs.writeFileSync(file, '# Kulanz\n\nDie **Retoure** wird [erstattet](Einstieg.md).\n\n```js\nconst a = 1;\n```\n\nEnde\n');
  const page = await h.open('#/Visuell.md');
  // What one sees: the closing fence line of a code block stays in the DOM, shrunk to a padding (codeBlocks.ts)
  const text = () => page.evaluate(`[...document.querySelectorAll('main .cm-content > *')]
    .filter((el) => el.getBoundingClientRect().height > 8).map((el) => el.innerText).join('\\n')`) as Promise<string>;
  const saved = async (want: string) => {
    for (let i = 0; i < 40 && fs.readFileSync(file, 'utf8') !== want; i++) await page.waitForTimeout(100);
    assert.equal(fs.readFileSync(file, 'utf8'), want);
  };

  // Click into the bold word: the cursor line shows no Markdown
  await page.locator('main .cm-content').getByText('Retoure').click();
  await page.waitForTimeout(150);
  const shown = await text();
  for (const mark of ['**', '](', '# ', '```']) assert.ok(!shown.includes(mark), `"${mark}" does not show: ${JSON.stringify(shown)}`);

  // End of the word, then type: the text goes into the bold word (coming from inside it)
  await page.keyboard.press('Home');
  for (let i = 0; i < 'Die Retoure'.length; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.type('n');
  await saved('# Kulanz\n\nDie **Retouren** wird [erstattet](Einstieg.md).\n\n```js\nconst a = 1;\n```\n\nEnde\n');
  // One step on, back again: now outside it
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('!');
  await saved('# Kulanz\n\nDie **Retouren**! wird [erstattet](Einstieg.md).\n\n```js\nconst a = 1;\n```\n\nEnde\n');
  await page.keyboard.press('Backspace');
  // Enter in the middle of the bold word: two paragraphs, both bold
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await saved('# Kulanz\n\nDie **Retou**\n\n**ren** wird [erstattet](Einstieg.md).\n\n```js\nconst a = 1;\n```\n\nEnde\n');
  await page.keyboard.press('Backspace');
  await saved('# Kulanz\n\nDie **Retouren** wird [erstattet](Einstieg.md).\n\n```js\nconst a = 1;\n```\n\nEnde\n');

  // Home at the heading: the cursor stands after the #, typing changes the title
  await page.locator('main .cm-content').getByText('Kulanz').click();
  await page.keyboard.press('Home');
  await page.keyboard.type('Neue ');
  for (let i = 0; i < 40 && !fs.readFileSync(file, 'utf8').startsWith('# Neue Kulanz'); i++) await page.waitForTimeout(100);
  assert.ok(fs.readFileSync(file, 'utf8').startsWith('# Neue Kulanz\n'), 'typed after the hidden #');

  // ArrowDown from the last code line and typing: a new paragraph, the fence stays whole
  await page.locator('main .cm-content').getByText('const a = 1;').click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('x');
  for (let i = 0; i < 40 && !fs.readFileSync(file, 'utf8').includes('```\nx'); i++) await page.waitForTimeout(100);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.includes('const a = 1;\n```\nx') || after.includes('const a = 1;\n```\n\nx'), `fence whole: ${JSON.stringify(after)}`);
  const lines = await text();
  assert.ok(!lines.includes('```'), 'the fences stay hidden');

  // Toolbar: the paragraph format shows what applies and sets it
  const editor = page.locator('main .cm-content');
  await editor.getByText('Ende').click();
  const format = page.locator('main .fmt .dd > button');
  assert.match(await format.innerText(), /Normaler Text/);
  await format.click();
  await page.locator('main .fmt .menu').getByRole('button', { name: /Überschrift 2/ }).click();
  for (let i = 0; i < 40 && !fs.readFileSync(file, 'utf8').includes('## Ende'); i++) await page.waitForTimeout(100);
  assert.ok(fs.readFileSync(file, 'utf8').endsWith('\n## Ende\n'));
  assert.match(await format.innerText(), /Überschrift 2/);
  // Ctrl+B in a word makes the word bold, the button shows it
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Control+b');
  for (let i = 0; i < 40 && !fs.readFileSync(file, 'utf8').includes('## **Ende**'); i++) await page.waitForTimeout(100);
  assert.ok(fs.readFileSync(file, 'utf8').includes('## **Ende**'));
  assert.equal(await page.locator('main .fmt button.on').count(), 1, 'bold is pressed');

  // Link window: a click shows the target; "Change" searches pages
  await editor.getByText('erstattet').click();
  const win = page.locator('.cm-sd-linkwin');
  await win.waitFor();
  assert.match(await win.innerText(), /Einstieg\.md/);
  await win.getByRole('button', { name: 'Ändern' }).click();
  await page.keyboard.type('Bearb');
  await win.getByRole('option').first().waitFor();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 40 && !fs.readFileSync(file, 'utf8').includes('[erstattet](Bearbeiten.md)'); i++) await page.waitForTimeout(100);
  assert.ok(fs.readFileSync(file, 'utf8').includes('[erstattet](Bearbeiten.md)'), fs.readFileSync(file, 'utf8'));
  // Remove: the text stays
  await editor.getByText('erstattet').click();
  await win.getByRole('button', { name: 'Entfernen' }).click();
  for (let i = 0; i < 40 && fs.readFileSync(file, 'utf8').includes('[erstattet]'); i++) await page.waitForTimeout(100);
  assert.ok(fs.readFileSync(file, 'utf8').includes('wird erstattet.'));

  await page.context().close();
  console.log('visualBrowser: ok');
} finally {
  await h.close();
}
