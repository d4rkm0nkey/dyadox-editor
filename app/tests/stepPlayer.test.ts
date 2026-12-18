// Playing sequences and domain stories step by step (plugins/spotlight.ts): start, next, back, arrow keys,
// click on a step, end; only the current step and its actors stay bright. Also in the full screen and in the built site.
// Flow plays its connections in text order; the arrow keys go through the commands steps.* (core/commandDefs.ts).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';
import { runBuild } from '../server/build';
import { findRenderBrowser } from '../server/browser';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`stepPlayer: skipped (${skip})`);
  process.exit(0);
}

// short pages count as English: the bar speaks the document language
const STORY = '<domain-story>\n  Kundin [person] -> Schein [dokument]: 1 füllt aus\n  Schein -> Shop [system]: im\n  Shop -> Paket [ding]: 2 packt\n  Lager [system] -> Paket: holt ab\n</domain-story>';
const SEQ = '<sequence>\n  A -> B: eins\n  alt: ok\n    B --> A: zwei\n  end\n  A -> C: drei\n</sequence>';

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Play.md'), `# Play\n\n${STORY}\n\n${SEQ}\n\n<flow>\n  A [start] -> B: ok\n  B -> C\n  A -> D\n</flow>\n\n<states>\n  A -> B: x\n  B -> C: y\n</states>\n`);
  const page = await h.open('#/Play.md', { mode: 'read' });
  await page.waitForTimeout(1500);
  /** Steps and elements that are bright (not dimmed) in a diagram, or 'all' when it does not play. */
  const bright = (tag: string) => page.locator(tag).first().evaluate((el) => {
    const r = el.shadowRoot!;
    if (!el.classList.contains('sd-playing')) return 'all';
    return Array.from(r.querySelectorAll('.sd-on'), (e) => e.getAttribute('data-step') ?? (e as HTMLElement).dataset.id).join(',');
  });
  const story = page.locator('sd-domain-story').first();
  const bar = story.getByRole('toolbar', { name: 'Steps' });
  assert.equal(await page.locator('sd-states').getByRole('toolbar').count(), 0, 'no player for a type without numbers');

  await bar.getByRole('button', { name: 'Step by step' }).click();
  assert.equal(await bright('sd-domain-story'), '1,1,1,1,Kundin,Schein,Shop', 'step 1: its sentence (also "im") and actors');
  assert.equal(await bar.locator('.sd-play-at').innerText(), '1 / 2');
  await page.keyboard.press('ArrowRight');
  assert.equal(await bright('sd-domain-story'), '2,2,Shop,Paket', 'arrow key: step 2; "holt ab" is in no step');
  await page.keyboard.press('ArrowRight');
  assert.equal(await bar.locator('.sd-play-at').innerText(), '2 / 2', 'stays at the last step');
  await bar.getByRole('button', { name: 'Previous step (←)' }).click();
  assert.equal(await bar.locator('.sd-play-at').innerText(), '1 / 2');
  await story.locator('foreignObject[data-step="2"] .sd-edge-label').click();
  assert.equal(await bar.locator('.sd-play-at').innerText(), '2 / 2', 'click on a step');
  await page.waitForTimeout(300);
  const dim = await story.locator('.sd-node[data-id="Kundin"]').evaluate((e) => getComputedStyle(e).opacity);
  assert.ok(Number(dim) < 0.5, `other actors are dimmed (${dim})`);
  await bar.getByRole('button', { name: 'Show all steps' }).click();
  assert.equal(await bright('sd-domain-story'), 'all', 'end: everything again');

  // sequence: every message is a step, also without numbers; a frame is none, the activation bar of B is lit from call to reply
  const seqBar = page.locator('sd-sequence').getByRole('toolbar');
  const seq = page.locator('sd-sequence');
  assert.equal(await seq.locator('.blk-op').textContent(), 'alt');
  assert.equal(await seq.locator('rect.act').getAttribute('data-steps'), '1 2');
  await seqBar.getByRole('button', { name: 'Step by step' }).click();
  assert.equal(await seqBar.locator('.sd-play-at').innerText(), '1 / 3');
  await page.keyboard.press('ArrowRight');
  assert.equal(await bright('sd-sequence'), ',2', 'message 2 and the bar');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await bright('sd-sequence'), ',1');

  // a flow plays its connections in the order of the text, with their ends
  await page.locator('sd-flow').getByRole('button', { name: 'Step by step' }).click();
  await page.keyboard.press('ArrowDown');
  assert.equal(await bright('sd-flow'), '2,B,C', 'flow: second connection');
  await page.keyboard.press('ArrowDown');
  assert.equal(await bright('sd-flow'), '3,A,D');

  // Space on the selected diagram in the page: starts, goes on, after the last step shows all again; the hint says so
  const edit = await h.open('#/Play.md');
  await edit.locator('main .cm-content').first().click();
  await edit.keyboard.press('Control+Home');
  // the mark comes one frame after the cursor
  for (let i = 0; i < 8 && !(await edit.locator('.cm-lp-active sd-domain-story').count()); i++) {
    await edit.keyboard.press('ArrowDown');
    await edit.waitForTimeout(150);
  }
  const active = edit.locator('.cm-lp-active');
  await active.locator('sd-domain-story').waitFor();
  assert.match(await active.getAttribute('data-hint') ?? '', /Leertaste spielt ab/);
  const at = () => edit.locator('.cm-lp-active sd-domain-story .sd-play-at').innerText();
  await edit.keyboard.press('Space');
  assert.equal(await at(), '1 / 2', 'Space starts');
  await edit.keyboard.press('Space');
  assert.equal(await at(), '2 / 2', 'Space goes on');
  await edit.keyboard.press('Shift+Space');
  assert.equal(await at(), '1 / 2', 'Shift+Space goes back');
  await edit.keyboard.press('Space');
  await edit.keyboard.press('Space');
  assert.equal(await edit.locator('.cm-lp-active sd-domain-story.sd-playing').count(), 0, 'after the last step all again');
  // Space on the full screen
  await edit.keyboard.press('Control+Shift+Enter');
  await edit.locator('.sd-fs sd-domain-story').locator('.sd-play').waitFor();
  await edit.keyboard.press('Space');
  assert.equal(await edit.locator('.sd-fs .sd-play-at').innerText(), '1 / 2', 'Space plays in the full screen');
  await edit.keyboard.press('Escape');
  // elsewhere Space stays a space
  await edit.keyboard.press('Control+End');
  await edit.keyboard.type(' x');
  assert.match(await edit.locator('main .cm-content').first().innerText(), / x\s*$/);
  await edit.context().close();

  // full screen: the diagram brings its own player, the arrow keys step there too
  await page.locator('.cm-lp-block').first().locator('[data-act="full"]').evaluate((b) => (b as HTMLElement).click());
  const fs1 = page.locator('.sd-fs sd-domain-story');
  await fs1.getByRole('button', { name: 'Step by step' }).click();
  assert.equal(await fs1.locator('.sd-play-at').innerText(), '1 / 2', 'plays in the full screen');
  await page.keyboard.press('ArrowRight');
  assert.equal(await fs1.locator('.sd-play-at').innerText(), '2 / 2', 'arrow key in the full screen');
  await page.context().close();
} finally {
  await h.close();
}

// built site: the bar comes as HTML, a small script makes it work
const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-play-docs-'));
fs.mkdirSync(path.join(docs, 'components'));
fs.copyFileSync('fixtures/handbuch/components/prozesse/domain-story.plugin.yaml', path.join(docs, 'components/domain-story.plugin.yaml'));
fs.writeFileSync(path.join(docs, 'README.md'), `# Start\n\n${STORY}\n`);
fs.writeFileSync(path.join(docs, 'Plain.md'), '# Plain\n\nText.\n');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-play-out-'));
await runBuild(docs, dist, { out });
assert.ok(!fs.readFileSync(path.join(out, 'Plain.html'), 'utf8').includes('<script'), 'a page without a player stays without script');
const browser = await chromium.launch({ executablePath: findRenderBrowser()! });
try {
  const site = await browser.newPage();
  const errors: string[] = [];
  site.on('pageerror', (e) => errors.push(e.message));
  await site.goto('file://' + path.join(out, 'index.html'));
  const s = site.locator('sd-domain-story');
  await s.getByRole('button', { name: 'Step by step' }).click();
  await site.keyboard.press('ArrowRight');
  assert.equal(await s.locator('.sd-play-at').innerText(), '2 / 2', 'plays in the built site');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log('stepPlayer: ok');
