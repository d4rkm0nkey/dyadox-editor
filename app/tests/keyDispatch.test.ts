// The app's key dispatcher in the browser: key sequences (G P, G H) with the next-key hint, Esc ends a sequence,
// letters typed in the text editor stay text, an open palette locks the keys below it, holding Ctrl shows the
// shortcuts on the buttons.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`keyDispatch: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Diagramme.md', {});
  const current = () => page.locator('.crumbs .crumb.cur').innerText();
  const waitCurrent = async (re: RegExp, msg: string) => {
    for (let i = 0; i < 30 && !re.test(await current()); i++) await page.waitForTimeout(100);
    assert.match(await current(), re, msg);
  };
  const which = page.locator('.which');

  // Outside text fields (here: in the file tree) G starts a sequence; the hint lists what continues, P opens the parent page
  const inTree = async () => {
    await page.keyboard.press('Control+Shift+E');
    for (let i = 0; i < 20 && !(await page.evaluate(() => !!document.activeElement?.closest('#sd-side'))); i++) await page.waitForTimeout(100);
  };
  await inTree();
  await page.keyboard.press('g');
  await which.waitFor({ timeout: 2000 });
  assert.match(await which.innerText(), /P/, 'the hint lists the keys that continue');
  await page.keyboard.press('p');
  await which.waitFor({ state: 'detached' });
  await waitCurrent(/^\s*Darstellungen\s*$/, 'G P opens the parent page');

  // G, Esc: the sequence ends, nothing happens
  await inTree();
  await page.keyboard.press('g');
  await which.waitFor({ timeout: 2000 });
  await page.keyboard.press('Escape');
  await which.waitFor({ state: 'detached' });
  await waitCurrent(/^\s*Darstellungen\s*$/, 'Esc ends the sequence without a command');

  // Shift+Enter shows and hides the subpages and stays in the tree
  await inTree();
  const row = () => page.evaluate(() => { const r = document.activeElement?.closest('[role="treeitem"]'); return r ? `${r.textContent?.trim()}|${r.getAttribute('aria-expanded')}` : ''; });
  for (let i = 0; i < 12 && !(await row()).endsWith('|true') && !(await row()).endsWith('|false'); i++) await page.keyboard.press('ArrowDown');
  const before = await row();
  assert.match(before, /\|(true|false)$/, 'a row with subpages');
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(200);
  const flip = (s: string) => s.replace(/(true|false)$/, (v) => (v === 'true' ? 'false' : 'true'));
  assert.equal(await row(), flip(before), 'Shift+Enter toggles the subpages');
  await page.keyboard.press('Shift+Enter');
  await page.waitForTimeout(200);
  assert.equal(await row(), before, 'and back, the focus stays in the tree');

  // G H goes home
  await inTree();
  await page.keyboard.press('g');
  await page.keyboard.press('h');
  await waitCurrent(/Start|README|Dyadox/, 'G H opens the start page');
  await page.context().close();

  // Ctrl+# on a QWERTZ keyboard opens the shortcuts, even when the browser speaks English and so guesses QWERTY:
  // the key itself reveals the layout. Without that CodeMirror reads keyCode 191 as Ctrl+/ and comments the line.
  {
    const en = await h.open('#/Einstieg.md', { locale: 'en' });
    const text = en.locator('main .cm-content').first();
    await text.click();
    const cdp = await en.context().newCDPSession(en);
    const hash = { modifiers: 2, key: '#', code: 'Backslash', windowsVirtualKeyCode: 191, nativeVirtualKeyCode: 191 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...hash });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...hash });
    await en.waitForTimeout(300);
    // The shortcuts take the focus, so the cursor line may show its Markdown or not: look for the comment itself
    assert.ok(!(await text.innerText()).includes('<!--'), 'Ctrl+# does not comment the line');
    assert.equal(await en.locator('.sc[role="dialog"]').count(), 1, 'Ctrl+# opens the shortcuts');
    await en.context().close();
  }

  // Ctrl+ö on QWERTZ: Chrome on Linux sends the US character ";". The jump labels open all the same.
  {
    const de = await h.open('#/Einstieg.md');
    await de.locator('main .cm-content').first().click();
    const cdp = await de.context().newCDPSession(de);
    const oe = { modifiers: 2, key: ';', code: 'Semicolon', windowsVirtualKeyCode: 186, nativeVirtualKeyCode: 186 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...oe });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...oe });
    await de.locator('.sd-jump').waitFor({ timeout: 3000 });
    await de.context().close();
  }

  // In the text editor a G stays text and starts no sequence
  const ed = await h.open('#/Einstieg.md');
  await ed.locator('main .cm-content').first().click();
  await ed.keyboard.press('End');
  await ed.keyboard.press('g');
  await ed.waitForTimeout(600);
  assert.equal(await ed.locator('.which').count(), 0, 'no sequence while typing');


  // An open palette locks the keys below it: Ctrl+Shift+B does not hide the tree
  await ed.keyboard.press('Control+k');
  const palette = ed.getByRole('dialog').first();
  await palette.waitFor();
  await ed.keyboard.press('Control+Shift+B');
  await ed.waitForTimeout(300);
  assert.equal(await ed.locator('.app.tree-off').count(), 0, 'the palette locks the app shortcuts');
  await ed.keyboard.press('Escape');
  await palette.waitFor({ state: 'detached' });
  await ed.keyboard.press('Control+Shift+B');
  await ed.locator('.app.tree-off').waitFor();
  await ed.keyboard.press('Control+Shift+B');
  await ed.locator('.app:not(.tree-off)').waitFor();

  // Holding Ctrl shows the shortcuts on the buttons, releasing hides them
  await ed.keyboard.down('Control');
  await ed.locator('.cmd-badge').first().waitFor({ timeout: 2000 });
  await ed.keyboard.up('Control');
  await ed.locator('.cmd-badge').first().waitFor({ state: 'detached', timeout: 2000 });

  // Key display: off by default; switched on it shows typed text, shortcuts with their command, and no passwords
  const shown = ed.locator('.key-display');
  assert.equal(await shown.count(), 0, 'the key display is off by default');
  await ed.keyboard.press('F1');
  await palette.waitFor();
  await ed.keyboard.type('Gedrückte Tasten');
  await ed.keyboard.press('Enter');
  await palette.waitFor({ state: 'detached' });
  await ed.locator('main .cm-content').first().click();
  await ed.keyboard.type('abc');
  assert.match(await shown.innerText(), /abc/, 'typed characters form one text');
  await ed.keyboard.press('Control+b');
  assert.match(await shown.innerText(), /Strg\+B\s*Fett/, 'a shortcut appears with its command');
  await ed.keyboard.press('Control+k');
  await palette.waitFor();
  assert.match(await shown.innerText(), /Strg\+K/, 'visible while the palette is open');
  await ed.keyboard.press('Escape');
  await palette.waitFor({ state: 'detached' });
  await shown.waitFor({ state: 'detached', timeout: 4000 });
  // In a sequence the command belongs to its last key
  await ed.keyboard.press('Control+Shift+E');
  await ed.waitForTimeout(300);
  await ed.keyboard.press('g');
  await ed.keyboard.press('h');
  assert.match(await shown.innerText(), /G\s*H\s*Startseite/, 'the command of a sequence stands at its last key');
  await shown.waitFor({ state: 'detached', timeout: 4000 });
  await ed.evaluate(() => { const i = document.createElement('input'); i.type = 'password'; i.id = 'pw'; document.body.append(i); i.focus(); });
  await ed.keyboard.type('secret');
  await ed.waitForTimeout(100);
  assert.equal(await shown.count(), 0, 'nothing typed into a password field is shown');

  await ed.context().close();
  console.log('keyDispatch ok');
} finally {
  await h.close();
}
