// dyadox build (server/build.ts): navigation, llms files, output folder; HTML only if a Chromium is available.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { navTree, flatPages, summaryOf, inlineViz, llmsTxt, relHref, htmlName, runBuild } from '../server/build';
import { openRenderer } from '../server/render';
import { findRenderBrowser } from '../server/browser';
import { walk } from '../server/check';
import { layoutPath } from '../src/core/store';
import { chromium } from 'playwright-core';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// The expected texts below are German: UI language and document language German
setLocale('de');
setDocLang('de');

const docs: Record<string, string> = {
  'README.md': '---\norder: [Prozesse, Betrieb]\n---\n# Lumora\n\nDoku des Shops.\n<div>\n</div>\n\nNoch mehr.\n',
  'Betrieb.md': '# Betrieb\n\n<div class="x">1</div>\n\nLagebild mit [Kennzahlen](Prozesse.md#start).\n',
  'Prozesse.md': '# Prozesse\n\n![Ablauf](Prozesse/ablauf.viz)\n\nSiehe [Betrieb](Betrieb.md) und ![Bild](Prozesse/bild.png).\n',
  'Prozesse/Retoure.md': '# Retoure & Gutschrift\n\nText.\n',
  'Prozesse/ablauf.viz': '<flow>\n  A -> B\n</flow>\n',
  'Prozesse/bild.png': '',
  'Lose/Notiz.md': '---\nwidth: breit\n---\n# Notiz\n',
  'components/flow.plugin.yaml': fs.readFileSync('fixtures/handbuch/components/prozesse/flow.plugin.yaml', 'utf8'),
  'components/board.plugin.yaml': fs.readFileSync('fixtures/handbuch/components/layout/board.plugin.yaml', 'utf8'),
  'components/card.plugin.yaml': fs.readFileSync('fixtures/handbuch/components/layout/card.plugin.yaml', 'utf8'),
  'components/timeline.plugin.yaml': fs.readFileSync('fixtures/handbuch/components/planung/timeline.plugin.yaml', 'utf8'),
};
const paths = [...new Set(Object.keys(docs).flatMap((p) => p.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))))];
const read = (p: string) => docs[p] ?? '';

// Navigation as in the app: start page first, order: in the front matter, folder X/ under X.md, plain folders with pages
const nav = navTree(paths, read);
assert.deepEqual(nav.map((n) => n.title), ['Start', 'Prozesse', 'Betrieb', 'Lose']);
assert.deepEqual(nav[1].children.map((n) => n.file), ['Prozesse/Retoure.md']);
assert.equal(nav[3].file, undefined);
assert.deepEqual(flatPages(nav), ['README.md', 'Prozesse.md', 'Prozesse/Retoure.md', 'Betrieb.md', 'Lose/Notiz.md']);

// Short description: first text paragraph, without tags and links
assert.equal(summaryOf(docs['README.md']), 'Doku des Shops.');
assert.equal(summaryOf(docs['Betrieb.md']), 'Lagebild mit Kennzahlen.');
assert.equal(summaryOf('# X\n\n' + 'Wort '.repeat(80)).length <= 200, true);

// llms-full.txt: .viz in its place as shorthand
assert.match(inlineViz('Prozesse.md', docs['Prozesse.md'], (p) => docs[p] ?? null), /<!-- eingebettet aus Prozesse\/ablauf\.viz -->\n<flow>\n {2}A -> B\n<\/flow>/);
const llms = llmsTxt(nav, read);
assert.match(llms, /^# Lumora\n\n> Doku des Shops\.\n/);
assert.match(llms, /- \[Retoure & Gutschrift\]\(Prozesse\/Retoure\.md\): Text\./);
assert.match(llms, /^- Lose$/m);
assert.match(llms, /^## Seiten$/m);
// English document language: texts of the site in English
setDocLang('en');
assert.match(inlineViz('Prozesse.md', docs['Prozesse.md'], (p) => docs[p] ?? null), /<!-- embedded from Prozesse\/ablauf\.viz -->/);
assert.match(llmsTxt(nav, read), /^## Pages$/m);
setDocLang('de');

// Positions of the shipped docs lie where the app reads and writes them (X/name.viz → X/name/layout.json),
// otherwise the built page (and the editor) arrange the board on their own
for (const dir of fs.readdirSync('fixtures').map((d) => `fixtures/${d}`).filter((d) => fs.statSync(d).isDirectory())) {
  const files = walk(dir);
  for (const p of files.filter((f) => f.endsWith('/layout.json'))) assert.ok(files.some((f) => f.endsWith('.viz') && layoutPath(f) === p), `${dir}/${p}: no .viz it belongs to`);
}

// Paths in the output folder
assert.equal(htmlName('README.md'), 'index.html');
assert.equal(htmlName('A/B.viz'), 'A/B.html');
assert.equal(relHref('A/B.html', 'index.html'), '../index.html');
assert.equal(relHref('index.html', 'A/Ü x.html'), 'A/%C3%9C%20x.html');
assert.equal(relHref('A/B.html', 'A/B.html'), 'B.html');

// Whole run
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-build-'));
const root = path.join(tmp, 'docs');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
for (const [p, t] of Object.entries(docs)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), p.endsWith('.png') ? PNG : t); }
{
  // a foreign, non-empty folder stays untouched
  const foreign = path.join(tmp, 'fremd');
  fs.mkdirSync(foreign); fs.writeFileSync(path.join(foreign, 'wichtig.txt'), 'x');
  await assert.rejects(runBuild(root, 'dist', { out: foreign, noHtml: true }), /nicht leer/);
  assert.ok(fs.existsSync(path.join(foreign, 'wichtig.txt')));
  await assert.rejects(runBuild(root, 'dist', { out: tmp, noHtml: true }), /enthält die Doku/);
}
{
  // without HTML: no browser needed; an earlier build is replaced
  const out = path.join(root, '.dyadox', 'build');
  await runBuild(root, 'dist', { out, noHtml: true });
  fs.writeFileSync(path.join(out, 'alt.html'), 'alt');
  const r = await runBuild(root, 'dist', { out, noHtml: true });
  assert.ok(!fs.existsSync(path.join(out, 'alt.html')));
  assert.deepEqual(r.pages, []);
  assert.ok(fs.existsSync(path.join(out, 'Prozesse/Retoure.md')));
  assert.match(fs.readFileSync(path.join(out, 'llms-full.txt'), 'utf8'), /<!-- Seite: Betrieb\.md -->/);
  // A diagram that is a link to a file outside the repo: its content does not get into the site
  const away = path.join(tmp, '..', `${path.basename(tmp)}-away.viz`);
  fs.writeFileSync(away, '<flow>\n  Secret -> Site\n</flow>\n');
  fs.symlinkSync(away, path.join(root, 'link.viz'));
  fs.writeFileSync(path.join(root, 'Link.md'), '# Link\n\n![Link](link.viz)\n');
  await runBuild(root, 'dist', { out, noHtml: true });
  const full = fs.readFileSync(path.join(out, 'llms-full.txt'), 'utf8');
  assert.ok(full.includes('# Link') && !full.includes('Secret'), 'nothing from outside in the site');
  for (const f of [away, path.join(root, 'link.viz'), path.join(root, 'Link.md')]) fs.rmSync(f);
}
{
  // The site follows the document language from dyadox.yaml; the German UI messages stay German
  fs.writeFileSync(path.join(root, 'dyadox.yaml'), 'lang: en\n');
  const out = path.join(root, '.dyadox', 'build');
  await runBuild(root, 'dist', { out, noHtml: true });
  assert.match(fs.readFileSync(path.join(out, 'llms-full.txt'), 'utf8'), /<!-- Page: Betrieb\.md -->/);
  fs.rmSync(path.join(root, 'dyadox.yaml'));
  setDocLang('de');
}
const exe = findRenderBrowser();
if (exe && fs.existsSync('dist/index.html')) {
  const out = path.join(tmp, 'public');
  // A flow too wide even when shrunk (a shortcut over the whole length keeps it in one row)
  // A board with six tiles on a readable and on a wide page
  const board = `\n<board>\n${Array.from({ length: 6 }, (_, i) => `  <card title="K${i}">Text</card>`).join('\n')}\n</board>\n`;
  for (const p of ['Betrieb.md', 'Lose/Notiz.md']) fs.appendFileSync(path.join(root, p), board);
  fs.appendFileSync(path.join(root, 'Lose/Notiz.md'), '\n<timeline year="2026" today="no">\n  == Shop ==\n  Checkout: 01-03\n  Suche: 03-12\n</timeline>\n');
  fs.appendFileSync(path.join(root, 'Prozesse.md'), `\n<flow>\n${Array.from({ length: 23 }, (_, i) => `  S${i + 1} -> S${i + 2}`).join('\n')}\n  S1 -> S24\n</flow>\n`);
  const r = await runBuild(root, path.resolve('dist'), { out, renderer: () => openRenderer(path.resolve('dist')) });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.pages.sort(), ['Betrieb.html', 'Lose/Notiz.html', 'Prozesse.html', 'Prozesse/Retoure.html', 'Prozesse/ablauf.html', 'index.html']);
  const p = fs.readFileSync(path.join(out, 'Prozesse.html'), 'utf8');
  assert.ok(!p.includes('{{'), 'placeholders replaced');
  assert.match(p, /<html lang="de"/);
  assert.match(p, /<template shadowrootmode="open"><link rel="stylesheet" href="assets\/c-[0-9a-f]{10}\.css">/);
  assert.match(p, /href="Betrieb\.html"/);
  assert.match(p, /src="Prozesse\/bild\.png"/);
  assert.match(p, /aria-current="page">Prozesse</);
  assert.ok(!/data-sd-start/.test(p), 'no editor data');
  assert.equal(p.match(/<script/g)?.length, 1, 'one script: the step player of the flow');
  assert.ok(fs.existsSync(path.join(out, 'Prozesse/bild.png')));
  assert.match(fs.readFileSync(path.join(out, 'Betrieb.html'), 'utf8'), /href="Prozesse\.html#start"/);
  assert.match(fs.readFileSync(path.join(out, 'Prozesse/Retoure.html'), 'utf8'), /href="\.\.\/assets\/doc-/);
  // Page width from the front matter (German form too)
  assert.match(fs.readFileSync(path.join(out, 'Lose/Notiz.html'), 'utf8'), /<div class="sd-doc" data-width="wide">/);
  assert.match(p, /<div class="sd-doc">/);
  // Markdown of the page: link and copy button in the document language, no script tag of their own; not on .viz pages
  assert.match(fs.readFileSync(path.join(out, 'Prozesse/Retoure.html'), 'utf8'), /<div class="sd-md"><a href="Retoure\.md" type="text\/markdown">Markdown<\/a><button [^>]*>Als Markdown kopieren<\/button>/);
  assert.ok(!fs.readFileSync(path.join(out, 'Prozesse/ablauf.html'), 'utf8').includes('sd-md'));
  // Without scripts: the too wide flow scrolls on its own with a fade at the right edge until scrolled to the end
  const browser = await chromium.launch({ executablePath: exe });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false });
  await page.goto('file://' + path.join(out, 'Prozesse.html'));
  // (in the page: Playwright's locators would also find the flow inside the embedded .viz)
  const flows = () => page.evaluate(() => [...document.querySelectorAll('.sd-doc [data-sd-wide]')].map((e) => ({
    tag: e.tagName, fade: getComputedStyle(e).maskImage !== 'none', over: e.scrollWidth - e.clientWidth,
    drawn: e.shadowRoot!.querySelector('.sd-graph')?.getBoundingClientRect().width ?? 0, width: e.clientWidth })));
  const [fits, wide] = await flows();
  assert.deepEqual([fits.tag, fits.fade, fits.over], ['SD-VIZ', false, 0], 'no fade at a flow that fits');
  assert.deepEqual([wide.tag, wide.fade], ['SD-FLOW', true], 'fade at a flow too wide');
  assert.ok(wide.over > 0 && Math.abs(wide.width + wide.over - wide.drawn) < 2, `scrolls as far as drawn (${wide.over} at ${wide.drawn})`);
  await page.evaluate(() => { const e = document.querySelector('.sd-doc sd-flow')!; e.scrollLeft = e.scrollWidth; });
  await page.waitForTimeout(100);
  assert.equal((await flows())[1].fade, false, 'no fade at the right end');
  // Without scripts the board takes as many columns as its width allows (as in the editor), not those of the render window
  const columns = async (file: string, width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('file://' + path.join(out, file));
    return page.evaluate(() => new Set([...document.querySelector('sd-board')!.shadowRoot!.querySelectorAll('.board-item')].map((e) => e.getBoundingClientRect().left)).size);
  };
  assert.deepEqual([await columns('Betrieb.html', 1440), await columns('Lose/Notiz.html', 1440), await columns('Lose/Notiz.html', 390)], [2, 3, 1]);
  // The timeline (drawn once, at the render width) stretches with a wider column and scrolls below the text column
  // instead of squeezing its rows and labels
  const timeline = () => page.evaluate(() => {
    const e = document.querySelector('sd-timeline')!;
    return { host: e.clientWidth, drawn: Math.round(e.shadowRoot!.querySelector('.tl')!.getBoundingClientRect().width) };
  });
  const narrow = await timeline();
  assert.ok(narrow.host < 400 && narrow.drawn === 660, `scrolls when narrow (${JSON.stringify(narrow)})`);
  await columns('Lose/Notiz.html', 1440);
  const stretched = await timeline();
  assert.ok(stretched.host > 900 && stretched.drawn === stretched.host, `stretches on a wide page (${JSON.stringify(stretched)})`);
  // The button copies the page's Markdown (fetch needs http, not file://)
  const server = http.createServer((q, res) => {
    const file = path.join(out, decodeURIComponent(q.url!.split('?')[0]));
    // The browser also asks for files the site does not have, e.g. /favicon.ico
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const copyPage = await ctx.newPage();
  await copyPage.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/Prozesse/Retoure.html`);
  await copyPage.click('.sd-md button');
  await copyPage.waitForSelector('.sd-md button:text("Kopiert")');
  assert.equal(await copyPage.evaluate(() => navigator.clipboard.readText()), fs.readFileSync(path.join(root, 'Prozesse/Retoure.md'), 'utf8'));
  server.close();
  await browser.close();
} else console.log('build: HTML skipped (no Chromium or frontend not built)');
fs.rmSync(tmp, { recursive: true, force: true });

console.log('build: ok');
