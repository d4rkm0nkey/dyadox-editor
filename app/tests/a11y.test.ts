// Accessibility (pilot): runs the built app in a headless Chromium against a copy of the manual and checks
// 1. automatic rules (axe-core, WCAG 2.2 A/AA),
// 2. keyboard scenarios (focus moves where it should),
// 3. what a screen reader gets: the accessibility tree and a simulated screen reader (Guidepup Virtual Screen Reader).
//
// Known problems are listed below (KNOWN_AXE, gap(); A11Y_VERBOSE=1 shows why each gap fails). The test fails on new problems and also when a known one is
// gone, so the lists stay true: fix something → remove it from the list. Skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { build } from 'esbuild';
import type { Page } from 'playwright-core';
import { skipReason, startHarness, type Harness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`a11y: skipped (${skip})`);
  process.exit(0);
}

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** axe rules that are violated today, per scenario. Remove an entry as soon as it is fixed. */
const KNOWN_AXE: Record<string, string[]> = {
  'start, edit, de, light': [],
  'diagrams, edit, de, light': [],
  'diagrams, read, de, dark': [],
  'command palette, en, light': [],
  'settings dialog, de, light': [],
  'settings dialog, de, dark (forced)': [],
  'unknown address, de, light': [],
};

const failures: string[] = [];
const gaps: string[] = [];

/** A check that must pass. */
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log(`  ok    ${name}`); }
  catch (e) { failures.push(`${name}: ${(e as Error).message}`); console.log(`  FAIL  ${name}`); }
}

/** A known gap: the check describes the goal and fails today. If it passes, the gap is closed → turn it into check(). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept for the next known gap (see the comment above)
async function gap(name: string, fn: () => Promise<void>) {
  try { await fn(); }
  catch (e) {
    gaps.push(name);
    console.log(`  gap   ${name}`);
    // A11Y_VERBOSE=1 shows why: to make sure a gap fails for the right reason and not because of a wrong selector
    if (process.env.A11Y_VERBOSE) console.log(`        ${(e as Error).message.split('\n').slice(0, 8).join('\n        ')}`);
    return;
  }
  failures.push(`${name}: passes now, turn gap() into check()`);
  console.log(`  FAIL  ${name} (gap closed)`);
}

async function axe(h: Harness, scenario: string, page: Page) {
  await check(`axe: ${scenario}`, async () => {
    const res = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    const found = new Set(res.violations.map((v) => v.id));
    const known = new Set(KNOWN_AXE[scenario] ?? []);
    const added = res.violations.filter((v) => !known.has(v.id))
      .map((v) => `${v.id} (${v.impact}, ${v.nodes.length}×): ${v.help} – ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
    const fixed = [...known].filter((id) => !found.has(id));
    assert.ok(!added.length, `new violations:\n      ${added.join('\n      ')}`);
    assert.ok(!fixed.length, `fixed, remove from KNOWN_AXE: ${fixed.join(', ')}`);
  });
}

// The Virtual Screen Reader runs in the page; it is bundled once for the browser.
const vsrBundle = (await build({
  entryPoints: [path.resolve('node_modules/@guidepup/virtual-screen-reader/lib/esm/index.browser.js')],
  bundle: true, format: 'iife', globalName: '__vsr', write: false, logLevel: 'error',
})).outputFiles[0].text;

/**
 * Lets the simulated screen reader read `selector` (or the whole page) and runs `steps` in the page.
 * Returns the spoken phrases. The Virtual Screen Reader also reads the text of <script> elements (diagrams keep
 * their source there), which a real screen reader does not, so those are hidden for it first.
 */
async function screenReader(page: Page, selector: string, steps: string): Promise<string[]> {
  if (!(await page.evaluate(() => '__vsr' in window))) await page.addScriptTag({ content: vsrBundle });
  return page.evaluate(async ({ selector, steps }) => {
    document.querySelectorAll('script').forEach((s) => s.setAttribute('aria-hidden', 'true'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the virtual screen reader's API is not typed in the page
    const sr = (window as unknown as { __vsr: { virtual: any } }).__vsr.virtual;
    await sr.start({ container: document.querySelector(selector) ?? document.body });
    await new Function('sr', `return (async () => { ${steps} })()`)(sr);
    const log: string[] = await sr.spokenPhraseLog();
    await sr.stop();
    return log;
  }, { selector, steps });
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  // ── 1. Automatic rules ───────────────────────────────────────────────────────────────────────────
  console.log('a11y: automatic rules (axe)');
  {
    const page = await h.open('');
    await axe(h, 'start, edit, de, light', page);
    await page.context().close();
  }
  const diagrams = await h.open('#/Darstellungen/Diagramme.md');
  await axe(h, 'diagrams, edit, de, light', diagrams);
  {
    const page = await h.open('#/Darstellungen/Diagramme.md', { dark: true, mode: 'read' });
    await axe(h, 'diagrams, read, de, dark', page);
    await page.context().close();
  }
  {
    const page = await h.open('', { locale: 'en' });
    await page.keyboard.press('Control+Shift+P');
    await page.getByRole('dialog').waitFor();
    await axe(h, 'command palette, en, light', page);
    await page.context().close();
  }
  {
    // An unknown address (e.g. an old link with a typo) shows a notice with similar pages instead of the start page
    const page = await h.open('#/Einstieg.md');
    await page.evaluate(() => { location.hash = '#/Einsteig.md'; });
    await page.getByRole('heading', { name: 'Diese Seite gibt es nicht' }).waitFor();
    await axe(h, 'unknown address, de, light', page);
    await check('unknown address: keeps the address, suggests the similar page, which opens on click', async () => {
      assert.equal(await page.evaluate(() => location.hash), '#/Einsteig.md');
      assert.equal(await page.locator('main .cm-content').count(), 0, 'no editor');
      await page.locator('main .empty').getByRole('link', { name: 'Einstieg', exact: true }).click();
      await page.locator('main .cm-content').first().waitFor();
      assert.equal(await page.evaluate(() => location.hash), '#/Einstieg.md');
    });
    await check('unknown address: the focus is on "create page", Enter creates it; without that button on the first link', async () => {
      const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
      await page.evaluate(() => { location.hash = '#/Neu.md'; });
      await page.waitForFunction(() => document.activeElement?.matches('main .empty .actions button'));
      assert.equal(await focused(), 'Seite anlegen');
      await page.keyboard.press('Enter');
      await page.locator('main .cm-content').first().waitFor();
      assert.ok(fs.existsSync(path.join(h.root, 'Neu.md')), 'page created');
      fs.rmSync(path.join(h.root, 'Neu.md'));
      await page.evaluate(() => { location.hash = '#/Einsteig.png'; });
      await page.waitForFunction(() => document.activeElement?.matches('main .empty a'));
      assert.equal(await focused(), 'Einstieg');
    });
    await page.context().close();
  }

  // ── 2. Keyboard ──────────────────────────────────────────────────────────────────────────────────
  console.log('a11y: keyboard');
  await check('command palette: opens with focus in its input, Esc returns the focus', async () => {
    const page = await h.open('');
    const start = page.getByRole('treeitem', { name: 'Einstieg' });
    await start.focus();
    await page.keyboard.press('Control+Shift+P');
    const dialog = page.getByRole('dialog', { name: 'Befehlspalette' });
    await dialog.waitFor();
    assert.ok(await dialog.getByRole('combobox').evaluate((el) => el === document.activeElement), 'focus in the combobox');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.ok(await start.evaluate((el) => el.contains(document.activeElement)), 'focus back on the tree item');
    await page.context().close();
  });
  await check('dialogs: "new page" dialog is announced as a modal dialog with its title', async () => {
    const page = await h.open('');
    // Mouse shortcut above the tree (hidden from screen readers, the command is the way for them)
    await page.locator('button[title="Neue Seite auf oberster Ebene"]').click();
    await page.getByRole('dialog').waitFor({ timeout: 2000 });
    assert.equal(await page.getByRole('dialog').getAttribute('aria-modal'), 'true');
    assert.equal(await page.getByRole('dialog', { name: 'Neue Seite' }).count(), 1);
    await page.context().close();
  });

  // ── 3. What a screen reader gets ─────────────────────────────────────────────────────────────────
  console.log('a11y: screen reader');
  await check('page tree: the current page is announced as selected tree item', async () => {
    const item = diagrams.getByRole('treeitem', { name: 'Diagramme', selected: true });
    assert.equal(await item.count(), 1);
  });
  await check('screen reader: command palette announces dialog, input and the chosen command', async () => {
    const page = await h.open('');
    await page.keyboard.press('Control+Shift+P');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.type('Lesen'); // the palette starts with ">" (commands)
    const log = await screenReader(page, '.pal', 'await sr.next(); await sr.next(); await sr.next();');
    const all = log.join(' | ');
    assert.match(all, /dialog, Befehlspalette/, all);
    assert.match(all, /combobox/, all);
    assert.match(all, /Modus: Lesen/, all);
    await page.context().close();
  });
  await check('editor: headings are headings (jump with H in the screen reader)', async () => {
    assert.equal(await diagrams.getByRole('heading', { name: 'Diagramme', level: 1 }).count(), 1);
  });
  await check('editor: the text area is named after the page', async () => {
    assert.equal(await diagrams.locator('main .cm-content').getAttribute('aria-label'), 'Seite Diagramme');
  });
  await check('read mode: content is a document, not a text box, and back to a text box in edit mode', async () => {
    const page = await h.open('#/Darstellungen/Diagramme.md', { mode: 'read' });
    assert.equal(await page.locator('main').getByRole('textbox').count(), 0);
    assert.equal(await page.locator('main').getByRole('document', { name: 'Seite Diagramme' }).count(), 1);
    const content = page.locator('main .cm-content');
    assert.equal(await content.getAttribute('aria-multiline'), null, 'no text box attributes on a document');
    await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    await page.waitForTimeout(300);
    assert.equal(await content.getAttribute('role'), 'textbox');
    assert.equal(await content.getAttribute('aria-multiline'), 'true', 'text box attributes are back');
    await page.context().close();
  });
  await check('screen reader: jumping to the next heading reaches "C4-Kontext"', async () => {
    const log = await screenReader(diagrams, 'main .cm-content', 'await sr.perform(sr.commands.moveToNextHeadingLevel2);');
    assert.match(log.join(' | '), /heading, C4-Kontext, level 2/, log.join(' | '));
  });
  // Diagrams draw into shadow DOM, which the Virtual Screen Reader does not enter. Chromium's accessibility tree does
  // (it is what NVDA, JAWS, VoiceOver and Orca get), so diagrams are checked there.
  const c4 = diagrams.locator('main sd-c4-context').first();
  await check('diagram: the element names are readable', async () => {
    const tree = await c4.ariaSnapshot();
    for (const name of ['Kundin', 'Web-Shop', 'Bestellservice', 'Paketdienst']) assert.match(tree, new RegExp(name), tree);
  });
  await check('diagram: is a figure named after the diagram type', async () => {
    assert.match(await c4.ariaSnapshot(), /^- figure "C4-Kontext"/m);
  });
  await check('diagram: lists its elements with kind, description and group', async () => {
    const tree = await c4.ariaSnapshot();
    assert.match(tree, /list "Elemente"/, tree);
    assert.match(tree, /listitem: Web-Shop, Software-System, Katalog und Kasse \(in Shop\)/, tree);
  });
  await check('diagram: tells its connections (Web-Shop → Bestellservice: legt Bestellung an)', async () => {
    const tree = await c4.ariaSnapshot();
    assert.match(tree, /list "Verbindungen"/, tree);
    assert.match(tree, /listitem: "?Web-Shop zu Bestellservice: legt Bestellung an/, tree);
  });
  await check('diagram: the drawing itself is hidden (no loose labels)', async () => {
    const tree = await c4.ariaSnapshot();
    assert.doesNotMatch(tree, /- img:|- text: Shop/, tree);
  });
  await diagrams.context().close();

  // ── 4. Settings dialog and color scheme ──────────────────────────────────────────────────────────
  console.log('a11y: settings');
  {
    const page = await h.open('#/Darstellungen/Diagramme.md');
    const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim());
    const light = await bg();
    const start = page.getByRole('treeitem', { name: 'Einstieg' });
    await start.focus();
    await page.keyboard.press('Control+,');
    const dialog = page.getByRole('dialog', { name: 'Einstellungen' });
    await check('settings: Ctrl+, opens a modal dialog, focus inside', async () => {
      await dialog.waitFor();
      assert.equal(await dialog.getAttribute('aria-modal'), 'true');
      assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)), 'focus in the dialog');
    });
    await axe(h, 'settings dialog, de, light', page);
    await check('settings: choices are radio groups, toggles are switches', async () => {
      assert.equal(await dialog.getByRole('group', { name: /Farbschema/ }).getByRole('radio').count(), 3);
      assert.equal(await dialog.getByRole('switch', { name: /Werkzeugleiste/ }).count(), 1);
    });
    await check('settings: Tab stays in the dialog', async () => {
      for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
      assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)));
    });
    await check('settings: color scheme dark applies at once, also to the docs theme', async () => {
      await dialog.getByRole('radio', { name: 'Dunkel' }).check();
      assert.notEqual(await bg(), light, 'app colors changed');
      const doc = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--doc-bg').trim());
      assert.notEqual(doc, '#ffffff', `doc colors changed (${doc})`);
      assert.equal(await page.evaluate(() => document.documentElement.style.colorScheme), 'dark');
    });
    await axe(h, 'settings dialog, de, dark (forced)', page);
    await check('settings: page width changes the open page right away', async () => {
      const w = () => page.locator('main .host').evaluate((el) => getComputedStyle(el).getPropertyValue('--sd-page-width').trim());
      // Default is the readable width (settings.ts, MarkdownEditor.vue)
      assert.equal(await w(), '740px');
      await dialog.getByRole('radio', { name: 'Voll' }).check();
      assert.equal(await w(), '100%');
      await dialog.getByRole('radio', { name: 'Lesbar' }).check();
      assert.equal(await w(), '740px');
    });
    await check('settings: Esc closes and returns the focus; the choice survives a reload', async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.ok(await start.evaluate((el) => el.contains(document.activeElement)), 'focus back on the tree item');
      await page.waitForTimeout(500); // saving is debounced
      await page.reload();
      await page.locator('main .cm-content').first().waitFor();
      assert.notEqual(await bg(), light, 'still dark after reload');
    });
    await check('page menu "…": stays open while the mouse moves to an entry, closes on a click elsewhere', async () => {
      const more = page.getByRole('button', { name: 'Weitere Einstellungen' });
      await more.click();
      const menu = page.getByRole('menu');
      await menu.waitFor();
      // Move down slowly from the button through the gap into the menu
      const b = (await more.boundingBox())!;
      const item = menu.getByRole('menuitemradio', { name: 'Standard (Lesbar)' });
      const target = (await item.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
      assert.ok(await menu.isVisible(), 'menu still open');
      await item.click();
      await more.click();
      await menu.waitFor();
      await page.mouse.click(700, 500);
      await menu.waitFor({ state: 'detached' });
    });
    await check('header bar at 1100px with the side panel open: page column at least 420px, nothing cut off, the rest in "…"', async () => {
      await page.setViewportSize({ width: 1100, height: 800 });
      await page.keyboard.press('Control+Shift+F');
      await page.locator('.app.with-chat').waitFor();
      const bar = page.locator('main .crumbs');
      const { main, cut } = await bar.evaluate((el) => {
        const right = el.getBoundingClientRect().right;
        const cut = [...el.querySelectorAll('button')].filter((b) => b.offsetWidth && b.getBoundingClientRect().right > right + 1).map((b) => b.ariaLabel ?? b.title);
        return { main: el.getBoundingClientRect().width, cut };
      });
      assert.ok(main >= 420, `page column ${main}px`);
      assert.deepEqual(cut, [], 'no bar button outside the bar');
      assert.ok(await bar.getByRole('button', { name: /^Diagramme/ }).isVisible(), 'the current page stays in the trail');
      await page.getByRole('button', { name: 'Weitere Einstellungen' }).click();
      await page.getByRole('menu').getByRole('menuitem', { name: /Einstellungen/ }).click();
      await page.getByRole('dialog', { name: 'Einstellungen' }).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('.srp').getByRole('button', { name: 'Schließen (Esc)' }).click();
      await page.locator('.app.with-chat').waitFor({ state: 'detached' });
      await page.setViewportSize({ width: 1400, height: 900 });
    });
    await check('below 1100px the side panel overlays the page: no sideways scrolling, bar stays whole, Esc closes it', async () => {
      for (const width of [1024, 900]) {
        await page.setViewportSize({ width, height: 800 });
        await page.keyboard.press('Control+Shift+F');
        const panel = page.locator('.srp');
        await panel.waitFor();
        const m = await page.evaluate(() => {
          const main = document.querySelector('main')!.getBoundingClientRect();
          const srp = document.querySelector('.srp')!.getBoundingClientRect();
          const bar = document.querySelector('main .crumbs')!;
          const cut = [...bar.querySelectorAll('button')].filter((b) => b.offsetWidth && b.getBoundingClientRect().right > bar.getBoundingClientRect().right + 1);
          return { scroll: document.documentElement.scrollWidth, main: main.right, srp: srp.right, top: srp.top, bar: bar.getBoundingClientRect().bottom, cut: cut.length };
        });
        assert.ok(m.scroll <= width, `${width}px: window scrolls sideways (${m.scroll}px)`);
        assert.equal(m.main, width, `${width}px: the page keeps the full width under the panel`);
        assert.equal(m.srp, width, `${width}px: panel at the right edge`);
        assert.ok(m.top >= m.bar - 1, `${width}px: panel leaves the header bar free`);
        assert.equal(m.cut, 0, `${width}px: no bar button outside the bar`);
        await page.keyboard.press('Escape');
        await page.locator('.app.with-chat').waitFor({ state: 'detached' });
        assert.ok(await page.evaluate(() => !!document.activeElement?.closest('main')), `${width}px: focus back on the page`);
      }
      await page.setViewportSize({ width: 1400, height: 900 });
    });
    await check('390px: "broken links" in the drawer closes it, the panel is not covered, Esc returns the focus to the page', async () => {
      // The manual has no broken link: a page with one, written while the app is open
      const file = path.join(h.root, 'Kaputt.md');
      fs.writeFileSync(file, '# Kaputt\n\n[x](Fehlt.md)\n');
      try {
        await page.locator('#sd-side .broken').waitFor({ state: 'attached', timeout: 3000 });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('.menu-btn').click();
        await page.locator('#sd-side .broken').click();
        await page.locator('.blp').waitFor();
        await page.locator('#sd-side').waitFor({ state: 'hidden', timeout: 2000 });
        const shown = await page.evaluate(() => {
          const r = document.querySelector('.blp')!.getBoundingClientRect();
          return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.blp');
        });
        assert.ok(shown, 'panel covered by the drawer');
        await page.keyboard.press('Escape');
        await page.locator('.blp').waitFor({ state: 'detached' });
        assert.ok(await page.evaluate(() => !!document.activeElement?.closest('main')), 'focus back on the page');
      } finally {
        fs.rmSync(file);
        await page.setViewportSize({ width: 1400, height: 900 });
        await page.locator('#sd-side .broken').waitFor({ state: 'detached', timeout: 3000 });
      }
    });
    await check('AI panel without connection: the focus is in the setup card, Esc closes it and returns the focus to the page', async () => {
      await page.keyboard.press('Control+Shift+L');
      await page.waitForFunction(() => document.activeElement?.matches('.chat .settings input'));
      assert.equal(await page.locator('.chat textarea').count(), 0, 'no input without connection');
      await page.keyboard.press('Escape');
      await page.locator('.chat').waitFor({ state: 'detached' });
      assert.ok(await page.evaluate(() => !!document.activeElement?.closest('main')), 'focus back on the page');
    });
    await check('page tree: width by dragging or arrow keys (200–420px), Ctrl+Shift+B hides it, both survive a reload', async () => {
      const side = page.locator('#sd-side');
      const grip = page.getByRole('separator', { name: 'Breite des Dateibaums' });
      const width = () => side.evaluate((el) => el.getBoundingClientRect().width);
      assert.equal(await grip.getAttribute('aria-valuenow'), '252');
      await grip.focus();
      await page.keyboard.press('End');
      assert.equal(await width(), 420);
      await page.keyboard.press('Home');
      assert.equal(await width(), 200);
      await page.keyboard.press('ArrowRight');
      assert.equal(await grip.getAttribute('aria-valuenow'), '216');
      const drag = async (to: number) => {
        const b = (await grip.boundingBox())!;
        await page.mouse.move(b.x + 3, b.y + 100);
        await page.mouse.down();
        await page.mouse.move(b.x + 3 + to - await width(), b.y + 100, { steps: 4 });
        await page.mouse.up();
      };
      await drag(300);
      assert.equal(await width(), 300);
      const toggle = page.getByRole('button', { name: /^Seiten ausblenden/ });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await page.getByRole('treeitem', { name: 'Einstieg' }).focus();
      await page.keyboard.press('Control+Shift+B');
      await side.waitFor({ state: 'hidden' });
      assert.ok(await page.evaluate(() => !!document.activeElement?.closest('main')), 'focus moves to the page');
      assert.equal(await page.locator('main').evaluate((el) => el.getBoundingClientRect().left), 0, 'page takes the full width');
      await page.waitForTimeout(500); // saving is debounced
      await page.reload();
      await page.locator('main .cm-content').first().waitFor();
      assert.ok(await side.isHidden(), 'still hidden after reload');
      await page.getByRole('button', { name: /^Seiten zeigen/ }).click();
      assert.equal(await width(), 300, 'width kept');
      await page.keyboard.press('Control+Shift+B');
      await page.keyboard.press('Control+Shift+E');
      assert.ok(await side.evaluate((el) => el.contains(document.activeElement)), '"go to file tree" shows it again');
      await drag(252);
      assert.equal(await width(), 252);
    });
    await check('line numbers: off by default, relative follow the cursor, hidden in read mode, absolute when on', async () => {
      const gutter = page.locator('main .cm-lineNumbers');
      assert.equal(await gutter.count(), 0, 'no numbers by default');
      const choose = async (name: string) => {
        await page.keyboard.press('Control+,');
        await page.getByRole('dialog').getByRole('group', { name: /Zeilennummern/ }).getByRole('radio', { name }).check();
        await page.keyboard.press('Escape');
      };
      await choose('Relativ');
      await page.getByText('Das System in seiner Umgebung').click();
      const current = () => gutter.locator('.cm-relCurrent').innerText();
      const before = Number(await current());
      assert.ok(before > 1, `cursor line shows its own number (${before})`);
      const texts = await gutter.locator('.cm-gutterElement').allInnerTexts();
      assert.ok(texts.includes('1') && texts.includes('2'), `neighbours show the distance: ${texts.slice(0, 12).join(' ')}`);
      // Counted like j: the diagram below (many lines, one block) is one step, so the numbers run on without a jump
      const below = await gutter.locator('.cm-gutterElement').evaluateAll((els) => {
        const i = els.findIndex((e) => e.querySelector('.cm-relCurrent'));
        return els.slice(i + 1).map((e) => e.textContent).filter(Boolean).slice(0, 6);
      });
      assert.deepEqual(below, ['1', '2', '3', '4', '5', '6'], 'relative numbers count a diagram as one line');
      // Vim with a count goes as far as the number says: 3j from here lands behind the diagram, and the start line
      // then shows 3
      await page.keyboard.press('Control+,');
      await page.getByRole('dialog').getByRole('switch', { name: /Vim-Modus im Text/ }).check();
      await page.keyboard.press('Escape');
      const start = page.getByText('Das System in seiner Umgebung');
      await start.click();
      await page.keyboard.type('3j');
      const y = (await start.boundingBox())!.y;
      const shown = await gutter.locator('.cm-gutterElement').evaluateAll((els, top) => els.find((e) => e.textContent && Math.abs(e.getBoundingClientRect().top - top) < 12)?.textContent, y);
      assert.equal(shown, '3', `3j: the start line shows the distance 3 (${shown})`);
      await page.keyboard.press('Control+,');
      await page.getByRole('dialog').getByRole('switch', { name: /Vim-Modus im Text/ }).uncheck();
      await page.keyboard.press('Escape');
      await start.click();
      await page.keyboard.press('ArrowUp');
      assert.notEqual(Number(await current()), before, 'numbers follow the cursor');
      await page.getByRole('button', { name: 'Lesen', exact: true }).click();
      assert.equal(await gutter.count(), 0, 'none in read mode');
      await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
      await choose('An');
      assert.equal((await gutter.locator('.cm-gutterElement').allInnerTexts()).filter(Boolean)[0], '1', 'absolute numbers start at 1');
      assert.equal(await gutter.locator('.cm-relCurrent').count(), 0);
    });
    // Back to the defaults, so the rest of a run starts from them
    await page.keyboard.press('Control+,');
    for (const name of ['Wie das System', 'Lesbar', 'Aus']) await page.getByRole('dialog').getByRole('radio', { name, exact: true }).first().check();
    await page.keyboard.press('Escape');
    await page.context().close();
  }
} finally {
  await h.close();
}

console.log(`a11y: ${gaps.length} known gaps`);
if (failures.length) {
  console.error(`a11y: ${failures.length} failed\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('a11y: ok');
