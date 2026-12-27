// No way to lose a text (core/store.ts), each case on a fresh page that embeds the editor (src/lib.ts) with files that
// change, fail, disappear and come back underneath it. Named after what went wrong once: changes from outside, saves
// that overlap, files that cannot be read, deleted files, the state shown, the conflict, other Markdown endings, panels.
// `node tests/libTextLoss.test.ts <part of a name>` runs only those. Skipped without Chromium or dist-lib/ (npm run build:lib).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { findRenderBrowser } from '../server/browser';

const bundle = path.resolve('dist-lib');
const exe = findRenderBrowser();
if (!exe || !fs.existsSync(path.join(bundle, 'dyadox-editor.js'))) {
  console.log(`libTextLoss: skipped (${exe ? 'library not built (npm run build:lib)' : 'no Chromium found'})`);
  process.exit(0);
}

const html = `<!doctype html><html lang="en"><body style="margin:0"><div id="host" style="position:absolute;inset:0"></div>
<script type="module">
const o = JSON.parse(decodeURIComponent(location.search.slice(1)) || '{}');
const files = new Map(Object.entries(o.files ?? { 'Note.md': 'Start.\\n' }).map(([p, text]) => [p, { text, version: 1 }]));
const w = window.w = { fail: '', readFail: '', saveDelay: 0, readDelay: 0, reads: 0, renameDelay: 0, sent: [], writes: [], paths: () => [...files.keys()].sort(), conflicts: 0, asked: [], on: null,
  text: (p = 'Note.md') => files.get(p)?.text,
  // Someone else writes, deletes, brings back
  outside(text, p = 'Note.md') { const f = files.get(p); f.text = text; f.version++; w.on.file({ event: 'change', path: p, own: false, version: ver(f) }); },
  quietly(text, p = 'Note.md') { const f = files.get(p); f.text = text; f.version++; },
  drop(p = 'Note.md', quiet) { w.gone = files.get(p); files.delete(p); if (!quiet) w.on.file({ event: 'unlink', path: p, own: false }); },
  back(p = 'Note.md', text) { if (text) w.gone = { text, version: w.gone.version + 1 }; files.set(p, w.gone); w.on.file({ event: 'add', path: p, own: false, version: ver(w.gone) }); },
  reset() { w.on.reset(); } };
const ver = (f) => (o.noVersions ? undefined : String(f.version));
const wait = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : null);
const { mountEditor } = await import('/dyadox-editor.js');
w.editor = await mountEditor(document.getElementById('host'), {
  locale: 'en', ...(o.ask ? { onConflict: (c) => w.asked.push(c) } : {}), ...(o.external ? { external: o.external } : {}),
  backend: {
    fileUrl: (p) => '/f/' + p,
    listFiles: async () => ({ root: 'x', files: [...new Set([...files.keys()].flatMap((p) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))].map((path) => ({ path, type: 'dir' }))
      .concat([...files.keys()].map((path) => ({ path, type: 'file' }))) }),
    async readText(p) {
      const f = files.get(p);
      const got = f && { text: f.text, version: ver(f) };
      if (f) w.reads++;
      await wait(w.readDelay);
      if (f && (w.readFail || o.unreadable === p && !w.readable)) throw new Error(w.readFail || 'Too large');
      return got ?? null;
    },
    async writeText(p, text, base) {
      w.writes.push({ path: p, text, base });
      await wait(w.saveDelay);
      if (w.fail) throw new Error(w.fail);
      const f = files.get(p);
      const current = f && ver(f);
      if (!o.noVersions && (base.exists ? !f || base.version !== undefined && base.version !== current : !!f || base.version !== undefined)) {
        w.conflicts++;
        return { ok: false, conflict: true, current, message: f ? 'changed' : 'gone' };
      }
      files.set(p, { text, version: (f?.version ?? 100) + 1 });
      return { ok: true, version: ver(files.get(p)) };
    },
    writeRaw: async () => {}, remove: async (p) => { files.delete(p); }, mkdir: async () => {},
    async rename(a, b) {
      await wait(w.renameDelay);
      if (a === o.stuck) throw new Error('in use');
      for (const [p, f] of [...files]) if (p === a || p.startsWith(a + '/')) { files.delete(p); files.set(b + p.slice(a.length), f); }
    },
    ...(o.live ? { live: (h) => { setTimeout(() => h.message({ t: 'hello', clientId: 'me' }), 10); return { close() {}, send(m) {
      if (m.t === 'open') setTimeout(() => h.message({ t: 'opened', path: m.path, file: 'id-' + m.path, version: 0, text: files.get(m.path).text, canEdit: true, people: [] }), 20);
      w.sent.push(m);
    } }; } } : {}),
    subscribe: (on) => { w.on = on; return () => {}; },
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [], path: 'x' }), save: async () => {} },
  },
});
window.ready = true;
</script></body></html>`;
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
let panelHits = 0;
const leaks: string[] = [];
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
  if (p.startsWith('/f/')) { res.writeHead(404).end(); return; }
  if (p === '/') { res.writeHead(200, { 'content-type': 'text/html' }).end(html); return; }
  if (p.startsWith('/leak')) { leaks.push(p); res.writeHead(200, { 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*' }).end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20"/></svg>'); return; }
  if (p === '/panel') { panelHits++; res.writeHead(200, { 'content-type': 'text/html' }).end('<p>From elsewhere</p>'); return; }
  const file = path.join(bundle, p);
  if (!file.startsWith(bundle) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;
const origin = `http://localhost:${port}`;
/** Another server, as the browser sees it: same machine, other name. */
const elsewhere = `http://127.0.0.1:${port}`;

interface World {
  fail: string; readFail: string; renameDelay: number; sent: { t: string }[]; paths(): string[]; saveDelay: number; readDelay: number; readable: boolean; conflicts: number;
  writes: { path: string; text: string; base: { version?: string; exists: boolean } }[];
  asked: { path: string; keepMine(): void; takeTheirs(): void }[];
  text(p?: string): string | undefined; outside(t: string, p?: string): void; quietly(t: string, p?: string): void;
  drop(p?: string, quiet?: boolean): void; back(p?: string, text?: string): void; reset(): void;
  editor: { save(): Promise<string[]>; pending(): boolean; textOf(p: string): string | undefined; setReadOnly(r: string | null): void; run(id: string): boolean; unmount(o?: { discard?: boolean }): Promise<void> };
}
interface Options { files?: Record<string, string>; ask?: boolean; noVersions?: boolean; unreadable?: string; stuck?: string; external?: 'ask'; live?: boolean; open?: string }
interface Tools {
  page: Page; main: ReturnType<Page['locator']>; state: ReturnType<Page['locator']>; toast: ReturnType<Page['locator']>;
  w<T>(fn: (w: World) => T | Promise<T>): Promise<T>; stored(p?: string): Promise<string | undefined>; type(text: string): Promise<void>; has(text: string): Promise<void>;
}
const browser = await chromium.launch({ executablePath: exe });
const failed: string[] = [];
const only = process.argv[2];

async function given(name: string, o: Options, test: (t: Tools) => Promise<void>) {
  if (only && !name.includes(only)) return;
  leaks.length = 0;
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript('globalThis.__name = (f) => f');
  try {
    await page.goto(`${origin}/?${encodeURIComponent(JSON.stringify(o))}#/${o.open ?? 'Note.md'}`);
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
    const main = page.locator('main .cm-content');
    const w = <T>(fn: (w: World) => T | Promise<T>) => page.evaluate(`(${fn.toString()})(window.w)`) as Promise<T>;
    await test({
      page, main, w, state: page.locator('.crumbs .save'), toast: page.locator('.toasts .toast'),
      stored: (p = 'Note.md') => page.evaluate((f) => (window as unknown as { w: World }).w.text(f), p),
      async type(text) {
        await main.locator('.cm-line').first().click();
        await page.keyboard.press('End');
        await page.keyboard.type(text);
      },
      has: (text) => main.getByText(text).first().waitFor(),
    });
    assert.deepEqual(errors, []);
  } catch (e) {
    failed.push(name);
    if (process.env.SHOW) console.log(await page.evaluate(() => { let o = ''; const w = (r: ParentNode) => r.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) { o += e.localName + ': ' + e.shadowRoot.innerHTML.slice(0, 900) + '\n'; w(e.shadowRoot); } }); w(document); return o; }), await page.evaluate(() => (window as unknown as { w: World }).w.writes));
    console.log(`  FAILED ${name}\n    ${(e as Error).message.split('\n').slice(0, 12).join('\n    ')}`);
  } finally {
    await page.close();
  }
}

// --- Changes from outside --------------------------------------------------------------------------

await given('outside: while the own save runs', { ask: true }, async (t) => {
  await t.w((w) => { w.saveDelay = 500; });
  await t.type(' MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.writes.length > 0);
  await t.w((w) => w.outside('Theirs.\n'));
  await t.page.waitForTimeout(250);
  await t.has('Start. MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length > 0);
  assert.equal(await t.stored(), 'Theirs.\n');
  await t.has('Start. MINE');
  assert.equal(await t.w((w) => w.editor.pending()), true);
});

await given('outside: a second time after a conflict', { ask: true }, async (t) => {
  await t.type(' MINE');
  await t.w((w) => w.quietly('Theirs 1.\n'));
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length === 1);
  await t.w((w) => w.outside('Theirs 2.\n'));
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length === 2);
  await t.has('Start. MINE');
  // The answer to the newer question counts, the older one overwrites nothing nobody saw
  await t.w((w) => w.asked[0].keepMine());
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length === 3);
  assert.equal(await t.stored(), 'Theirs 2.\n');
  await t.w((w) => w.asked[2].keepMine());
  await t.state.filter({ hasText: /^Saved$/ }).waitFor();
  assert.equal(await t.stored(), 'Start. MINE\n');
});

await given('outside: after a failed save', { ask: true }, async (t) => {
  await t.w((w) => { w.fail = 'disk full'; });
  await t.type(' MINE');
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  await t.w((w) => w.outside('Theirs.\n'));
  await t.page.waitForTimeout(200);
  await t.has('Start. MINE');
  await t.w((w) => { w.fail = ''; w.outside('Theirs again.\n'); });
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length > 0);
  await t.has('Start. MINE');
  assert.equal(await t.stored(), 'Theirs again.\n');
});

await given('outside: typing while the other text is read', { ask: true }, async (t) => {
  await t.has('Start.');
  await t.w((w) => { w.readDelay = 400; w.outside('Theirs.\n'); });
  await t.type(' MINE');
  await t.page.waitForTimeout(600);
  await t.has('Start. MINE');
  assert.equal(await t.w((w) => w.editor.pending()), true);
});

await given('outside: typed and saved while the text is read', { noVersions: true }, async (t) => {
  await t.has('Start.');
  // Told of a change, but the text is the same: what was typed is saved, and what was read before it does not replace it
  await t.w((w) => { w.readDelay = 900; w.outside('Start.\n'); });
  await t.type(' MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.text()?.includes('MINE'));
  await t.page.waitForTimeout(2100);
  await t.has('Start. MINE');
  assert.equal(await t.stored(), 'Start. MINE\n');
});

await given('outside: typed while the other text is read', { noVersions: true, ask: true }, async (t) => {
  await t.has('Start.');
  await t.w((w) => { w.readDelay = 900; w.outside('Theirs.\n'); });
  await t.type(' MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length > 0);
  await t.has('Start. MINE');
  assert.equal(await t.stored(), 'Theirs.\n');
});

await given('outside: right after the own save, heard before its answer', {}, async (t) => {
  await t.w((w) => { w.saveDelay = 300; });
  await t.type(' MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.writes.length > 0);
  // Written before the answer arrives; the event is about the version after the own one
  await t.page.evaluate(() => {
    const w = (window as unknown as { w: World }).w;
    const timer = setInterval(() => { if (w.text()!.includes('MINE')) { clearInterval(timer); w.outside('Start. MINE and theirs.\n'); } }, 0);
  });
  await t.has('MINE and theirs.');
  assert.equal(await t.w((w) => w.editor.pending()), false);
});

await given('outside: without an own change it is shown', {}, async (t) => {
  await t.has('Start.');
  await t.w((w) => w.outside('Theirs.\n'));
  await t.has('Theirs.');
  assert.equal(await t.w((w) => w.editor.pending()), false);
});

// --- Gone for a while -------------------------------------------------------------------------------

await given('gone: locked right after typing, then everything is read again', { ask: true }, async (t) => {
  await t.type(' MINE');
  await t.w((w) => w.editor.setReadOnly('The folder is not there.'));
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  assert.equal(await t.w((w) => w.editor.pending()), true);
  // Back: first the reset, then writable, as well as the other way round
  await t.w((w) => { w.reset(); });
  await t.page.waitForTimeout(150);
  await t.has('Start. MINE');
  await t.w((w) => w.editor.setReadOnly(null));
  await t.state.filter({ hasText: /^Saved$/ }).waitFor();
  assert.equal(await t.stored(), 'Start. MINE\n');
  assert.equal(await t.w((w) => w.editor.pending()), false);
});

await given('gone: changed by someone else until it is back', { ask: true }, async (t) => {
  await t.type(' MINE');
  await t.w((w) => { w.editor.setReadOnly('The folder is not there.'); w.quietly('Theirs.\n'); });
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  await t.w((w) => { w.editor.setReadOnly(null); w.reset(); });
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.asked.length > 0);
  await t.has('Start. MINE');
  assert.equal(await t.stored(), 'Theirs.\n');
});

await given('gone: deleted while nothing was heard is not written again by itself', {}, async (t) => {
  await t.w((w) => { w.fail = 'offline'; });
  await t.type(' MINE');
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  await t.w((w) => { w.fail = ''; w.drop('Note.md', true); w.reset(); });
  await t.page.getByRole('button', { name: 'Create again' }).waitFor();
  assert.equal(await t.stored(), undefined);
  assert.equal(await t.w((w) => w.editor.pending()), true);
});

// --- Saves ------------------------------------------------------------------------------------------

await given('saves: save() waits for the one that runs', {}, async (t) => {
  await t.w((w) => { w.saveDelay = 500; });
  await t.type(' MINE');
  assert.equal(await t.w((w) => w.editor.pending()), true, 'pending from the first key');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.writes.length > 0);
  assert.deepEqual(await t.w((w) => w.editor.save()), []);
  assert.equal(await t.stored(), 'Start. MINE\n');
  assert.equal(await t.w((w) => w.writes.length), 1, 'the same text is not written twice');
});

await given('saves: save() names a conflict of the one that runs', { ask: true }, async (t) => {
  await t.w((w) => { w.saveDelay = 400; });
  await t.type(' MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.writes.length > 0);
  await t.w((w) => w.quietly('Theirs.\n'));
  assert.deepEqual(await t.w((w) => w.editor.save()), ['Note.md']);
});

await given('saves: typing on during a slow one is no conflict', { ask: true }, async (t) => {
  await t.w((w) => { w.saveDelay = 800; });
  await t.type(' one');
  await t.page.waitForTimeout(500);
  await t.page.keyboard.type(' two');
  await t.page.waitForTimeout(500);
  await t.page.keyboard.type(' three');
  assert.deepEqual(await t.w((w) => w.editor.save()), []);
  assert.equal(await t.stored(), 'Start. one two three\n');
  assert.equal(await t.w((w) => w.conflicts), 0);
});

// --- Files that cannot be read ----------------------------------------------------------------------

await given('unreadable: closed with its reason, never written', { files: { 'Note.md': 'Real text.\n', 'Other.md': 'Other.\n' }, unreadable: 'Note.md' }, async (t) => {
  const view = t.page.locator('main .empty');
  await view.getByText('Too large').waitFor();
  assert.equal(await t.main.count(), 0, 'no empty page to type in');
  await t.w((w) => w.editor.save());
  assert.equal(await t.w((w) => w.writes.length), 0);
  await t.w((w) => { w.readable = true; });
  await view.getByRole('button', { name: 'Try again' }).click();
  await t.has('Real text.');
  await t.type(' More.');
  assert.deepEqual(await t.w((w) => w.editor.save()), []);
  assert.equal(await t.stored(), 'Real text. More.\n');
});

await given('unreadable: trying again without success leaves the page usable', { files: { 'Note.md': 'Real text.\n' }, unreadable: 'Note.md' }, async (t) => {
  const view = t.page.locator('main .empty');
  for (let i = 0; i < 3; i++) {
    await view.getByRole('button', { name: 'Try again' }).click();
    await t.page.waitForTimeout(100);
    await view.getByText('Too large').waitFor();
  }
  await t.w((w) => { w.readable = true; });
  await view.getByRole('button', { name: 'Try again' }).click();
  await t.has('Real text.');
});

await given('unreadable: opens once it changes to something readable', { files: { 'Note.md': 'Real text.\n' }, unreadable: 'Note.md' }, async (t) => {
  await t.page.locator('main .empty').getByText('Too large').waitFor();
  await t.w((w) => { w.readable = true; w.outside('Short.\n'); });
  await t.has('Short.');
});

await given('unreadable: a loaded text stays when reading fails later', {}, async (t) => {
  await t.has('Start.');
  await t.w((w) => { w.readFail = 'share is gone'; w.outside('Theirs.\n'); w.reset(); });
  await t.page.waitForTimeout(200);
  await t.has('Start.');
});

// --- Deleted files ----------------------------------------------------------------------------------

await given('deleted: created again', {}, async (t) => {
  await t.type(' Kept.');
  await t.state.filter({ hasText: /^Saved$/ }).waitFor();
  await t.w((w) => w.editor.save());
  await t.w((w) => w.drop());
  await t.page.getByRole('button', { name: 'Create again' }).click();
  await t.has('Start. Kept.');
  assert.equal(await t.stored(), 'Start. Kept.\n');
  assert.equal(await t.w((w) => w.conflicts), 0);
  assert.equal(await t.w((w) => w.editor.pending()), false);
});

await given('deleted: its unsaved text counts as open', {}, async (t) => {
  await t.type(' MINE');
  await t.w((w) => w.drop());
  await t.page.getByRole('button', { name: 'Create again' }).waitFor();
  assert.equal(await t.w((w) => w.editor.pending()), true);
  assert.deepEqual(await t.w((w) => w.editor.save()), ['Note.md']);
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  assert.equal(await t.stored(), undefined);
  await t.page.getByRole('button', { name: 'Create again' }).click();
  await t.has('Start. MINE');
  assert.equal(await t.stored(), 'Start. MINE\n');
  assert.deepEqual(await t.w((w) => w.editor.save()), []);
});

// --- What the header says, and the conflict ---------------------------------------------------------

await given('shown: not saved stays, also in a narrow window and while trying again', {}, async (t) => {
  await t.page.setViewportSize({ width: 420, height: 700 });
  await t.w((w) => { w.fail = 'disk full'; });
  await t.type(' MINE');
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  assert.ok(await t.state.locator('.save-text').evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 12 && el.getBoundingClientRect().width > 30), 'in words, not only as a dot');
  await t.w((w) => { w.saveDelay = 600; });
  await t.page.keyboard.type(' x');
  for (let i = 0; i < 8; i++) {
    assert.match(await t.state.innerText(), /Not saved/, 'never "Saved" in between');
    await t.page.waitForTimeout(80);
  }
});

await given('conflict: load the other version, and back', {}, async (t) => {
  await t.type(' MINE');
  await t.w((w) => w.quietly('Theirs.\n'));
  const notice = t.toast.filter({ hasText: 'in the meantime' });
  await notice.waitFor();
  await t.state.filter({ hasText: 'Not saved: changed elsewhere' }).waitFor();
  assert.equal(await notice.getByRole('button', { name: 'Save mine anyway' }).count(), 1);
  await notice.getByRole('button', { name: 'Load the other version' }).click();
  await t.has('Theirs.');
  assert.equal(await t.w((w) => w.editor.pending()), false);
  await t.state.filter({ hasText: /^Saved$/ }).waitFor();
  // Undo brings the own text back, now over the version the person has seen
  await t.toast.getByRole('button', { name: 'Undo' }).click();
  await t.has('Start. MINE');
  assert.deepEqual(await t.w((w) => w.editor.save()), []);
  assert.equal(await t.stored(), 'Start. MINE\n');
});

await given('conflict: the notice waits for the answer', {}, async (t) => {
  await t.page.clock.install();
  await t.type(' MINE');
  await t.w((w) => w.quietly('Theirs.\n'));
  await t.page.clock.runFor(400);
  const notice = t.toast.filter({ hasText: 'in the meantime' });
  await notice.waitFor();
  await t.page.clock.runFor(30_000);
  await notice.getByRole('button', { name: 'Save mine anyway' }).click();
  await t.page.clock.runFor(500);
  assert.equal(await t.stored(), 'Start. MINE\n');
  await notice.waitFor({ state: 'detached' });
});

// --- Without versions (the local editor) ------------------------------------------------------------

for (const [name, before] of [['failed', 'disk full'], ['waiting', '']] as const) {
  await given(`no versions: changed outside while a save ${name === 'failed' ? 'had failed' : 'waits'}`, { noVersions: true }, async (t) => {
    if (before) await t.w((w) => { w.fail = 'disk full'; });
    await t.type(' MINE');
    if (before) await t.state.filter({ hasText: 'Not saved' }).waitFor();
    await t.w((w) => { w.fail = ''; w.outside('Theirs.\n'); });
    const notice = t.toast.filter({ hasText: 'in the meantime' });
    await notice.waitFor();
    // Neither typing on nor saving everything writes over the other text
    await t.page.keyboard.type(' more');
    await t.page.waitForTimeout(500);
    assert.deepEqual(await t.w((w) => w.editor.save()), ['Note.md']);
    assert.equal(await t.stored(), 'Theirs.\n');
    await t.has('Start. MINE more');
    await notice.getByRole('button', { name: 'Save mine anyway' }).click();
    await t.state.filter({ hasText: /^Saved$/ }).waitFor();
    assert.equal(await t.stored(), 'Start. MINE more\n');
  });
}

await given('no versions: deleted, then back with another text', { noVersions: true }, async (t) => {
  await t.type(' MINE');
  await t.w((w) => w.drop());
  await t.page.waitForTimeout(450);
  await t.w((w) => { w.back('Note.md', 'Other branch.\n'); });
  await t.toast.filter({ hasText: 'in the meantime' }).waitFor();
  assert.equal(await t.stored(), 'Other branch.\n');
  assert.equal(await t.w((w) => w.editor.pending()), true);
});

await given('no versions: a failed save is tried again as long as nobody else wrote', { noVersions: true }, async (t) => {
  await t.w((w) => { w.fail = 'disk full'; });
  await t.type(' MINE');
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  await t.w((w) => { w.fail = ''; });
  assert.deepEqual(await t.w((w) => w.editor.save()), []);
  assert.equal(await t.stored(), 'Start. MINE\n');
});

// --- Giving up, renaming, live editing --------------------------------------------------------------

await given('discard: nothing is written, also when the lock is gone', {}, async (t) => {
  await t.type(' MINE');
  await t.w((w) => w.editor.setReadOnly('Not allowed.'));
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  await t.w((w) => { w.editor.setReadOnly(null); return w.editor.unmount({ discard: true }); });
  await t.page.waitForTimeout(500);
  assert.equal(await t.stored(), 'Start.\n');
});

const rename = async (t: Tools, to: string) => {
  await t.w((w) => w.editor.run('page.rename'));
  const dialog = t.page.getByRole('dialog');
  await dialog.locator('input').first().fill(to);
  await t.page.keyboard.press('Enter');
};

await given('rename: while a slow save runs', {}, async (t) => {
  await t.w((w) => { w.saveDelay = 800; w.renameDelay = 100; });
  await t.type(' MINE');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.writes.length > 0);
  await rename(t, 'New');
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.text('New.md') !== undefined);
  await t.page.waitForTimeout(300);
  assert.equal(await t.w((w) => w.editor.pending()), false);
  assert.deepEqual(await t.w((w) => w.paths()), ['New.md']);
  assert.equal(await t.stored('New.md'), 'Start. MINE\n');
  // It still follows changes from outside
  await t.w((w) => w.outside('Theirs.\n', 'New.md'));
  await t.has('Theirs.');
});

await given('rename: the second of two steps fails, the first is taken back', { files: { 'Note.md': '# Note\n', 'Note/Sub.md': '# Sub\n', 'Links.md': '[x](Note.md)\n' }, stuck: 'Note' }, async (t) => {
  await t.has('Note');
  await rename(t, 'New');
  await t.page.getByText('in use').first().waitFor();
  assert.deepEqual(await t.w((w) => w.paths()), ['Links.md', 'Note.md', 'Note/Sub.md']);
  assert.equal(await t.stored('Links.md'), '[x](Note.md)\n');
});

await given('live: what the server has not confirmed is pending', { live: true }, async (t) => {
  await t.page.waitForFunction(() => (window as unknown as { w: World }).w.sent.some((m) => m.t === 'open'));
  await t.page.waitForTimeout(100);
  assert.equal(await t.w((w) => w.editor.pending()), false);
  await t.type(' MINE');
  assert.equal(await t.w((w) => w.editor.pending()), true);
  assert.deepEqual(await t.w((w) => w.editor.save()), ['Note.md']);
});

await given('live: a page whose save failed goes live with its text', { live: true, files: { 'Note.md': 'Start.\n', 'Other.md': 'Other.\n' } }, async (t) => {
  await t.page.waitForTimeout(200);
  await t.w((w) => { w.fail = 'offline'; });
  await t.page.evaluate(() => { location.hash = '#/Other.md'; });
  await t.has('Other.');
  // Changed while it is not open: replaced through search and replace
  await t.w((w) => w.editor.run('app.searchReplace'));
  const panel = t.page.locator('[data-region="replace"], .replace-panel, aside').last();
  await panel.locator('input').first().fill('Start');
  await panel.locator('input').nth(1).fill('Begun');
  await panel.getByRole('button', { name: /Replace/ }).last().click();
  await t.state.filter({ hasText: 'Not saved' }).waitFor();
  await t.page.evaluate(() => { location.hash = '#/Note.md'; });
  await t.has('Begun.');
  await t.page.waitForTimeout(300);
  await t.has('Begun.');
  assert.ok(!/Not saved/.test(await t.state.innerText()), 'the server gets it now');
  assert.ok(await t.w((w) => w.sent.some((m) => m.t !== 'open' && m.t !== 'cursor' && JSON.stringify(m).includes('Begun'))), 'sent as a change');
});

// --- Where the keys go after deleting ----------------------------------------------------------------

const pages = { 'Note.md': 'Start.\n', 'A.md': '# A\n', 'B.md': '# B\n', 'C.md': '# C\n' };
await given('delete: "Cancel" has the focus, the button is one Tab away', { files: pages }, async (t) => {
  const row = (k: string) => t.page.locator(`[role="treeitem"][data-key="${k}"]`);
  const dialog = t.page.getByRole('dialog');
  await row('A.md').focus();
  await t.page.keyboard.press('Delete');
  await dialog.waitFor();
  await t.page.waitForFunction(() => document.activeElement?.textContent === 'Cancel');
  await t.page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await t.w((w) => w.paths())).length, 4);
  // Two entries, by keyboard alone; the focus stays in the tree
  await t.page.waitForFunction(() => (document.activeElement as HTMLElement).dataset.key === 'A.md');
  await t.page.keyboard.press('Shift+ArrowDown');
  await t.page.keyboard.press('Delete');
  await dialog.waitFor();
  await t.page.waitForFunction(() => document.activeElement?.textContent === 'Cancel');
  await t.page.keyboard.press('Tab');
  await t.page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' });
  await t.page.waitForFunction(() => document.activeElement?.closest('[role="treeitem"]') !== null && !document.querySelector('[data-key="B.md"]'));
  assert.deepEqual(await t.w((w) => w.paths()), ['C.md', 'Note.md']);
});
for (const wait of [0, 200, 500]) {
  await given(`delete: a click into the text ${wait} ms later keeps the focus there`, { files: pages }, async (t) => {
    const dialog = t.page.getByRole('dialog');
    await t.page.locator('[role="treeitem"][data-key="A.md"]').focus();
    await t.page.keyboard.press('Delete');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await dialog.waitFor({ state: 'detached' });
    await t.page.waitForTimeout(wait);
    await t.main.locator('.cm-line').first().click();
    await t.page.keyboard.press('Home');
    for (let i = 0; i < 3; i++) {
      await t.page.keyboard.press('Delete');
      await t.page.keyboard.press('Enter');
      await t.page.waitForTimeout(150);
      assert.ok(await t.page.evaluate(() => !!document.activeElement?.closest('main .cm-content')), 'the focus is in the text');
    }
    assert.deepEqual(await t.w((w) => w.paths()), ['B.md', 'C.md', 'Note.md']);
  });
}

// --- Markdown under another ending ------------------------------------------------------------------

for (const name of ['Note.markdown', 'Note.mdown', 'Note.MKD']) {
  await given(`endings: ${name} in a folder`, { files: { [name]: '# Title\n\n**Bold** text\n', 'Other.md': `[there](${name}#title)\n` }, open: name }, async (t) => {
    await t.has('Bold');
    await t.page.locator('.side').getByText('Title', { exact: true }).waitFor();
    await t.main.getByText('text', { exact: false }).first().click();
    await t.page.keyboard.press('End');
    await t.page.keyboard.type(' more');
    assert.deepEqual(await t.w((w) => w.editor.save()), []);
    assert.equal(await t.stored(name), '# Title\n\n**Bold** text more\n');
    assert.equal(await t.page.locator('.side .broken').count(), 0, 'the link to its heading is fine');
  });
}

// --- Web panels -------------------------------------------------------------------------------------

const panel = `# P\n\n<web-panel src="${elsewhere}/panel" title="Board"></web-panel>\n\nend\n`;
await given('panels: only after a click', { files: { 'Note.md': panel }, external: 'ask' }, async (t) => {
  await t.page.getByText('The server there only learns of it').waitFor();
  await t.page.waitForTimeout(300);
  assert.equal(panelHits, 0);
  await t.page.getByRole('button', { name: 'Load', exact: true }).click();
  await t.page.frameLocator('iframe').getByText('From elsewhere').waitFor();
  assert.equal(panelHits, 1);
});
await given('panels: right away without the option', { files: { 'Note.md': panel } }, async (t) => {
  await t.page.frameLocator('iframe').getByText('From elsewhere').waitFor();
});


// --- Content from other servers ---------------------------------------------------------------------

const x = `${elsewhere}/leak`;
const outside = {
  'Note.md': `# N\n\n![Logo](${x}/md)\n\n<div><img src="${x}/html" alt="Photo"></div>\n\n<div><picture><source srcset="${x}/set 2x"><img src="${x}/pic"></picture></div>\n\n`
    + `<div style="background: u\\72l(${x}/attr)">a</div>\n\n<div><style>@import "${x}/import"; p { --a: "${x}/var"; background-image: image-set(var(--a) 1x), url( ${x}/style ); }</style><p>b</p></div>\n\n`
    + `<div><video poster="${x}/poster" src="${x}/video"></video><svg width="9" height="9"><image href="${x}/svg" width="9" height="9"/></svg></div>\n\n<span style="background:url('${x}/inline')">inline</span>\n\n<iframe src="${x}/frame"></iframe>\n\n`
    + `<div style='background-image: image-set("${x}/imageset" 1x)'>c</div>\n\nin <span style='background: image-set("${x}/inlineset" 1x)'>s</span> t\n\n<div style='--x: f(a ")" ); background: url(${x}/bracket)'>d</div>\n\n`
    + `<div><style>p, div { --x: f(a ")" ); background: url(${x}/bracket-style) }</style><a-b style="display: block; background: url(${x}/custom)">e</a-b></div>\n\n<x-y style="display: block; background: url(${x}/custom-block)">\nf\n</x-y>\n\nend\n`,
  'theme.css': `@import url(${x}/theme-import);\n:root { --doc-primary: rgb(1, 2, 3); --ui-text: transparent; }\n@media (min-width: 1px) { :root { --doc-success: rgb(4, 5, 6); } }\n`
    + `.lock-bar { display: none !important; }\n[title*="Note"] { background: url(${x}/theme) !important; --doc-x: \\75 rl("${x}/theme-var"); }\n.sd-status.s-mine { color: rgb(7, 8, 9); position: fixed; }\n`
    + `:root { --doc-x: f(a ")" ); --doc-bg: url(${x}/theme-bg) }\n@font-face { font-family: Barlow; --y: f(a ")" ); src: url(${x}/theme-font) }\n`,
};
await given('elsewhere: opening tells no other server', { files: outside, external: 'ask' }, async (t) => {
  await t.has('end');
  await t.w((w) => w.editor.setReadOnly('Locked for a reason.'));
  await t.page.waitForTimeout(500);
  assert.deepEqual(leaks, []);
  await t.page.locator('.lock-bar').getByText('Locked for a reason.').waitFor();
  const theme = await t.page.evaluate(() => { const s = getComputedStyle(document.documentElement); return [s.getPropertyValue('--doc-primary'), s.getPropertyValue('--doc-success'), s.getPropertyValue('--ui-text'), document.getElementById('sd-doc-theme')!.textContent]; });
  assert.deepEqual(theme.slice(0, 2), ['rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
  assert.notEqual(theme[2], 'transparent');
  assert.match(theme[3]!, /s-mine \{ color: rgb\(7, 8, 9\); \}/);
  // One click allows that server, for everything of it
  await t.page.getByRole('button', { name: /Load “Photo” from 127\.0\.0\.1/ }).first().click();
  await t.page.locator('img[alt="Photo"]').first().waitFor();
  await t.page.waitForTimeout(300);
  assert.ok(leaks.includes('/leak/html'));
});
await given('elsewhere: shown right away without the option', { files: outside }, async (t) => {
  await t.has('end');
  await t.page.waitForTimeout(500);
  for (const p of ['html', 'style', 'theme', 'theme-import']) assert.ok(leaks.includes(`/leak/${p}`), p);
});

await browser.close();
server.close();
if (failed.length) { console.log(`libTextLoss: ${failed.length} failed: ${failed.join(' | ')}`); process.exit(1); }
console.log('libTextLoss: ok');
