// Marks while writing (src/editors/problems.ts) in the built app: wavy underline, red line number, bar, window at the
// mouse, F8 and the repair, in the page editor and in the source below a diagram. Runs in a headless Chromium;
// skipped without it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`problemMarks: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbook-en'));
const TEXT = `# Orders

Goes <flwo>on</flwo>.

<flow direction="lr">
  Order [db] -> Check [desicion]
  Check => Ship
</flow>

- List

  \`\`\`mermaid
  flowchart LR
    A -->> B
  \`\`\`

End
`;
const files = { text: 'Text.md', edit: 'Edit.md', visual: 'Visual.md', graph: 'Graph.md', mermaid: 'Mermaid.md', type: 'Type.md' };
for (const f of Object.values(files)) fs.writeFileSync(path.join(h.root, f), TEXT);
fs.writeFileSync(path.join(h.root, files.type), '# T\n\n<kiosk></kiosk>\n');
fs.writeFileSync(path.join(h.root, 'Sound.md'), '# Sound\n\n<flow>\n  A -> B\n</flow>\n');

const marked = (p: Page) => p.locator('.cm-problem').evaluateAll((els) => [...new Set(els.map((e) => `${e.classList.contains('warning') ? 'w ' : ''}${e.textContent}`))]);
const bar = (p: Page) => p.locator('.sd-problem-bar');
const message = (p: Page) => p.locator('.sd-problem-text').textContent();
const onDisk = (f: string) => fs.readFileSync(path.join(h.root, f), 'utf8');
const open = (p: Page, kind: string, file: string, start: number) => p.evaluate((detail) => window.dispatchEvent(new CustomEvent('sd-open', { detail })), { kind, file, start });
const asText = async (p: Page) => { await p.getByRole('button', { name: 'Text', exact: false }).filter({ hasText: /^Text$/ }).first().click(); };
async function until(what: string, test: () => Promise<boolean> | boolean) {
  const end = Date.now() + 8000;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`waited in vain: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const cases: Record<string, () => Promise<void>> = {
  // Everything at once in the text view: marks, line numbers, the bar with the next problem, F8 around, the repair
  async text() {
    const p = await h.open(`#/${files.text}`, { locale: 'en' });
    await asText(p);
    await until('Mermaid is checked', async () => (await marked(p)).length === 4);
    assert.deepEqual(await marked(p), ['<flwo', 'w desicion', '=>', 'w A -->> B']);
    assert.deepEqual(await p.locator('.cm-gutterElement.cm-problem-line').allTextContents(), ['3', '6', '7', '14']);
    assert.match((await bar(p).textContent())!, /^Line 3.*1 of 4$/);
    for (const text of [/<flwo>/, /\[desicion\]/, /Unknown arrow =>/, /Mermaid/, /<flwo>/]) {
      await p.keyboard.press('F8');
      assert.match((await message(p))!, text);
    }
    await p.keyboard.press('Shift+F8');
    assert.match((await message(p))!, /Mermaid/);
    await p.keyboard.press('F8');
    await p.keyboard.press('Control+.');
    await until('opening and closing tag are repaired', () => onDisk(files.text).includes('<flow>on</flow>'));
    await p.keyboard.press('Control+z');
    await until('undone in one step', () => onDisk(files.text).includes('<flwo>on</flwo>'));
    // The window at the mouse repairs too
    await p.locator('.cm-problem', { hasText: '=>' }).hover();
    await p.locator('.cm-fix-tip button').click();
    await until('the arrow is repaired', () => onDisk(files.text).includes('Check -> Ship'));
    await until('its mark is gone', async () => !(await marked(p)).includes('=>'));
    await p.context().close();
  },

  // While typing: nothing on the line being typed until it settles, or at once when the cursor leaves it
  async typing() {
    const p = await h.open('#/Sound.md', { locale: 'en' });
    await asText(p);
    await p.waitForTimeout(600);
    assert.equal(await p.locator('.cm-problem').count() + await bar(p).count(), 0, 'nothing to say about a sound page');
    await p.locator('.cm-line', { hasText: 'A -> B' }).click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await p.keyboard.type('B => C');
    await p.waitForTimeout(500);
    assert.deepEqual(await marked(p), [], 'not yet');
    await until('settled', async () => (await marked(p)).includes('=>'));
    await p.keyboard.press('Backspace');
    await p.keyboard.type('D');
    await p.waitForTimeout(450);
    assert.deepEqual(await marked(p), ['=>'], 'a mark that was there stays while the line changes');
    await p.keyboard.press('Enter');
    await p.keyboard.type('E => F');
    await p.waitForTimeout(450);
    assert.equal(await p.locator('.cm-problem').count(), 1);
    await p.keyboard.press('ArrowUp');
    await until('the cursor left the line', async () => await p.locator('.cm-problem').count() === 2);
    await p.context().close();
  },

  // Page as drawn: no bar until the cursor is at a problem; F8 opens the text of a drawn block. Nothing while reading
  async edit() {
    const p = await h.open(`#/${files.edit}`, { locale: 'en' });
    await until('marked', async () => (await marked(p)).length === 1);
    assert.equal(await bar(p).count(), 0);
    await p.keyboard.press('F8');
    assert.match((await message(p))!, /<flwo>/);
    assert.equal(await p.locator('.sd-problem-goto').isVisible(), false, 'no line number where none is shown');
    await p.keyboard.press('F8');
    await p.keyboard.press('F8');
    assert.ok((await marked(p)).includes('=>'), 'the block shows its text');
    await p.locator('.md').getByRole('button', { name: 'Read' }).or(p.getByRole('button', { name: /^Read/ })).first().click();
    await until('no marks while reading', async () => await p.locator('.cm-problem').count() === 0);
    assert.equal(await bar(p).count(), 0);
    await p.context().close();
  },

  async visual() {
    const p = await h.open(`#/${files.visual}`, { locale: 'en' });
    await p.evaluate(() => 0);
    await p.locator('.more-wrap > button').click();
    await p.getByRole('menuitemradio', { name: /like Word|Visual/i }).first().click();
    await until('marked', async () => (await marked(p)).length === 1);
    for (let i = 0; i < 3; i++) await p.keyboard.press('F8');
    await until('the block shows its text', async () => (await marked(p)).includes('=>'));
    await p.keyboard.press('Control+.');
    await until('repaired', () => onDisk(files.visual).includes('Check -> Ship'));
    await p.context().close();
  },

  // The source below a diagram: same marks; closed, its head says how many
  async graph() {
    const p = await h.open(`#/${files.graph}`, { locale: 'en' });
    await open(p, 'plugin', files.graph, TEXT.indexOf('<flow '));
    await until('marked', async () => (await marked(p)).length === 2);
    assert.deepEqual(await marked(p), ['w desicion', '=>']);
    assert.match((await p.locator('.sd-error').first().textContent())!, /^Line 2:/, 'the drawing counts lines as the source does');
    await p.locator('.src .head').click();
    assert.equal(await p.locator('.src .head .problems').textContent(), '2 problems');
    await p.keyboard.press('F8');
    await until('F8 opens the source again', () => p.locator('.src .cm-content').isVisible());
    await p.keyboard.press('F8');
    // The key hints of the app go away with the click, and the bar moves down: the click has to hit all the same
    assert.ok(await p.locator('footer.hints').isVisible());
    await p.locator('.sd-problem-fix').click();
    await until('repaired', () => onDisk(files.graph).includes('Check [decision]'));
    await until('one left', async () => (await marked(p)).length === 1);
    await p.context().close();
  },

  async mermaid() {
    const p = await h.open(`#/${files.mermaid}`, { locale: 'en' });
    await open(p, 'mermaid', files.mermaid, TEXT.lastIndexOf('\n', TEXT.indexOf('```mermaid')) + 1);
    await until('marked', async () => (await marked(p)).length === 1);
    assert.deepEqual(await marked(p), ['w A -->> B']);
    assert.match((await bar(p).textContent())!, /^Line 2/);
    await p.context().close();
  },

  // A type of the catalog that the docs do not have
  async type() {
    const spec = fs.globSync('components/**/kpi.plugin.yaml', { cwd: h.root })[0];
    fs.writeFileSync(path.join(h.root, files.type), '# T\n\n<kpi value="1"></kpi>\n');
    const text = fs.readFileSync(path.join(h.root, spec), 'utf8');
    fs.rmSync(path.join(h.root, spec));
    const p = await h.open(`#/${files.type}`, { locale: 'en' });
    await asText(p);
    await until('marked', async () => (await marked(p)).length === 1);
    assert.match((await message(p))!, /missing in components/);
    await p.locator('.sd-problem-fix').click();
    await until('the type is back and nothing is marked', async () => await p.locator('.cm-problem').count() === 0);
    await p.context().close();
    fs.writeFileSync(path.join(h.root, spec), text);
  },
};

const only = process.env.CASE;
const errors: unknown[] = [];
try {
  // Side by side, each in a window of its own; `type` takes a file away from the docs, so it runs alone
  const run = (name: string) => (only && only !== name ? undefined : cases[name]().catch((e: unknown) => { errors.push(new Error(`${name}: ${(e as Error).message}`, { cause: e })); }));
  await Promise.all(Object.keys(cases).filter((n) => n !== 'type').map(run));
  await run('type');
} finally {
  await h.close();
}
if (errors.length) { for (const e of errors) console.error(e); process.exit(1); }
console.log('problemMarks ok');
