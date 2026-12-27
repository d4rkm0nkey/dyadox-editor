// Library build (src/lib.ts): a foreign page loads dist-lib/dyadox-editor.js and mounts the whole editor with its own
// backend, here one in the page's memory. The page shows and saves its files, a change by someone else ends in a
// conflict instead of being overwritten, a command of the page runs from the palette, the page's frame (rail, header and
// footer of the sidebar) and its search hits appear in the editor, and mounting again with other files shows only those. The page's own frame keeps its path; the editor uses the hash.
// Mounted read only, the reason shows and nothing is written; a web panel shows only the origins the page allows.
// With an assistant of the page the AI panel uses its model, finds pages of its other documentation and links them; without one there is no AI button.
// Its actions stand in the menu of the open file and work on selected entries of the tree; it can show a side panel.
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
                b: new Map([['README.md', { text: '# Other B\\n', version: 'v1' }]]),
                c: new Map([['README.md', { text: '# Locked C\\n\\nText.\\n\\n<web-panel src="https://allowed.example.com/d/1" title="Allowed"></web-panel>\\n\\n<web-panel src="https://other.example.org/x"></web-panel>\\n', version: 'v1' }], ['Page.md', { text: '# Page\\n', version: 'v1' }], ['AGENTS.md', { text: '# Rules\\n', version: 'v1' }]]),
                e: new Map(['README.md', 'A.md', 'A/One.md', 'B.md', 'C.md', 'D.md'].map((p) => [p, { text: '# ' + p + '\\n', version: 'v1' }])),
                f: new Map([['components/flow.plugin.yaml', { text: 'name: flow\\ntitle: Flow\\nicon: flow\\ndescription: Steps\\ntemplate: |\\n  A -> B\\n', version: 'v1' }], ['README.md', { text: '# Flow F\\n\\n## Steps\\n\\nText.\\n\\n<flow title="Returns">\\n  A -> B\\n</flow>\\n', version: 'v1' }]]),
                d: new Map([['README.md', { text: '# Visual D\\n\\nText.\\n', version: 'v1' }]]) };
let n = 1;
window.ran = [];
window.opened = [];
window.missing = [];
window.writes = [];
window.applied = [];
const memory = (set) => {
  const m = files[set];
  return {
    fileUrl: (p) => '/blob/' + p,
    listFiles: async () => ({ root: set, files: [...[...new Set([...m.keys()].filter((p) => p.includes('/')).map((p) => p.slice(0, p.lastIndexOf('/'))))].map((p) => ({ path: p, type: 'dir' })), ...[...m.keys()].map((p) => ({ path: p, type: 'file' }))] }),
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
    async apply(changes) {
      window.applied.push(changes);
      for (const c of changes) {
        const at = c.op === 'rename' ? c.from : c.path;
        for (const p of [...m.keys()].filter((k) => k === at || k.startsWith(at + '/'))) {
          if (c.op === 'rename') m.set(c.to + p.slice(at.length), m.get(p));
          if (c.op !== 'write') m.delete(p);
        }
        if (c.op === 'write') m.set(c.path, { text: c.text, version: 'v' + ++n });
      }
      return { versions: {} };
    },
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [] }), save: async () => {} },
  };
};
files.s = new Map([['Note.md', { version: 'v1', text: [
  '# Note', '', 'A [link](Other.md) and an ![image](img/x.png)', '', '![View](Note/plan.viz)', '',
  '<flow>', '  One -> Two', '</flow>', '', '<page-list from="."></page-list>', '', 'End.', ''].join('\\n') }]]);
files.n = new Map([...files.s, ['Other.md', { text: '# Other\\n', version: 'v1' }],
  ['Note/plan.viz', { text: '<button>Push</button>\\n<script>window.ranScript = true<\\/script>\\n', version: 'v1' }]]);
window.files = files;
// An assistant of the page: scripted answers as a stream, one other documentation
window.asked = [];
window.answers = [];
window.resets = 0;
const sse = (...deltas) => new Response(deltas.map((d) => 'data: ' + JSON.stringify(d.error ? d : { choices: [{ delta: d }] }) + '\\n\\n').join('') + 'data: [DONE]\\n\\n', { headers: { 'content-type': 'text/event-stream' } });
window.assistant = (space, status = { available: true, label: 'Model of the page', note: '3 of 200' }) => ({
  space,
  status: async () => status,
  chat: (body, signal) => {
    window.asked.push(JSON.parse(JSON.stringify(body)));
    const next = window.answers.shift();
    if (next === 'hang') return new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('', 'AbortError'))));
    return Promise.resolve(sse(...next));
  },
  search: async (q) => [{ path: 'space:other/Post.md', title: 'Post', heading: 'Labels', text: 'About ' + q }],
  read: async (p) => (p === 'space:other/Post.md' ? '# Post\\n\\n## Labels\\n\\nIn the portal.\\n' : null),
  errorText: (e) => 'Page says: ' + e.code,
  reset: () => { window.resets++; },
});
const lib = await import('/editor/dyadox-editor.js');
window.api = lib.EDITOR_API;
const part = (id, text) => { const el = document.createElement('div'); el.id = id; el.textContent = text; return el; };
window.mount = async (set, extra = {}) => {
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
    ...extra,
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
  await page.addInitScript('globalThis.__name = (f) => f'); // tsx names the functions inside evaluate with it
  await page.goto(`${origin}/space/a`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  assert.equal(await page.evaluate(() => (window as unknown as { api: number }).api), 10, 'interface version');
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

  // Read only with a reason: the page opens in the read view, typing changes nothing, nothing is written
  type W = { mount(s: string, extra?: object): Promise<void>; writes: unknown[]; editor: { setReadOnly(r: string | null): void; run(c: string): boolean } };
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as unknown as W).mount('c', { readOnly: 'The space comes from a repo.', frameSources: ['https://allowed.example.com'] }));
  const bar = page.locator('#host .lock-bar');
  await bar.waitFor();
  assert.equal(await bar.innerText(), 'Read only: The space comes from a repo.');
  const writesBefore = await page.evaluate(() => (window as unknown as W).writes.length);
  await page.locator('main .cm-content').click();
  await page.keyboard.type('xyz');
  assert.equal(await page.evaluate(() => (window as unknown as W).editor.run('page.newSub')), false, 'no new page while read only');
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => (window as unknown as W).writes.length), writesBefore, 'nothing written');
  assert.ok(!(await page.locator('main').innerText()).includes('xyz'), 'typing changes nothing');
  // The tree offers nothing that writes: no "+", and the menu of a page only prints
  const tree = page.getByRole('tree');
  assert.equal(await tree.locator('.sec-actions, .add, .shipped').count(), 0, 'no buttons that create something');
  assert.equal(await tree.locator('.row').count(), 1, 'without the rules for AI tools (AGENTS.md)');
  await tree.locator('.row').first().click({ button: 'right' });
  assert.equal(await page.locator('.menu [role=menuitem]').count(), 1, 'one entry in the menu: as PDF');
  await page.keyboard.press('Escape');

  // Web panels: the allowed origin in a sandboxed frame, another one as a note with a link
  const panels = page.locator('main sd-web-panel');
  await panels.nth(1).locator('.wp-note').waitFor();
  const frame = panels.nth(0).locator('iframe');
  assert.equal(await frame.getAttribute('src'), 'https://allowed.example.com/d/1');
  assert.match((await frame.getAttribute('sandbox'))!, /allow-scripts/);
  assert.equal(await frame.getAttribute('referrerpolicy'), 'no-referrer');
  assert.match(await panels.nth(1).locator('.wp-note').innerText(), /https:\/\/other\.example\.org is not among the sources/);

  // Writable again (setReadOnly(null)): the bar goes
  await page.evaluate(() => (window as unknown as W).editor.setReadOnly(null));
  await bar.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => (window as unknown as W).editor.run('md.mode.edit')), true);
  assert.equal(await tree.locator('.sec-actions').count(), 1, 'the buttons are back');
  assert.equal(await tree.locator('.row[data-key="AGENTS.md"]').count(), 1, 'and AGENTS.md, for those who write');

  // The page's default writing mode (writingDefault): visual, with its toolbar; the editor asks no question itself
  await page.evaluate(() => (window as unknown as W).mount('d', { writingDefault: 'visual' }));
  await page.locator('main .cm-content').first().waitFor();
  await page.locator('main .fmt').first().waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0, 'no question inside the page');

  // The page's question how to write: not at mounting or by moving, but once at the first pause in typing; the answer applies
  // at once and typing goes on where it was. The page applies the color scheme, and the language is not offered.
  type Q = W & { asks: number; answer?(w: string | null): void; schemes: string[]; sheets: number; editor: { run(c: string): boolean } };
  await page.evaluate(() => {
    const w = window as unknown as Q;
    Object.assign(w, { asks: 0, schemes: [], sheets: 0 });
    return w.mount('d', {
      writingDefault: 'visual',
      askWriting: () => { w.asks++; return new Promise((r) => { w.answer = r; }); },
      colorScheme: { apply: (t: string) => w.schemes.push(t), follow: () => { w.sheets++; } },
    });
  });
  const visualText = page.locator('main .cm-content').first();
  await page.locator('main .fmt').first().waitFor();
  await visualText.click();
  await page.keyboard.press('Control+End');
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => (window as unknown as Q).asks), 0, 'reading does not ask');
  await page.keyboard.type('One two', { delay: 60 });
  assert.equal(await page.evaluate(() => (window as unknown as Q).asks), 0, 'nor in the middle of typing');
  await page.waitForFunction(() => (window as unknown as Q).asks === 1);
  await page.evaluate(() => (window as unknown as Q).answer!('markdown'));
  await page.locator('main .fmt').first().waitFor({ state: 'detached' });
  await page.keyboard.type(' three');
  await page.waitForTimeout(900);
  assert.ok((await visualText.innerText()).includes('One two three'), 'typing goes on at the cursor');
  assert.equal(await page.evaluate(() => (window as unknown as Q).asks), 1, 'asked once');
  assert.deepEqual(await page.evaluate(() => (window as unknown as Q).schemes), ['auto']);
  assert.equal(await page.evaluate(() => (window as unknown as Q).editor.run('settings.theme.dark')), true);
  assert.deepEqual(await page.evaluate(() => (window as unknown as Q).schemes), ['auto', 'dark'], 'the page hears of the choice');
  assert.equal(await page.evaluate(() => document.documentElement.style.colorScheme), '', 'and applies it alone');
  assert.equal(await page.evaluate(() => (window as unknown as Q).editor.run('settings.language.en')), false, 'the page decides the language');
  await page.evaluate(() => (window as unknown as Q).editor.run('app.settings'));
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByText('Color scheme', { exact: true }).waitFor();
  assert.equal(await settings.getByText('Deutsch').count(), 1, 'only the language of the documentation');
  assert.equal(await settings.locator('footer').innerText(), 'Changes apply right away.', 'no file is named where there is none');
  await page.keyboard.press('Escape');

  // Actions of the page for the open file: at the top of its "…" menu, a mark shows as a dot on the button
  type X = { mount(s: string, extra?: object): Promise<void>; ran: unknown[]; applied: unknown[][]; editor: { setActions(a: object): void; setPanel(p: object | null): void; run(c: string): boolean } };
  await page.evaluate(() => {
    const w = window as unknown as X;
    w.ran.length = 0;
    return w.mount('e', {
      deleteHint: 'The trash keeps it.',
      actions: { page: [{ id: 'versions', title: 'Versions', run: (p: string) => w.ran.push(['versions', p]) }], tree: [{ id: 'away', title: 'Move away', run: (list: unknown) => w.ran.push(list) }] },
    });
  });
  const more = page.locator('main .more-wrap > .icon-btn');
  await more.waitFor();
  assert.equal(await page.locator('main .has-mark').count(), 0);
  await more.click();
  await page.getByRole('menuitem', { name: 'Versions' }).click();
  assert.deepEqual(await page.evaluate(() => (window as unknown as X).ran), [['versions', 'README.md']]);
  await page.evaluate(() => (window as unknown as X).editor.setActions({ page: [{ id: 'versions', title: 'Two reports', mark: true, run() {} }], tree: [{ id: 'away', title: 'Move away', run: (list: unknown) => (window as unknown as X).ran.push(list) }] }));
  await page.locator('main .has-mark').waitFor();
  assert.equal(await more.getAttribute('title'), 'Page actions: Two reports');

  // A side panel of the page; one of the editor's own takes its place, and the page hears of it
  await page.evaluate(() => {
    const w = window as unknown as X, el = document.createElement('p');
    el.textContent = 'Context of the page';
    w.editor.setPanel({ title: 'Context', el, onClose: () => w.ran.push('closed') });
  });
  const panel = page.getByRole('complementary', { name: 'Context' });
  await panel.getByText('Context of the page').waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => (window as unknown as X).ran.at(-1)), 'closed');
  await page.evaluate(() => (window as unknown as X).editor.setPanel({ title: 'Context', el: document.createElement('p') }));
  await panel.waitFor();
  await page.evaluate(() => (window as unknown as X).editor.run('app.searchReplace'));
  await panel.waitFor({ state: 'detached' });
  await page.locator('.srp').waitFor();
  await page.keyboard.press('Escape');

  // Several entries of the tree: Mod and Shift with a click, then plain clicks; Esc ends it, nothing was opened
  const row = (key: string) => page.locator(`[role="treeitem"][data-key="${key}"]`);
  const selbar = page.locator('.selbar');
  const hash = page.url();
  await row('A.md').click({ modifiers: ['ControlOrMeta'] });
  assert.match(await selbar.innerText(), /1 selected/);
  await row('C.md').click({ modifiers: ['Shift'] });
  assert.match(await selbar.innerText(), /3 selected/);
  assert.equal(await row('B.md').getAttribute('aria-checked'), 'true');
  await row('B.md').click();
  assert.match(await selbar.innerText(), /2 selected/);
  assert.equal(page.url(), hash, 'selecting opens nothing');
  await selbar.getByRole('button', { name: 'Move away' }).click();
  assert.deepEqual(await page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as X).ran.at(-1)))), [{ name: 'A', file: 'A.md', dir: 'A' }, { name: 'C', file: 'C.md' }]);
  await row('A.md').focus();
  await page.keyboard.press('Escape');
  await selbar.waitFor({ state: 'detached' });

  // By keyboard, and all of it deleted in one call; a page inside a chosen one goes along and does not count twice
  await row('B.md').focus();
  await page.keyboard.press('Shift+ArrowDown');
  assert.match(await selbar.innerText(), /2 selected/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  assert.match(await selbar.innerText(), /1 selected/);
  await page.keyboard.press('Escape');
  await row('A.md').locator('.chev').click();
  await row('A/One.md').click({ modifiers: ['ControlOrMeta'] });
  await row('A.md').click();
  assert.match(await selbar.innerText(), /1 selected/);
  await row('B.md').click();
  await page.keyboard.press('Delete');
  const ask = page.getByRole('dialog');
  assert.match(await ask.innerText(), /Delete 2 entries\?[\s\S]*3 files\. The trash keeps it\./);
  await ask.getByRole('button', { name: 'Delete' }).click();
  await row('B.md').waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => (window as unknown as X).applied.at(-1)), ['A.md', 'A', 'B.md'].map((path) => ({ op: 'remove', path })));
  await selbar.waitFor({ state: 'detached' });

  // Moved together in one step
  await row('C.md').click({ modifiers: ['ControlOrMeta'] });
  await selbar.getByRole('button', { name: 'Move …' }).click();
  await page.getByRole('option', { name: /^D/ }).click();
  await page.waitForFunction(() => (window as unknown as { files: { e: Map<string, unknown> } }).files.e.has('D/C.md'));

  // Read only: nothing to select
  await page.evaluate(() => (window as unknown as { editor: { setReadOnly(r: string | null): void } }).editor.setReadOnly('Locked.'));
  await row('D.md').click({ modifiers: ['ControlOrMeta'] });
  assert.equal(await selbar.count(), 0);

  // One file without its folder (core/single.ts): no tree, neighbours are not called broken, saving works
  type S = X & { files: Record<string, Map<string, { text: string }>>; folder: number; ranScript?: boolean; writes: { p: string }[]; mount(set: string, extra?: object): Promise<void>; editor: { run(id: string): boolean } };
  const noteText = () => page.evaluate(() => (window as unknown as S).files.s.get('Note.md')!.text);
  await page.evaluate(async () => {
    const w = window as unknown as S;
    w.folder = 0;
    w.writes.length = 0;
    location.hash = '#/D.md'; // an address of the files before: leads to the only file
    await w.mount('s', { frame: undefined, search: undefined, scripts: 'never', single: { path: 'Note.md', openFolder: () => { w.folder++; } } });
  });
  await content.getByText('End.').waitFor();
  assert.equal(await page.locator('#sd-side').count(), 0, 'no tree');
  assert.equal(await page.locator('.menu-btn').count(), 0);
  assert.equal(await page.locator('.cm-broken-link').count(), 0, 'nobody knows whether the target exists');
  await page.getByText('Note/plan.viz is in the folder of this file').waitFor();
  await page.getByText('The page list needs the folder').waitFor();
  for (const id of ['page.newSub', 'tree.newPage', 'app.searchReplace', 'app.toggleTree', 'app.trust', 'ai.toggleChat', 'page.rename']) {
    assert.equal(await page.evaluate((c) => (window as unknown as S).editor.run(c), id), false, `${id} is not offered`);
  }
  await content.getByText('End.').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Saved.');
  await page.waitForFunction(() => (window as unknown as S).files.s.get('Note.md')!.text.includes('End. Saved.'));

  // What needs a second file is refused before anything changes; the button asks for the folder
  const needs = page.locator('.toasts .toast').filter({ hasText: 'needs the folder' });
  const refused = async () => {
    await needs.waitFor();
    await needs.getByRole('button', { name: 'Open folder …' }).click();
    await needs.waitFor({ state: 'detached' });
  };
  const beforeDrag = await noteText();
  await page.evaluate(() => (window as unknown as S).editor.run('md.insertFile'));
  await refused();

  // Moving an element in the diagram editor: positions need layout.json next to the page
  await page.evaluate(() => { const w = window as unknown as S; dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Note.md', start: w.files.s.get('Note.md')!.text.indexOf('<flow>') } })); });
  const big = page.locator('[data-scope="editor.graph"] .sd-node[data-id="One"]').first();
  await big.waitFor();
  await page.waitForTimeout(500);
  const from = (await big.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 80, from.y + from.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  await refused();
  await page.waitForTimeout(500);
  const there = (await big.boundingBox())!;
  assert.ok(Math.abs(there.x - from.x) < 3 && Math.abs(there.y - from.y) < 3, 'the element goes back in the editor');
  assert.equal(await noteText(), beforeDrag, 'no id written for a position that cannot be kept');
  assert.equal(await page.evaluate(() => (window as unknown as S).folder), 2);
  await page.evaluate(() => { location.hash = '#/Else.md'; });
  await content.getByText('End. Saved.').waitFor();
  assert.deepEqual([...new Set(await page.evaluate(() => (window as unknown as S).writes.map((w) => w.p)))], ['Note.md'], 'no other file written');

  // Following a link and narrow windows
  await content.getByText('link', { exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await refused();
  await page.setViewportSize({ width: 500, height: 800 });
  assert.equal(await page.locator('#sd-side, .menu-btn').count(), 0);
  await page.setViewportSize({ width: 1280, height: 720 });

  // With the folder: mounted again as usual, the tree is back
  await page.evaluate(() => (window as unknown as S).mount('n', { frame: undefined, search: undefined }));
  await page.locator('#sd-side').getByText('Other').waitFor();
  assert.equal(await page.evaluate(() => (window as unknown as S).editor.run('app.toggleTree')), true);
  await page.evaluate(() => (window as unknown as S).editor.run('app.toggleTree'));
  await page.locator('.sd-trust button').waitFor();
  assert.equal(await page.evaluate(() => (window as unknown as S).ranScript), undefined, 'scripts did not run');
  await page.evaluate(() => (window as unknown as S).mount('n', { frame: undefined, search: undefined, scripts: 'never' }));
  await page.getByText(/This page contains a script\. Scripts do not run here/).waitFor();
  assert.equal(await page.locator('.sd-trust button').count(), 0, 'no way to trust');
  assert.equal(await page.evaluate(() => (window as unknown as S).editor.run('app.trust')), false);

  // A folder without components/: its diagrams have no type, unless the page asks for the shipped ones
  await page.getByText('Type <flow> is missing').waitFor();
  await page.evaluate(() => (window as unknown as S).mount('n', { frame: undefined, search: undefined, shippedTypes: true }));
  await page.locator('.sd-node[data-id="One"]').first().waitFor();
  await page.evaluate(() => (window as unknown as S).mount('n', { frame: undefined, search: undefined }));
  await page.getByText('Type <flow> is missing').waitFor();
  // Straight from the file to its folder: the shipped types apply before and after
  await page.evaluate(async () => {
    const w = window as unknown as S;
    await w.mount('s', { frame: undefined, search: undefined, single: { path: 'Note.md' } });
    await w.mount('n', { frame: undefined, search: undefined, shippedTypes: true });
  });
  await page.locator('#sd-side').getByText('Other').waitFor();
  await page.locator('.sd-node[data-id="One"]').first().waitFor();
  // Without an assistant of the page and without an AI service there is no AI button
  assert.equal(await page.getByRole('button', { name: 'AI assistant' }).count(), 0);
  assert.equal(await page.evaluate(() => (window as unknown as { editor: { run(c: string): boolean } }).editor.run('ai.toggleChat')), false);

  // The page's assistant: model, search over the other documentation, links into it, state that goes back unchanged
  type A = { asked: { messages: { role: string; content: string; dyadox_state?: string }[]; tools: { function: { name: string } }[] }[]; answers: unknown[]; resets: number;
    assistant(s: string, st?: unknown): unknown; mount(s: string, o?: unknown): Promise<void>; files: Record<string, Map<string, { text: string }>> };
  const call = (id: string, name: string, args: object) => ({ index: Number(id), id: 'c' + id, function: { name, arguments: JSON.stringify(args) } });
  await page.evaluate(() => { const w = window as unknown as A; location.hash = '#/README.md'; return w.mount('f', { assistant: w.assistant('f') }); });
  await page.getByRole('button', { name: 'AI assistant' }).click();
  const chat = page.locator('[data-region=chat]');
  await chat.getByText('Model of the page').waitFor();
  assert.ok((await chat.innerText()).includes('3 of 200'));
  assert.equal(await chat.locator('input').count(), 0, 'no form for a connection');
  await page.evaluate((calls) => { (window as unknown as A).answers.push([{ content: 'Let me look.' }, { tool_calls: calls }, { dyadox_state: 'keep' }],
    [{ content: 'See [Post](space:other/Post.md), [Flow](README.md) and [Nothing](Nope.md).' }]); },
  [call('0', 'search_pages', { query: 'labels' }), call('1', 'read_section', { path: 'space:other/Post.md', section: 'Labels' }), call('2', 'insert_text', { path: 'space:other/Post.md', text: 'x' })]);
  await chat.locator('textarea').fill('Where are the labels?');
  await page.keyboard.press('Enter');
  await chat.locator('.answer a').first().waitFor();
  assert.equal(await chat.locator('.answer a').first().getAttribute('href'), 'space:other/Post.md');
  assert.equal(await chat.locator('.answer a').nth(1).getAttribute('data-sd-link'), 'README.md');
  assert.equal(await chat.locator('.answer a.broken').count(), 1);
  const asked = await page.evaluate(() => (window as unknown as A).asked);
  assert.equal(asked[1].messages.find((m) => m.role === 'assistant')!.dyadox_state, 'keep');
  const results = asked[1].messages.filter((m) => m.role === 'tool').map((m) => m.content);
  assert.ok(results[0].includes('space:other/Post.md'), results[0]);
  assert.ok(results[1].includes('In the portal.'), results[1]);
  assert.ok(results[2].startsWith('Error: '), 'nothing is written into another documentation');

  // "Explain" at a diagram asks with its source
  await page.evaluate(() => { (window as unknown as A).answers.push([{ content: 'A comes before B.' }]); });
  const explain = page.locator('main .sd-explain').first();
  await page.locator('main .cm-lp-block').hover();
  await explain.waitFor();
  assert.equal(await explain.evaluate((b) => new Promise((r) => setTimeout(() => r(getComputedStyle(b).opacity), 300))), '1', 'shows under the pointer');
  await explain.click();
  await chat.getByText('A comes before B.').waitFor();
  assert.ok((await chat.locator('.bubble').last().innerText()).includes('Returns'));
  assert.ok((await page.evaluate(() => (window as unknown as A).asked[2].messages.at(-1)!.content)).includes('A -> B'));

  // A suggestion waits for its files; an answer under way stops when they go, and its links lead back
  await page.evaluate((c) => { (window as unknown as A).answers.push([{ tool_calls: [c] }], [{ content: 'Done.' }], 'hang'); }, call('0', 'insert_text', { path: 'README.md', text: 'More.' }));
  await chat.locator('textarea').fill('Add a line');
  await page.keyboard.press('Enter');
  await chat.locator('.prop').waitFor();
  await chat.locator('textarea').fill('And now?');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as unknown as A).answers.length === 0);
  await page.evaluate(() => { const w = window as unknown as A; return w.mount('b', { assistant: w.assistant('b'), readOnly: 'Not yours.' }); });
  await page.getByRole('button', { name: 'AI assistant' }).click();
  await chat.getByText('Stopped.').waitFor();
  assert.equal(await chat.locator('.prop').count(), 0);
  assert.equal(await chat.locator('.answer a').nth(1).getAttribute('href'), 'space:f/README.md');
  assert.ok(!(await page.evaluate(() => (window as unknown as A).files.f.get('README.md')!.text)).includes('More.'));
  // Read only: no tools that write; an error in the stream in the words of the page
  await page.evaluate(() => { (window as unknown as A).answers.push([{ content: 'Half' }, { error: { message: 'x', code: 'E1' } }]); });
  await chat.locator('textarea').fill('Why?');
  await page.keyboard.press('Enter');
  await chat.getByText('Page says: E1').waitFor();
  const names = await page.evaluate(() => (window as unknown as A).asked.at(-1)!.tools.map((x) => x.function.name));
  assert.deepEqual(names, ['list_pages', 'search_pages', 'get_outline', 'read_section', 'read_lines']);
  await chat.getByTitle('Clear conversation').click();
  assert.equal(await page.evaluate(() => (window as unknown as A).resets), 1);

  // Also with a single file; for files without an assistant neither the panel nor its settings are there
  type E = { editor: { run(c: string): boolean; setReadOnly(r: string | null, a?: null, fileOnly?: boolean): void } };
  const aiSettings = async () => {
    await page.evaluate(() => (window as unknown as E).editor.run('app.settings'));
    await page.locator('#sd-set-appearance, .st section').first().waitFor();
    const n = await page.locator('.st section h3').filter({ hasText: /assistant/i }).count();
    await page.keyboard.press('Escape');
    await page.locator('.st').waitFor({ state: 'detached' });
    return n;
  };
  await page.evaluate(() => { const w = window as unknown as A; return w.mount('s', { assistant: w.assistant('s'), single: { path: 'Note.md' } }); });
  await page.getByRole('button', { name: 'AI assistant' }).click();
  await chat.getByText('Model of the page').waitFor();
  assert.equal(await aiSettings(), 1);
  await page.evaluate(() => (window as unknown as A).mount('s', { single: { path: 'Note.md' } }));
  await page.locator('main .cm-content').getByText('End.').waitFor();
  assert.equal(await chat.count(), 0);
  assert.equal(await page.locator('.with-chat').count(), 0);
  assert.equal(await aiSettings(), 0);

  // Only the open file is locked: the tree keeps the rules for AI tools, which it leaves out where nobody can write
  await page.evaluate(() => (window as unknown as A).mount('c', { frame: undefined }));
  await page.evaluate(() => { location.hash = '#/README.md'; });
  await page.getByText('Locked C').first().waitFor();
  const guide = page.locator('#sd-side .row[data-key="AGENTS.md"]');
  await guide.waitFor();
  await page.evaluate(() => (window as unknown as E).editor.setReadOnly('Mixed line endings.', null, true));
  await page.getByText('Mixed line endings.').waitFor();
  assert.equal(await guide.count(), 1);
  await page.evaluate(() => (window as unknown as E).editor.setReadOnly('Not yours.'));
  await guide.waitFor({ state: 'detached' });

  // Not available, with a reason: the panel says it. Without one: no trace of it
  await page.evaluate(() => { const w = window as unknown as A; return w.mount('f', { assistant: w.assistant('f', { available: false, reason: 'AI is off here.' }) }); });
  await page.getByRole('button', { name: 'AI assistant' }).click();
  await chat.getByText('AI is off here.').waitFor();
  assert.equal(await chat.locator('textarea').count(), 0);
  await page.evaluate(() => { const w = window as unknown as A; return w.mount('f', { assistant: w.assistant('f') }); });
  await page.getByRole('button', { name: 'AI assistant' }).click();
  await chat.locator('.prop').waitFor();
  await page.evaluate(() => { const w = window as unknown as A; return w.mount('f', { assistant: w.assistant('f', { available: false }) }); });
  await page.locator('main .cm-content, main .doc').first().waitFor();
  assert.equal(await chat.count(), 0);
  assert.equal(await page.getByRole('button', { name: 'AI assistant' }).count(), 0);

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
console.log('lib: ok');
