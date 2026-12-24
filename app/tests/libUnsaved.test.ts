// Texts that are not saved are never lost silently (core/store.ts), seen by a page that embeds the editor (src/lib.ts):
// a failed save is tried again, a change from outside does not replace an own text, the page decides a conflict, what a
// lock kept from being saved is saved once it goes, and saves of one file do not overtake each other. Also what the page
// puts next to it: a button on the lock, a note in place of "saved", no assistant.
// Runs in a headless Chromium; skipped without Chromium or dist-lib/ (npm run build:lib).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { findRenderBrowser } from '../server/browser';

const bundle = path.resolve('dist-lib');
const exe = findRenderBrowser();
if (!exe || !fs.existsSync(path.join(bundle, 'dyadox-editor.js'))) {
  console.log(`libUnsaved: skipped (${exe ? 'library not built (npm run build:lib)' : 'no Chromium found'})`);
  process.exit(0);
}

const html = `<!doctype html><html lang="en"><body style="margin:0"><div id="host" style="position:absolute;inset:0"></div>
<script type="module">
const f = window.file = { text: 'Start.\\n', version: 1, fail: '', delay: 0, writes: 0, conflicts: 0 };
const list = ['Note.md'];
const { mountEditor } = await import('/dyadox-editor.js');
window.asked = [];
window.allowed = 0;
window.editor = await mountEditor(document.getElementById('host'), {
  locale: 'en', assistant: false, onConflict: (c) => window.asked.push(c),
  backend: {
    fileUrl: (p) => '/f/' + p,
    listFiles: async () => ({ root: 'x', files: list.map((path) => ({ path, type: 'file' })) }),
    readText: async (p) => (p === 'Note.md' ? { text: f.text, version: String(f.version) } : null),
    async writeText(p, text, base) {
      const v = f.version;
      f.writes++;
      if (f.delay) await new Promise((r) => setTimeout(r, f.delay));
      if (f.fail) throw new Error(f.fail);
      if (base.version !== String(v)) { f.conflicts++; return { ok: false, conflict: true, current: String(v), message: 'conflict' }; }
      f.text = text;
      return { ok: true, version: String(++f.version) };
    },
    writeRaw: async () => {}, remove: async () => {}, rename: async () => {}, mkdir: async () => {},
    subscribe: (on) => { window.outside = (text) => { f.text = text; f.version++; on.file({ event: 'change', path: 'Note.md', own: false, version: String(f.version) }); };
      window.gone = () => { list.length = 0; on.file({ event: 'unlink', path: 'Note.md', own: false }); };
      window.back = () => { list.push('Note.md'); on.file({ event: 'add', path: 'Note.md', own: false, version: String(f.version) }); };
      return () => {}; },
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [], path: 'this browser' }), save: async () => {} },
  },
});
window.ready = true;
</script></body></html>`;
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  if (p === '/') { res.writeHead(200, { 'content-type': 'text/html' }).end(html); return; }
  const file = path.join(bundle, p);
  if (!file.startsWith(bundle) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));

interface W {
  ready?: boolean; allowed: number; outside(text: string): void; gone(): void; back(): void;
  file: { text: string; fail: string; delay: number; writes: number; conflicts: number };
  asked: { path: string; keepMine(): void; takeTheirs(): void }[];
  editor: { save(): Promise<string[]>; textOf(p: string): string | undefined; run(id: string): boolean; setReadOnly(r: string | null, a?: { label: string; run(): void }): void; setSaveNote(n: string | null): void };
}
const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript('globalThis.__name = (f) => f');
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/#/Note.md`);
  await page.waitForFunction(() => (window as unknown as W).ready);
  const content = page.locator('main .cm-content');
  const saved = page.locator('.crumbs .save');
  const stored = () => page.evaluate(() => (window as unknown as W).file.text);
  const set = (patch: Partial<W['file']>) => page.evaluate((p) => { Object.assign((window as unknown as W).file, p); }, patch);
  const save = () => page.evaluate(() => (window as unknown as W).editor.save());
  await content.getByText('Start.').click();
  await page.keyboard.press('End');

  // A failed save says so and is tried again with the next save
  await set({ fail: 'disk full' });
  await page.keyboard.type(' One.');
  await saved.filter({ hasText: 'Not saved' }).waitFor();
  assert.deepEqual(await save(), ['Note.md'], 'the page learns what is not saved');
  assert.equal(await page.evaluate(() => (window as unknown as W).editor.textOf('Note.md')), 'Start. One.\n');
  // A change from outside does not take its place
  await page.evaluate(() => (window as unknown as W).outside('Theirs.\n'));
  await page.waitForTimeout(200);
  await content.getByText('Start. One.').waitFor();
  await set({ fail: '' });
  assert.deepEqual(await save(), ['Note.md']);
  assert.equal(await page.evaluate(() => (window as unknown as W).asked.length), 1, 'the page is asked');
  assert.equal(await stored(), 'Theirs.\n', 'nothing overwritten');
  assert.equal(await page.locator('.toasts .toast').filter({ hasText: 'in the meantime' }).count(), 0, 'no notice besides the page');
  await page.evaluate(() => (window as unknown as W).asked[0].keepMine());
  await saved.filter({ hasText: 'Saved' }).waitFor();
  assert.equal(await stored(), 'Start. One.\n');
  assert.deepEqual(await save(), []);

  // The other way round: the stored text takes the place of the own one
  await page.evaluate(() => { const w = window as unknown as W; w.file.fail = 'x'; });
  await page.keyboard.type(' Two.');
  await saved.filter({ hasText: 'Not saved' }).waitFor();
  await page.evaluate(() => { const w = window as unknown as W; w.file.fail = ''; w.outside('Theirs again.\n'); });
  await save();
  await page.evaluate(() => (window as unknown as W).asked[1].takeTheirs());
  await content.getByText('Theirs again.').waitFor();
  assert.deepEqual(await save(), []);
  assert.equal(await stored(), 'Theirs again.\n');

  // Typing on while a slow save runs: the next one waits for its version, no conflict with oneself
  await set({ delay: 700, conflicts: 0 });
  await content.getByText('Theirs again.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' A');
  await page.waitForTimeout(450);
  await page.keyboard.type('B');
  await page.waitForTimeout(450);
  await page.keyboard.type('C');
  await page.waitForFunction(() => (window as unknown as W).file.text.includes('again. ABC'));
  assert.equal(await page.evaluate(() => (window as unknown as W).file.conflicts), 0);
  await set({ delay: 0 });
  assert.deepEqual(await save(), []);

  // A lock right after typing: the text waits and is saved once the lock goes; its button belongs to the page
  await page.keyboard.type(' Late.');
  await page.evaluate(() => { const w = window as unknown as W; w.editor.setReadOnly('Not allowed yet.', { label: 'Allow', run: () => { w.allowed++; w.editor.setReadOnly(null); } }); });
  await saved.filter({ hasText: 'Not saved' }).waitFor();
  assert.equal(await stored(), 'Theirs again. ABC\n');
  await page.locator('.lock-bar').getByRole('button', { name: 'Allow' }).click();
  await page.waitForFunction(() => (window as unknown as W).file.text === 'Theirs again. ABC Late.\n');
  assert.equal(await page.evaluate(() => (window as unknown as W).allowed), 1);

  // The file disappears right after typing (another program replaces it): the text waits and is saved once it is back
  await content.getByText('Late.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Gone.');
  await page.evaluate(() => (window as unknown as W).gone());
  await page.waitForTimeout(700);
  assert.deepEqual(await save(), ['Note.md']);
  assert.equal(await stored(), 'Theirs again. ABC Late.\n');
  await page.evaluate(() => (window as unknown as W).back());
  await page.waitForFunction(() => (window as unknown as W).file.text === 'Theirs again. ABC Late. Gone.\n');
  await saved.filter({ hasText: 'Saved' }).waitFor();

  // The view "Text" shows no diagrams: keys that belong to a selected one do nothing there, and fail nothing
  await page.locator('.crumbs').getByText('Text', { exact: true }).click();
  await content.getByText('Late. Gone.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' x');
  assert.deepEqual(errors, []);
  await page.waitForFunction(() => (window as unknown as W).file.text.endsWith('Gone. x\n'));

  // Note in place of "saved", no assistant
  await page.evaluate(() => (window as unknown as W).editor.setSaveNote('Only here'));
  await saved.filter({ hasText: 'Only here' }).waitFor();
  await page.evaluate(() => (window as unknown as W).editor.setSaveNote(null));
  await saved.filter({ hasText: 'Saved' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'AI assistant' }).count(), 0);
  assert.equal(await page.evaluate(() => (window as unknown as W).editor.run('ai.toggleChat')), false);
  await page.evaluate(() => (window as unknown as W).editor.run('app.shortcuts'));
  await page.getByText('Custom shortcuts: this browser').waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
console.log('libUnsaved: ok');
