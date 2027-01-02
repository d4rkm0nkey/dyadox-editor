// ```mermaid blocks in the app: drawn by Mermaid in the colors of the theme (src/core/mermaidElement.ts), edited as text
// with a live preview (src/editors/MermaidEditor.vue), inserted from the dialog.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';
import { mermaidKinds } from '../src/core/mermaidKinds';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`mermaidDraw: skipped (${skip})`);
  process.exit(0);
}

setLocale('en');
setDocLang('en');
const block = (code: string) => `\`\`\`mermaid\n${code}\n\`\`\`\n`;
const kinds = mermaidKinds();

// Colors that stay as Mermaid writes them: all others have to come from the theme. Fails after an update of Mermaid if it
// brings new ones: then add them to src/core/mermaidTheme.ts, or here if they are fine in light and dark.
const FIXED: Record<string, string[]> = {
  journey: ['faceColor', '#FFF8DC', '#666', '#000', '#999'], // faces, dots of the actors, dashed lines
  architecture: ['#087ebf', '#fff'], // icons: white on a blue tile
};

const h = await startHarness(dist, path.resolve('fixtures/handbook-en'));
const write = (file: string, text: string) => fs.writeFileSync(path.join(h.root, file), text);
const read = (file: string) => fs.readFileSync(path.join(h.root, file), 'utf8');
const until = async (ok: () => boolean | Promise<boolean>, msg: string | (() => string)) => {
  for (let i = 0; i < 60; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 100)); }
  assert.fail(typeof msg === 'string' ? msg : msg());
};

/** All types from the dialog, each on a page of its own block. */
async function allTypes() {
  write('Kinds.md', '# Kinds\n\n' + kinds.map((k) => `## ${k.key}\n\n${k.template}\n`).join('\n'));
  const page = await h.open('#/Kinds.md', { locale: 'en', mode: 'read' });
  await page.setViewportSize({ width: 1200, height: 9000 });
  const drawn = () => page.locator('sd-mermaid .sd-mm > svg').count();
  await until(async () => await drawn() === kinds.length, 'all types are drawn');
  const found = await page.evaluate(`[...document.querySelectorAll('*')].flatMap((e) => e.shadowRoot ? [...e.shadowRoot.querySelectorAll('sd-mermaid')] : []).concat([...document.querySelectorAll('sd-mermaid')]).map((e) => {
    const svg = e.shadowRoot.querySelector('svg'), box = svg.viewBox.baseVal, b = svg.getBBox();
    const defined = [...e.shadowRoot.adoptedStyleSheets].map((s) => [...s.cssRules].map((r) => r.cssText).join()).join();
    const html = svg.outerHTML;
    const colors = [...html.matchAll(/(?:fill|stroke|stop-color|[; "]color)\\s*[=:]\\s*"?\\s*(#[0-9a-fA-F]{3,8}|rgba?\\([^)]+\\)|hsla?\\([^)]+\\)|[a-z]+)\\b/g)].map((m) => m[1]);
    const names = [...html.matchAll(/var\\(--mermaid-([\\w-]+), ?(#|rgb|hsl|[a-z]+\\))/g)].map((m) => m[1]);
    return {
      colors: [...new Set(colors)], undefinedNames: [...new Set(names)].filter((n) => !defined.includes('--mermaid-' + n + ':')),
      placeholder: html.includes('#0d0a'), margin: Math.max(b.x - box.x, b.y - box.y, box.x + box.width - b.x - b.width, box.y + box.height - b.y - b.height), label: svg.getAttribute('aria-label') || svg.getAttribute('aria-labelledby'),
    };
  })`) as { colors: string[]; undefinedNames: string[]; placeholder: boolean; margin: number; label: string }[];
  assert.equal(found.length, kinds.length);
  const neutral = ['none', 'transparent', 'currentColor', 'inherit', 'var', 'url', 'color'];
  const left = found.flatMap((f, i) => {
    const key = kinds[i].key;
    return [
      ...f.colors.filter((c) => !neutral.includes(c) && !FIXED[key]?.includes(c)).map((c) => `${key}: ${c} is not from the theme`),
      ...f.undefinedNames.filter((n) => !FIXED[key]?.includes(n)).map((n) => `${key}: ${n} has no value from the theme`),
      ...(f.placeholder ? [`${key}: a placeholder color is left`] : []),
      ...(f.margin < 18 ? [] : [`${key}: the empty margin is too large (${f.margin})`]),
      ...(f.label ? [] : [`${key}: no name for screen readers`]),
    ];
  });
  assert.deepEqual(left, []);
  await page.context().close();
}

/** Content: links work, nothing in a block can run, a broken block shows where. */
async function content() {
  write('Content.md', `# Content\n\n${block('flowchart LR\n  A[Edit] --> B["<img src=x onerror=window.hacked=1>"]\n  A --> C[x]\n  click A "Editing.md"\n  click C "javascript:window.hacked=1"')}\n${block('flowchart LR\n  A[x --> B')}\n${block('%%{init: {"theme": "dark"}}%%\nflowchart LR\n  A --> B')}`);
  const page = await h.open('#/Content.md', { locale: 'en', mode: 'read' });
  const first = page.locator('sd-mermaid').first();
  await first.locator('svg').waitFor();
  assert.equal(await page.evaluate('window.hacked'), undefined, 'no script from a diagram');
  assert.equal(await first.locator('svg [onerror], svg script, svg a[href^="javascript"]').count(), 0);
  const broken = page.locator('sd-mermaid').nth(1);
  assert.match(await broken.locator('.sd-error').innerText(), /line 2/);
  assert.match(await broken.locator('pre').innerText(), /A\[x --> B/, 'the text stays visible');
  await page.locator('sd-mermaid').nth(2).locator('.sd-mm.own.dark svg').waitFor();
  await first.locator('a', { hasText: 'Edit' }).click();
  await until(() => page.url().endsWith('#/Editing.md'), 'a link to a page opens the page');
  await page.context().close();
}

/** The library is large: pages without Mermaid do not load it. */
async function onlyWhenNeeded() {
  write('Late.md', `# Late\n\n${block('flowchart LR\n  A --> B')}`);
  const page = await h.open('#/Editing.md', { locale: 'en', mode: 'read' });
  const loaded = () => page.evaluate(`performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /mermaidDraw/.test(n)).length`);
  await page.waitForTimeout(800);
  assert.equal(await loaded(), 0, 'not loaded without a Mermaid block');
  await page.evaluate(`location.hash = '#/Late.md'`);
  await page.locator('sd-mermaid svg').first().waitFor();
  assert.ok(await loaded(), 'loaded with the first block');
  await page.context().close();
}

/** Editor: the drawing follows the text, an error keeps the last drawing, the block becomes a Dyadox diagram. */
async function editing() {
  write('Edit.md', `# Edit\n\nBefore.\n\n${block('flowchart LR\n  A[Order] --> B[Ship]')}\nAfter.\n`);
  const page = await h.open('#/Edit.md', { locale: 'en' });
  page.setDefaultTimeout(6000);
  await page.locator('sd-mermaid svg').hover();
  await page.locator('.cm-lp-block:hover .cm-lp-bar button.primary').click();
  const editor = page.locator('.me');
  await editor.locator('sd-mermaid svg').waitFor();
  assert.match(await editor.locator('.kind').innerText(), /Flowchart/);
  const source = editor.locator('.cm-content');
  if (!await source.isVisible()) await page.keyboard.press('Control+Enter');
  await source.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n  B --> C[Invoice]');
  await editor.locator('sd-mermaid svg', { hasText: 'Invoice' }).waitFor();
  await until(() => /A\[Order\] --> B\[Ship\]\n\s*B --> C\[Invoice\]\n```\n\nAfter\.\n$/.test(read('Edit.md')), () => `saved into the block: ${read('Edit.md')}`);
  await page.keyboard.type('\n  C --> D[Archive');
  await editor.locator('.sd-problem-bar').waitFor();
  assert.equal(await editor.locator('.cm-gutterElement.cm-problem-line').innerText(), '4');
  assert.equal(await editor.locator('sd-mermaid .stale svg', { hasText: 'Invoice' }).count(), 1, 'the last drawing stays');
  await page.keyboard.type(']');
  await editor.locator('.sd-problem-bar').waitFor({ state: 'detached' });
  await editor.getByRole('button', { name: /Convert to/ }).click();
  await until(() => /<flow direction="lr">\n {2}Order -> Ship\n {2}Ship -> Invoice\n {2}Invoice -> Archive\n<\/flow>/.test(read('Edit.md')), () => `converted: ${read('Edit.md')}`);
  await page.context().close();
}

/** Dialog for new diagrams: Mermaid goes into the page, not into a file of its own. */
async function inserting() {
  write('Insert.md', '# Insert\n\nText.\n');
  const page = await h.open('#/Insert.md', { locale: 'en' });
  page.setDefaultTimeout(6000);
  await page.locator('.cm-content').first().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Control+Alt+d');
  const dialog = page.getByRole('dialog');
  await dialog.locator('input').first().fill('mermaid');
  await dialog.locator('li', { hasText: 'Pie chart' }).click();
  await dialog.locator('.pv sd-mermaid svg').waitFor();
  assert.equal(await dialog.getByRole('button', { name: /separate file/i }).count(), 0);
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  await until(() => /Text\.\n\n```mermaid\npie/.test(read('Insert.md')), () => `inserted: ${read('Insert.md')}`);
  await page.context().close();
}

try {
  const results = await Promise.allSettled([allTypes(), content(), onlyWhenNeeded(), editing(), inserting()]);
  const failed = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as Error] : []));
  for (const e of failed) console.error(e);
  assert.equal(failed.length, 0, `${failed.length} part(s) failed`);
} finally { await h.close(); }
console.log('mermaidDraw: all tests passed');
