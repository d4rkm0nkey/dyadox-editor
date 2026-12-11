// The frame of the app (ui/App.vue and its composables): the address opens pages and the browser history goes back,
// a missing page offers to create it, links in rendered content open their target, the breadcrumbs lead to the
// ancestors and work with the arrow keys, the tree can be hidden and resized (both remembered), and on phones the
// sidebar is a drawer that closes when a page opens.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`appShell: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Diagramme.md');
  const current = () => page.locator('.crumbs .crumb.cur').innerText();
  const waitCurrent = async (re: RegExp, msg: string) => {
    for (let i = 0; i < 30 && !re.test(await current()); i++) await page.waitForTimeout(100);
    assert.match(await current(), re, msg);
  };

  // ------------------------------------------------------------------------------------------- breadcrumbs
  const anc = page.locator('.crumbs .crumb.anc');
  assert.deepEqual((await anc.allInnerTexts()).map((s) => s.trim()).slice(-1), ['Darstellungen'], 'the parent page is the last ancestor');
  assert.ok((await anc.count()) >= 2, 'the start page leads the trail');
  await waitCurrent(/Diagramme/, 'the open page is the current crumb');
  // One tab stop; Home goes to the first crumb, ArrowRight to the next
  await page.locator('.crumbs .crumb.cur').focus();
  await page.keyboard.press('Home');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.crumbs .crumb')].indexOf(document.activeElement as Element)), 0, 'Home focuses the first crumb');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.crumbs .crumb')].indexOf(document.activeElement as Element)), 1, 'ArrowRight focuses the next crumb');
  await page.keyboard.press('End');
  assert.ok(await page.evaluate(() => document.activeElement?.matches('.crumbs .crumb.cur')), 'End focuses the current crumb');
  // A click on the parent opens it
  await anc.last().click();
  await waitCurrent(/^\s*Darstellungen\s*$/, 'a click on the ancestor opens the parent page');
  assert.match(decodeURI(page.url()), /#\/Darstellungen\.md$/, 'the address follows');

  // ------------------------------------------------------------------------------------------- address and history
  await page.evaluate(() => { location.hash = '#/Einstieg.md'; });
  await waitCurrent(/Einstieg/, 'a new address opens its page');
  await page.goBack();
  await waitCurrent(/^\s*Darstellungen\s*$/, 'back in the history opens the page before');

  // ------------------------------------------------------------------------------------------- links in content
  const rp = await h.open('#/README.md', { mode: 'read' });
  await rp.locator('a[data-sd-link="Einstieg.md"]').first().click();
  for (let i = 0; i < 30 && !/#\/Einstieg\.md$/.test(decodeURI(rp.url())); i++) await rp.waitForTimeout(100);
  assert.match(decodeURI(rp.url()), /#\/Einstieg\.md$/, 'a link in the rendered page opens its target');
  await rp.context().close();

  // ------------------------------------------------------------------------------------------- missing page
  await page.evaluate(() => { location.hash = '#/Neu/Gibt-es-nicht.md'; });
  const empty = page.locator('main .empty');
  await empty.waitFor();
  assert.match(await empty.innerText(), /Neu\/Gibt-es-nicht\.md/, 'the missing address is named');
  const create = empty.locator('.actions button');
  for (let i = 0; i < 20 && !(await create.evaluate((b) => b === document.activeElement)); i++) await page.waitForTimeout(100);
  assert.ok(await create.evaluate((b) => b === document.activeElement), 'the create button takes the focus');
  await page.keyboard.press('Enter');
  const file = path.join(h.root, 'Neu/Gibt-es-nicht.md');
  for (let i = 0; i < 30 && !fs.existsSync(file); i++) await page.waitForTimeout(100);
  assert.ok(fs.existsSync(file), 'the page is created');
  await waitCurrent(/Gibt-es-nicht|Gibt es nicht/, 'and opened');

  // ------------------------------------------------------------------------------------------- tree: hide and width
  const app = page.locator('.app');
  const treeW = () => app.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--tree-w'));
  const grip = page.locator('#sd-side .grip');
  const w0 = Number(await grip.getAttribute('aria-valuenow'));
  const g = (await grip.boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + 40);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 60, g.y + 40, { steps: 5 });
  await page.mouse.up();
  const w1 = Number(await grip.getAttribute('aria-valuenow'));
  assert.ok(Math.abs(w1 - w0 - 60) <= 2, `dragging the grip widens the tree (${w0} → ${w1})`);
  assert.equal(await treeW(), `${w1}px`, 'the column follows');
  // moving the mouse after the release changes nothing
  await page.mouse.move(g.x + 200, g.y + 40, { steps: 3 });
  assert.equal(Number(await grip.getAttribute('aria-valuenow')), w1, 'the grip lets go on release');
  await grip.focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(Number(await grip.getAttribute('aria-valuenow')), w1 - 16, 'ArrowLeft narrows by 16 px');
  await page.keyboard.press('End');
  assert.equal(Number(await grip.getAttribute('aria-valuenow')), 420, 'End: the widest tree');
  await page.keyboard.press('Home');
  assert.equal(Number(await grip.getAttribute('aria-valuenow')), 200, 'Home: the narrowest tree');
  await page.keyboard.press('ArrowRight');
  await page.locator('main .cm-content').first().click();
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.app.tree-off').waitFor();
  assert.equal(await treeW(), '0px', 'the hidden tree takes no room');
  await page.waitForTimeout(800);
  await page.reload();
  await page.locator('main .cm-content').first().waitFor();
  assert.equal(await page.locator('.app.tree-off').count(), 1, 'hidden stays hidden after reloading');
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.app:not(.tree-off)').waitFor();
  assert.equal(Number(await page.locator('#sd-side .grip').getAttribute('aria-valuenow')), 216, 'the width is remembered');
  // A command that leads into the tree shows it first
  await page.keyboard.press('Control+Shift+B');
  await page.locator('.app.tree-off').waitFor();
  await page.keyboard.press('Control+Shift+E');
  await page.locator('.app:not(.tree-off)').waitFor();
  assert.ok(await page.evaluate(() => !!document.activeElement?.closest('#sd-side')), 'focus tree: the tree is shown and has the focus');

  // ------------------------------------------------------------------------------------------- phones: drawer
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.app.narrow').waitFor();
  await page.locator('.menu-btn').click();
  await page.locator('.app.side-open').waitFor();
  await page.locator('.scrim').click({ position: { x: 380, y: 400 } });
  await page.locator('.app.side-open').waitFor({ state: 'detached' });
  assert.ok(await page.evaluate(() => document.activeElement?.matches('.menu-btn')), 'closing by the scrim gives the focus back to the menu button');
  await page.locator('.menu-btn').click();
  await page.locator('.app.side-open').waitFor();
  await page.evaluate(() => { location.hash = '#/Einstieg.md'; });
  await page.locator('.app.side-open').waitFor({ state: 'detached' });
  await waitCurrent(/Einstieg/, 'opening a page closes the drawer');
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.locator('.app:not(.narrow)').waitFor();
  console.log('appShell ok');
} finally {
  await h.close();
}
