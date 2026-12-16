// Library build (src/lib.ts): a foreign page loads dist-lib/dyadox-editor.js and mounts the whole editor with its own
// backend, here one in the page's memory. The page shows and saves its files, a change by someone else ends in a
// conflict instead of being overwritten, a command of the page runs from the palette, the page's frame (rail, header and
// footer of the sidebar) and its search hits appear in the editor, and mounting again with other files shows only those. The page's own frame keeps its path; the editor uses the hash.
// Runs in a headless Chromium; skipped without Chromium or dist-lib/ (npm run build:lib).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { findRenderBrowser } from '../server/browser';

const bundle = path.resolve('dist-lib');
const exe = findRenderBrowser();
if (!exe || !fs.existsSync(path.join(bundle, 'dyadox-editor.js'))) {
  console.log(`lib: skipped (${exe ? 'library not built (npm run build:lib)' : 'no Chromium found'})`);
  process.exit(0);
}

const site = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-lib-'));
fs.cpSync(bundle, path.join(site, 'editor'), { recursive: true });
fs.writeFileSync(path.join(site, 'index.html'), `<!doctype html><html lang="en"><body style="margin:0">
<header id="frame">Frame of the page</header>
<div id="host" style="position:absolute;top:40px;left:0;right:0;bottom:0"></div>
<script type="module">
const files = { a: new Map([['README.md', { text: '# Start A\\n\\nHello.\\n', version: 'v1' }]]),
                b: new Map([['README.md', { text: '# Other B\\n', version: 'v1' }]]) };
let n = 1;
window.ran = [];
window.opened = [];
window.missing = [];
window.writes = [];
const memory = (set) => {
  const m = files[set];
  return {
    fileUrl: (p) => '/blob/' + p,
    listFiles: async () => ({ root: set, files: [...m.keys()].map((p) => ({ path: p, type: 'file' })) }),
    readText: async (p) => m.has(p) ? { ...m.get(p) } : null,
    async writeText(p, text, base) {
      window.writes.push({ set, p, text, base });
      const f = m.get(p);
      if (f ? base.version !== f.version : base.exists) return { ok: false, conflict: true, current: f && f.version, message: 'conflict' };
      const version = 'v' + ++n;
      m.set(p, { text, version });
      return { ok: true, version };
    },
    writeRaw: async () => {}, remove: async (p) => { m.delete(p); }, rename: async () => {}, mkdir: async () => {},
    subscribe: () => () => {},
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [] }), save: async () => {} },
  };
};
window.files = files;
const lib = await import('/editor/dyadox-editor.js');
window.api = lib.EDITOR_API;
const part = (id, text) => { const el = document.createElement('div'); el.id = id; el.textContent = text; return el; };
window.mount = async (set) => {
  if (window.editor) await window.editor.unmount();
  window.editor = await lib.mountEditor(document.getElementById('host'), {
    backend: memory(set), locale: 'en',
    commands: [{ id: 'page.hello', title: 'Hello from the page', category: 'Page', run: () => window.ran.push('hello') }],
    search: set === 'a'
      ? (q) => 'other set'.includes(q.toLowerCase()) ? [{ id: 'b', label: 'Other set', section: 'Sets', icon: 'book', run: () => window.ran.push('set') }] : []
      // A search on a server: the answer to an older query comes last and must not win
      : (q) => new Promise((r) => setTimeout(() => r([{ id: q, label: 'Hub ' + q, section: 'Hub', excerpt: [['the ', false], [q, true]], run: () => window.ran.push('hub ' + q) }]), q.length === 1 ? 400 : 20)),
    onOpen: (p) => window.opened.push(set + ':' + p),
    onMissing: (p) => window.missing.push(set + ':' + p),
    frame: { rail: part('rail', 'Rail ' + set), railWidth: 48, sideHeader: part('head', 'Head ' + set), sideFooter: part('foot', 'Foot ' + set) },
  });
};
await window.mount('a');
window.ready = true;
</script></body></html>`);
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  if (p === '/' || p === '/space/a') p = '/index.html';
  const file = path.join(site, p);
  if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${origin}/space/a`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  assert.equal(await page.evaluate(() => (window as unknown as { api: number }).api), 2, 'interface version');
  const content = page.locator('main .cm-content');
  await content.waitFor();
  assert.ok((await content.innerText()).includes('Hello.'), 'shows the start page of the backend');
  assert.equal(new URL(page.url()).pathname, '/space/a', 'the page keeps its path');
  assert.deepEqual(await page.evaluate(() => (window as unknown as { opened: string[] }).opened), ['a:README.md'], 'tells the page which file is open');

  // An address of a file that is not there: the page hears of it (and may know where it went)
  await page.evaluate(() => { location.hash = '#/Gone.md'; });
  await page.waitForFunction(() => (window as unknown as { missing: string[] }).missing.length > 0);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { missing: string[] }).missing), ['a:Gone.md']);
  await page.evaluate(() => { location.hash = '#/README.md'; });
  await content.waitFor();
  assert.equal(await page.locator('#frame').innerText(), 'Frame of the page');

  // Saving sends the version it is based on
  await content.click();
  await content.press('Control+End');
  await page.keyboard.type(' Mine.');
  await page.waitForFunction(() => (window as unknown as { files: { a: Map<string, { text: string }> } }).files.a.get('README.md')!.text.includes('Mine.'));
  const first = await page.evaluate(() => (window as unknown as { writes: { base: { version?: string } }[] }).writes[0]);
  assert.equal(first.base.version, 'v1');

  // Someone else saved in between: conflict, nothing overwritten
  await page.evaluate(() => { (window as unknown as { files: { a: Map<string, unknown> } }).files.a.set('README.md', { text: '# Start A\n\nTheirs.\n', version: 'v50' }); });
  await page.keyboard.type(' Again.');
  await page.locator('.toasts .toast').filter({ hasText: 'README.md' }).waitFor();
  assert.equal(await page.evaluate(() => (window as unknown as { files: { a: Map<string, { text: string }> } }).files.a.get('README.md')!.text), '# Start A\n\nTheirs.\n');

  // A command of the page in the palette
  await page.keyboard.press('Control+k');
  await page.keyboard.type('>Hello from the page');
  await page.getByRole('option', { name: /Hello from the page/ }).first().click();
  assert.deepEqual(await page.evaluate(() => (window as unknown as { ran: string[] }).ran), ['hello']);

  // The page's frame: rail left of the sidebar, header in place of the editor's name, footer below the tree
  assert.equal(await page.locator('#host .rail #rail').innerText(), 'Rail a');
  assert.equal(await page.locator('#host .side #head').innerText(), 'Head a');
  assert.equal(await page.locator('#host .side #foot').innerText(), 'Foot a');
  assert.equal(await page.locator('#host .side .brand').count(), 0, 'the header takes the place of the name');
  const railBox = (await page.locator('#rail').boundingBox())!;
  const sideBox = (await page.locator('#host .side').boundingBox())!;
  assert.ok(railBox.x < sideBox.x && railBox.width === 48, 'the rail is a column left of the sidebar');

  // The page's hits in the search, and run() from the page
  assert.equal(await page.evaluate(() => (window as unknown as { editor: { run(c: string): boolean } }).editor.run('app.quickOpen')), true);
  await page.keyboard.type('other');
  await page.getByRole('option', { name: /Other set/ }).click();
  assert.deepEqual(await page.evaluate(() => (window as unknown as { ran: string[] }).ran), ['hello', 'set']);
  assert.equal(await page.evaluate(() => (window as unknown as { editor: { run(c: string): boolean } }).editor.run('no.such.command')), false);

  // Mounted again with other files: only those
  await page.evaluate(() => (window as unknown as { mount(s: string): Promise<void> }).mount('b'));
  await page.waitForFunction(() => document.querySelector('main .cm-content')?.textContent?.includes('Other B'));
  assert.ok(!(await page.locator('#host').innerText()).includes('Start A'), 'nothing of the first files remains');
  assert.equal(await page.locator('#host #head').innerText(), 'Head b', 'the frame of the new mount');
  assert.equal(await page.locator('#host #rail').count(), 1);

  // A search that answers with a promise: hits with excerpt, only the latest query counts
  assert.equal(await page.evaluate(() => (window as unknown as { editor: { run(c: string): boolean } }).editor.run('app.quickOpen')), true);
  await page.keyboard.type('far', { delay: 30 });
  const latest = page.getByRole('option', { name: /Hub far/ });
  await latest.waitFor();
  assert.equal(await latest.locator('mark').first().innerText(), 'far', 'the excerpt marks the match');
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole('option', { name: /Hub f\b/ }).count(), 0, 'the late answer to "f" is dropped');
  await latest.click();
  assert.deepEqual(await page.evaluate(() => (window as unknown as { ran: string[] }).ran), ['hello', 'set', 'hub far']);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
console.log('lib: ok');
