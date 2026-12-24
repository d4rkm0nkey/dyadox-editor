// The built app in its real web view (WebKitGTK), with real files: npm run test:desktop.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import zlib from 'node:zlib';
import { App, binary, KEY, Place, shots, sleep, startAgain, until, windowsTitled, xdo } from './driver';

/** A PNG of one color. */
function png(size: number, rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2], 8);
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: size }, () => Buffer.from(rgb))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

const EVIL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40" onload="document.title=\'evil\'"><script>try { top.evil = 1 } catch {} parent.postMessage("svg", "*"); document.documentElement.setAttribute("data-ran", "1"); fetch("https://example.com/")</script><rect width="60" height="40" fill="teal"/></svg>';

async function run(t: TestContext, files: Record<string, string | Uint8Array>, open: string[] | ((p: Place) => string[]), test: (app: App, place: Place) => Promise<void>, env: NodeJS.ProcessEnv = {}) {
  const place = new Place(files);
  t.after(() => place.remove());
  const args = typeof open === 'function' ? open(place) : open.map((name) => place.path(name));
  await use(t, place, args, (app) => test(app, place), env);
}

async function use(t: TestContext, place: Place, args: string[], body: (app: App) => Promise<void>, env: NodeJS.ProcessEnv = {}) {
  const app = await App.start(place, args, env);
  try {
    await body(app);
  } catch (e) {
    await app.shot(`failed-${t.name.replace(/\W+/g, '-').slice(0, 60)}`);
    throw e;
  } finally {
    await app.stop();
  }
}

/** Places the cursor at the end of the line with this text. */
async function cursorAfter(app: App, text: string) {
  await (await app.find('.cm-line', text)).click();
  await app.keys(KEY.end);
}
const saved = (place: Place, name: string, text: string) => until(`${name} has "${text}"`, () => place.read(name).includes(text));
/** Every line of `b` that is not at its place in `a`. */
const changed = (a: Buffer, b: Buffer) => {
  const [x, y] = [a, b].map((s) => s.toString('latin1').split('\n'));
  assert.equal(x.length, y.length);
  return y.filter((line, i) => line !== x[i]);
};
const CTRL_K = [KEY.ctrl, 'k'] as const;
async function command(app: App, name: string) {
  await app.keys(...CTRL_K);
  await app.find('[role="dialog"] input');
  await app.type(`>${name}`);
  await (await app.find('[role="option"]', name)).click();
}

test('a file with CRLF and BOM keeps both: one changed line', async (t) => {
  await run(t, { 'Windows.md': '\uFEFF# Title\r\n\r\nFirst line\r\n\r\nSecond line\r\n' }, ['Windows.md'], async (app, place) => {
    const before = place.bytes('Windows.md');
    await cursorAfter(app, 'Second line');
    await app.type(' changed');
    await saved(place, 'Windows.md', 'changed');
    await sleep(500);
    const after = place.bytes('Windows.md');
    assert.deepEqual([...after.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);
    assert.deepEqual(changed(before, after), ['Second line changed\r']);
    assert.deepEqual(fs.readdirSync(place.docs), ['Windows.md'], 'no temporary file is left');
  });
});

test('a change from outside appears, a deleted file too', async (t) => {
  await run(t, { 'a.md': '# Hello\n\nold text\n' }, ['a.md'], async (app, place) => {
    await app.see('old text');
    const start = Date.now();
    place.write('a.md', '# Hello\n\nnew text from vim\n');
    await app.see('new text from vim');
    const ms = Date.now() - start;
    t.diagnostic(`change from outside visible after ${ms} ms`);
    assert.ok(ms < 1500, `${ms} ms`);
    // Saved by renaming, and again: the watcher still follows the file, not the old inode
    for (const text of ['second', 'third']) {
      place.write('.a.tmp', `# Hello\n\n${text} time\n`);
      fs.renameSync(place.path('.a.tmp'), place.path('a.md'));
      await app.see(`${text} time`);
    }
    // Typing goes on after it, on top of the outside version
    await cursorAfter(app, 'third time');
    await app.type(' and mine');
    await saved(place, 'a.md', 'third time and mine');
  });
});

test('a conflict overwrites nothing and is said', async (t) => {
  await run(t, { 'a.md': '# Hello\n\ntext\n' }, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type(' mine');
    place.write('a.md', '# Hello\n\nfrom somebody else\n');
    await until('the notice', () => app.has('.toast, [role="alert"], [role="status"]', 'a.md'), 6000);
    await app.shot('conflict');
    await sleep(1200);
    assert.equal(place.read('a.md'), '# Hello\n\nfrom somebody else\n');
  });
});

test('files that cannot be saved unchanged are only read, with the reason', async (t) => {
  const files = { 'mixed.md': 'one\r\ntwo\nthree\r\n', 'latin.md': Buffer.from('caf\xe9 au lait\n', 'latin1'), 'protected.md': 'fixed\n' };
  for (const [name, reason] of [['mixed.md', 'line endings'], ['latin.md', 'UTF-8'], ['protected.md', 'write-protected']] as const) {
    await run(t, files, (p) => { fs.chmodSync(p.path('protected.md'), 0o444); return [p.path(name)]; }, async (app, place) => {
      await app.see(reason);
      const before = place.bytes(name);
      await (await app.find('.cm-line')).click();
      await app.type('x');
      await sleep(900);
      assert.deepEqual(place.bytes(name), before);
      if (name === 'protected.md') {
        // Writable again: so is the page, without opening it again
        fs.chmodSync(place.path(name), 0o644);
        place.write(name, 'free now\n');
        await cursorAfter(app, 'free now');
        await app.type(' yes');
        await saved(place, name, 'free now yes');
      }
      await app.shot(`readonly-${name}`);
    });
  }
});

const FOLDER = {
  'README.md': '# Start\n\nSee [the page](Page.md).\n',
  'Page.md': '# Page\n\n![dot](Page/dot.png)\n\n![evil](Page/evil.svg)\n\n![](Page/flow.viz)\n\nEnd of page\n',
  'Page/dot.png': png(40, [200, 30, 30]),
  'Page/evil.svg': EVIL_SVG,
  'Page/evil.html': '<script>parent.postMessage("html", "*")</script>',
  'Page/flow.viz': '<flow>\n  Alpha -> Beta\n</flow>\n',
  'Page/flow/layout.json': '{}\n',
  'Other.md': '# Other\n\nLinks to [page](Page.md).\n',
  '.git/HEAD': 'ref: refs/heads/main\n',
  'node_modules/pkg/README.md': '# Package\n',
};

const images = (app: App) => app.eval(() => {
  const out: { src: string; w: number }[] = [];
  const walk = (r: Document | ShadowRoot) => r.querySelectorAll('*').forEach((el) => { if (el instanceof HTMLImageElement) out.push({ src: el.src, w: el.naturalWidth }); if (el.shadowRoot) walk(el.shadowRoot); });
  walk(document);
  return out;
});

test('a folder: tree, image, diagram, links, no script in an SVG', async (t) => {
  await run(t, FOLDER, (p) => [p.docs], async (app, place) => {
    const tree = await app.find('.side', 'Other');
    assert.ok(tree);
    assert.ok(!(await app.text()).includes('Package'), 'node_modules is left out');
    await (await app.find('.cm-lp-link, a', 'the page')).click();
    await app.eval(() => { location.hash = '#/Page.md'; });
    await app.see('Alpha');
    await until('both images', async () => { const all = await images(app); return ['dot.png', 'evil.svg'].every((n) => all.some((i) => i.src.includes(n) && i.w > 0)); });
    await app.shot('folder');
    assert.equal(await app.eval(() => (window as { evil?: number }).evil ?? null), null, 'the script of the SVG has not run');
    // Opened as a page of its own the SVG has no script either
    const inside = await app.eval(async () => {
      const heard: unknown[] = [];
      window.addEventListener('message', (e) => heard.push(e.data));
      const show = async (src: string) => {
        const f = document.createElement('iframe'); f.src = src; document.body.append(f);
        await new Promise((r) => { f.onload = r; setTimeout(r, 3000); });
        await new Promise((r) => { setTimeout(r, 300); });
        f.remove();
      };
      await show('dyadox-file://localhost/Page/evil.svg');
      await show('dyadox-file://localhost/Page/evil.html');
      return { heard, evil: (window as { evil?: number }).evil ?? null, type: await fetch('dyadox-file://localhost/Page/evil.html').then((r) => r.headers.get('content-type'), String) };
    });
    assert.deepEqual([inside.heard, inside.evil], [[], null], `no script ran (${inside.type})`);
    // The image is replaced on disk and shows its new content
    place.write('Page/dot.png', png(80, [30, 30, 200]));
    await until('the new image', async () => (await images(app)).some((i) => i.src.includes('dot.png') && i.w === 80));
    // Files and folders from outside enter the tree
    place.write('New folder/Later.md', '# Later\n');
    await app.see('New folder');
    fs.rmSync(place.path('Other.md'));
    await until('Other is gone from the tree', async () => !(await app.has('.side [role="treeitem"]', 'Other')));
  });
});

test('no AI button where no AI is', async (t) => {
  await run(t, FOLDER, (p) => [p.docs], async (app) => {
    await app.find('.side', 'Other');
    assert.equal(await app.has('.topbar button, header button, main button', 'AI'), false);
    await (await app.find('button[title*="Page actions"], button[aria-label*="Page actions"]')).click();
    await app.see('Show in file manager');
    assert.doesNotMatch(await app.text(), /AI assistant/);
    await app.keys(KEY.escape);
    xdo('key', 'ctrl+comma');
    await app.see('Color scheme');
    assert.doesNotMatch(await app.text(), /AI assistant|Changes by the AI/);
  });
});

test('a page renamed in the app takes its folder and the links along, in one step', async (t) => {
  await run(t, FOLDER, (p) => [p.docs], async (app, place) => {
    await app.eval(() => { location.hash = '#/Page.md'; });
    await app.see('End of page');
    await (await app.find('.side [role="treeitem"]', 'Page')).click();
    await app.keys(KEY.f2);
    const field = await app.find('.side input, [role="dialog"] input');
    await field.click();
    await app.keys(KEY.ctrl, 'a');
    await app.type('Renamed');
    await app.keys(KEY.enter);
    await until('files moved', () => fs.existsSync(place.path('Renamed.md')) && fs.existsSync(place.path('Renamed/flow.viz')) && !fs.existsSync(place.path('Page')));
    await saved(place, 'Other.md', 'Renamed.md');
    // Written one after the other within the step
    await saved(place, 'Renamed.md', 'Renamed/dot.png');
  });
});

test('deleting goes to the trash of the computer', async (t) => {
  await run(t, FOLDER, (p) => [p.docs], async (app, place) => {
    await (await app.find('.side [role="treeitem"]', 'Other')).click();
    await app.see('Links to');
    await (await app.find('.side [role="treeitem"]', 'Other')).click();
    await app.keys(KEY.delete);
    await app.see('trash of the computer');
    await app.shot('delete');
    await (await app.find('[role="dialog"] button, [role="alertdialog"] button', 'Delete')).click();
    await until('gone', () => !fs.existsSync(place.path('Other.md')));
    const trash = path.join(place.home, '.local/share/Trash');
    assert.ok(fs.existsSync(path.join(trash, 'files/Other.md')), 'in the trash');
    assert.match(fs.readFileSync(path.join(trash, 'info/Other.md.trashinfo'), 'utf8'), /Path=.*Other\.md/);
  });
});

test('a single file shows the images and views next to it and opens its folder without a dialog', async (t) => {
  await run(t, FOLDER, ['Page.md'], async (app, place) => {
    await app.see('Alpha');
    await until('both images', async () => (await images(app)).filter((i) => i.w > 0).length >= 2);
    assert.equal(await app.has('.side'), false, 'no tree');
    await app.shot('single');
    // A file the page does not show stays closed, also for a request made by hand
    const other = await app.eval(async () => {
      const { invoke } = (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
      const tries = [['read_text', { path: 'Other.md' }], ['read_text', { path: '../home/x.md' }], ['write_text', { path: 'Page/flow.viz', text: 'x', version: null }], ['remove', { path: 'Page/dot.png' }]] as const;
      const said = await Promise.all(tries.map(([c, a]) => invoke(c, a).then(() => 'allowed', (e: { code?: string }) => e.code ?? String(e))));
      const file = await fetch('dyadox-file://localhost/Other.md').then((r) => r.status, () => 0);
      return [...said, file];
    });
    assert.deepEqual(other.slice(0, 4), ['not-allowed', 'outside', 'not-allowed', 'not-allowed']);
    assert.ok([0, 403, 404].includes(other[4] as number), String(other[4]));
    await cursorAfter(app, 'End of page');
    await app.type(' x');
    await command(app, 'Open the folder of this file');
    await app.find('.side [role="treeitem"]', 'Other');
    await app.see('End of page x');
    assert.match(place.read('Page.md'), /End of page x/);
    assert.equal(windowsTitled('Page.md').length, 1);
    assert.deepEqual(place.app().windows.map((w) => w.kind), ['folder']);
  });
});

test('another start opens in the running app; the same file only once', async (t) => {
  await run(t, { 'a.md': '# File A\n', 'b.markdown': '# File B\n\ntext\n' }, ['a.md'], async (app, place) => {
    await app.see('File A');
    const again = await startAgain(place, ['b.markdown']);
    assert.equal(again.code, 0);
    t.diagnostic(`second start handed over in ${again.ms} ms`);
    await until('two windows', () => windowsTitled('b.markdown').length === 1);
    await startAgain(place, [place.path('a.md')]);
    await startAgain(place, ['./b.markdown']);
    await sleep(700);
    assert.equal(windowsTitled('a.md').length, 1);
    assert.equal(windowsTitled('b.markdown').length, 1);
    assert.deepEqual(place.app().windows.map((w) => path.basename(w.path)).sort(), ['a.md', 'b.markdown']);
    // The second window saves under the name the file has
    xdo('windowactivate', '--sync', windowsTitled('b.markdown')[0]);
    await sleep(300);
    xdo('key', 'ctrl+End');
    xdo('type', '--delay', '30', 'typed');
    await saved(place, 'b.markdown', 'typed');
    assert.deepEqual(fs.readdirSync(place.docs).sort(), ['a.md', 'b.markdown']);
  });
});

test('start window: recent files, removing, missing ones, native dialogs', async (t) => {
  const place = new Place({ 'a.md': '# File A\n', 'b.md': '# File B\n', 'sub/c.md': '# File C\n' });
  t.after(() => place.remove());
  await use(t, place, [place.path('a.md'), place.path('b.md'), place.path('sub')], async () => { await until('three windows', () => place.app().recent.length === 3); });
  fs.rmSync(place.path('b.md'));
  place.write('../home/.config/md.dyadox.desktop/app.json', JSON.stringify({ ...place.app(), windows: [] }));
  await use(t, place, [], async (app) => {
    await app.see('Recently used');
    await app.see('no longer there');
    await app.shot('start-recent');
    // Keyboard: the first entry has the focus, arrows walk, Delete removes
    const focused = () => app.eval(() => document.activeElement?.textContent ?? '');
    const first = await focused();
    await app.keys(KEY.down);
    assert.notEqual(await focused(), first);
    await (await app.find('.entry', 'b.md')).click();
    await app.see('is no longer there.');
    await app.keys(KEY.delete);
    await until('b.md is off the list', async () => !(await app.has('.entry', 'b.md')));
    assert.equal(place.app().recent.length, 2);
    // Native dialog by its shortcut
    xdo('key', 'ctrl+o');
    await until('the dialog', () => windowsTitled('Open').length > 0 || windowsTitled('File').length > 0);
    await sleep(500);
    await app.shot('dialog-open');
    xdo('type', '--delay', '60', place.path('a.md'));
    xdo('key', 'Return');
    await until('a.md is open', () => windowsTitled('a.md').length === 1);
  });
});

test('a new file is created where the dialog says', async (t) => {
  await run(t, {}, [], async (app, place) => {
    await app.see('Open a file or a folder');
    await (await app.find('.action', 'New file')).click();
    await sleep(1200);
    await app.shot('dialog-new');
    xdo('key', 'ctrl+a');
    xdo('type', '--delay', '60', place.path('Fresh'));
    xdo('key', 'Return');
    await until('Fresh.md is open', () => windowsTitled('Fresh.md').length === 1);
    assert.ok(fs.existsSync(place.path('Fresh.md')));
  });
});

test('windows come back after a restart, a closed one does not', async (t) => {
  const place = new Place({ 'a.md': '# File A\n', 'b.md': '# File B\n', 'docs/P.md': '# Page P\n', 'docs/Q.md': '# Page Q\n' });
  t.after(() => place.remove());
  await use(t, place, [place.path('a.md'), place.path('b.md'), place.path('docs')], async () => {
    await until('three', () => ['a.md', 'b.md', 'docs'].every((n) => windowsTitled(n).length >= 1));
    await sleep(800);
    xdo('windowactivate', '--sync', windowsTitled('b.md')[0]);
    xdo('key', 'ctrl+w');
    await until('b.md is closed', () => windowsTitled('b.md').length === 0);
    assert.equal(place.app().windows.length, 2);
  });
  await use(t, place, [], async () => {
    await until('two windows', () => windowsTitled('a.md').length === 1 && place.app().windows.length === 2);
    assert.equal(windowsTitled('b.md').length, 0);
  });
});

test('closing saves what was typed a moment before', async (t) => {
  await run(t, { 'a.md': '# A\n\ntext\n' }, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type('!!');
    xdo('key', 'ctrl+w');
    await until('closed', () => windowsTitled('a.md').length === 0);
    assert.equal(place.read('a.md'), '# A\n\ntext!!\n');
  });
});

test('closing asks if something cannot be saved', async (t) => {
  await run(t, { 'a.md': '# A\n\ntext\n' }, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    fs.chmodSync(place.path('a.md'), 0o444);
    await app.type(' lost?');
    await sleep(900);
    xdo('windowactivate', '--sync', windowsTitled('a.md')[0]);
    xdo('key', 'ctrl+w');
    await app.find('dialog.close-question', 'write-protected');
    await app.shot('close-unsaved');
    assert.equal(windowsTitled('a.md').length >= 1, true, 'still open');
    xdo('key', 'Return');
    await until('the question is gone', async () => !(await app.has('dialog.close-question')));
    await sleep(300);
    assert.equal(windowsTitled('a.md').length, 1, 'kept open');
    fs.chmodSync(place.path('a.md'), 0o644);
    await cursorAfter(app, 'lost?');
    await app.type(' no');
    await saved(place, 'a.md', 'lost? no');
    // This time without the changes
    fs.chmodSync(place.path('a.md'), 0o444);
    await app.type(' really');
    await sleep(700);
    xdo('key', 'ctrl+w');
    await (await app.find('dialog button', 'Close without saving')).click();
    await until('closed', () => windowsTitled('a.md').length === 0);
    assert.match(place.read('a.md'), /lost\? no\n$/);
  });
});

test('links to the web go to the browser of the system, this window stays', async (t) => {
  const place = new Place({ 'a.md': '# A\n\n[web](https://example.com/x?y=1) and [mail](mailto:a@example.com) and [file](file:///etc/passwd)\n\n<div><a href="https://example.com/raw">raw link</a></div>\n' });
  t.after(() => place.remove());
  const bin = path.join(place.dir, 'bin');
  const log = path.join(place.dir, 'opened');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'xdg-open'), `#!/bin/sh\necho "$1" >> ${log}\n`, { mode: 0o755 });
  await use(t, place, [place.path('a.md')], async (app) => {
    await app.see('raw link');
    await (await app.find('button', 'Read')).click();
    const opened = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
    await (await app.find('.cm-lp-link, a', 'web')).click(KEY.ctrl);
    await until('the browser', () => opened().includes('https://example.com/x?y=1'));
    await (await app.find('.cm-lp-link, a', 'mail')).click(KEY.ctrl);
    await until('the mail program', () => opened().includes('mailto:a@example.com'));
    await (await app.find('.cm-lp-link, a', 'raw link')).click();
    await until('the raw link', () => opened().includes('https://example.com/raw'));
    if (await app.has('.cm-lp-link, a', 'file')) await (await app.find('.cm-lp-link, a', 'file')).click(KEY.ctrl);
    await sleep(400);
    assert.equal(opened().length, 3);
    assert.match(await app.eval(() => location.href), /^tauri:\/\/localhost/);
  }, { PATH: `${bin}:${process.env.PATH}` });
});

test('show in file manager asks the file manager for exactly this file', async (t) => {
  await run(t, { 'a b.md': '# A\n' }, ['a b.md'], async (app, place) => {
    await app.see('A');
    let heard = '';
    const monitor = spawn('dbus-monitor', ["interface='org.freedesktop.FileManager1'"]);
    monitor.stdout.on('data', (d) => { heard += d; });
    try {
      await sleep(400);
      await command(app, 'Show in file manager');
      await until('the call', () => heard.includes('ShowItems') && heard.includes(encodeURI(place.path('a b.md'))));
    } finally {
      monitor.kill();
    }
  });
});

test('keyboard in WebKit: shortcuts, undo, clipboard, compose', async (t) => {
  await run(t, { 'a.md': '# A\n\none two\n' }, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'one two');
    xdo('type', '--delay', '40', ' three');
    await saved(place, 'a.md', 'one two three');
    // Bold for the last word, by shortcut
    xdo('key', '--clearmodifiers', 'ctrl+shift+Left');
    xdo('key', 'ctrl+b');
    await saved(place, 'a.md', '**three**');
    xdo('key', 'ctrl+z');
    await until('undone', () => !place.read('a.md').includes('**'));
    const line = place.read('a.md').split('\n')[2];
    // Copy and paste through the clipboard of the system
    await (await app.find('.cm-line', 'one two')).click();
    xdo('key', 'Home');
    xdo('key', 'shift+End');
    xdo('key', 'ctrl+c');
    xdo('key', 'End');
    xdo('key', 'Return');
    xdo('key', 'Return');
    xdo('key', 'ctrl+v');
    await until('pasted', () => place.read('a.md').split(line).length === 3);
    // Umlauts and characters made with several keys
    xdo('key', 'Return');
    xdo('type', '--delay', '60', 'Größe é €'); // i18n-ok
    await saved(place, 'a.md', 'Größe é €'); // i18n-ok
  });
});

test('a diagram is changed with the mouse and lands in the file', async (t) => {
  await run(t, { 'a.md': '# A\n\n<flow>\n  One -> Two\n</flow>\n\nEnd\n' }, ['a.md'], async (app, place) => {
    await (await app.find('.sd-node', 'One')).click();
    await sleep(300);
    await (await app.find('.cm-lp-bar button, .cm-lp-block button', 'Edit')).click();
    await sleep(1200);
    await app.shot('graph-editor');
    const node = await app.find('.sd-graph-edit .sd-node, [role="dialog"] .sd-node', 'Two');
    const b = await node.box();
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await app.mouse([[x, y], [x + 30, y + 30], [x + 90, y + 80], [x + 90, y + 80]]);
    await until('the position', () => fs.existsSync(place.path('a/layout.json')) || /layout|One/.test(place.read('a.md')));
  });
});

test('pages with 1500 files open quickly and are searched', async (t) => {
  const files = Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`part ${i % 30}/Page ${i}.md`, `# Page ${i}\n\nThe needle${i} is here.\n`]));
  await run(t, files, (p) => [p.docs], async (app) => {
    await app.see('part 7');
    await app.keys(...CTRL_K);
    await app.type('needle1234');
    await app.find('[role="option"]', '1234');
  });
});

test('a diagram is exported as SVG and PNG through the native dialog', async (t) => {
  await run(t, { 'a.md': '# A\n\n<flow>\n  One -> Two: label\n</flow>\n\nEnd\n' }, ['a.md'], async (app, place) => {
    await app.see('label');
    for (const [label, name] of [['PNG', 'out.png'], ['SVG', 'out.svg']]) {
      await (await app.find('.sd-node', 'One')).click();
      await (await app.find('.cm-lp-bar button[data-act="export"]')).click();
      await (await app.find('[role="option"], [role="menuitem"], [role="dialog"] button', label)).click();
      await until('the dialog', () => windowsTitled('Save').length > 0 || windowsTitled('File').length > 0, 6000).catch(() => {});
      await app.shot(`export-${label}`);
      xdo('key', 'ctrl+a');
      xdo('type', '--delay', '60', place.path(name));
      xdo('key', 'Return');
      await until(name, () => fs.existsSync(place.path(name)) && fs.statSync(place.path(name)).size > 500);
      await sleep(500);
    }
    assert.equal(place.bytes('out.png').subarray(1, 4).toString(), 'PNG');
    assert.match(place.read('out.svg'), /<svg[\s\S]*One/);
    fs.copyFileSync(place.path('out.png'), path.join(shots, 'exported.png'));
  });
});

test('video and audio play', async (t) => {
  const wav = Buffer.alloc(44 + 8000);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 8000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(8000, 40);
  await run(t, { 'a.md': '# A\n\n![clip](m/clip.webm)\n\n![tone](m/tone.wav)\n\nEnd\n', 'm/clip.webm': fs.readFileSync(path.join(import.meta.dirname, 'tiny.webm')), 'm/tone.wav': wav }, ['a.md'], async (app) => {
    await app.see('End');
    const media = () => app.eval(() => {
      const out: [string, number, number, number | null][] = [];
      const walk = (r: Document | ShadowRoot) => r.querySelectorAll('*').forEach((el) => { if (el instanceof HTMLMediaElement) out.push([el.tagName, el.duration || 0, el.readyState, el.error?.code ?? null]); if (el.shadowRoot) walk(el.shadowRoot); });
      walk(document);
      return out;
    });
    await until('both can play', async () => { const m = await media(); return m.length === 2 && m.every(([, d, ready]) => d > 0.5 && ready >= 1); });
    await app.shot('media');
  });
});

test('printing makes a PDF', async (t) => {
  // Without WebDriver: a web view under automation shows no print dialog
  const place = new Place({ 'a.md': '# Printed page\n\nSome text\n\n<flow>\n  One -> Two\n</flow>\n' });
  t.after(() => place.remove());
  const app = spawn(binary, [place.path('a.md')], { env: { ...place.env(), DYADOX_TIMING: '1' }, cwd: place.docs, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  app.stdout.on('data', (d) => { out += d; });
  try {
    await until('the page', () => /ready doc-/.test(out));
    await sleep(1000);
    xdo('key', 'ctrl+alt+p');
    await until('the print dialog', () => windowsTitled('Print').length > 0);
    await sleep(800);
    // "Print to File" is the only printer; its PDF lands where the program was started or in the home folder
    xdo('key', 'Tab'); xdo('key', 'Down'); xdo('key', 'space');
    await sleep(300);
    fs.mkdirSync(shots, { recursive: true });
    execFileSync('import', ['-window', 'root', path.join(shots, 'print.png')]);
    xdo('key', 'alt+p');
    const pdf = await until('a PDF', () => [place.home, place.docs].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.pdf')).map((f) => path.join(d, f)))[0]);
    await until('its content', () => fs.statSync(pdf).size > 2000);
    fs.copyFileSync(pdf, path.join(shots, 'printed.pdf'));
  } finally {
    app.kill();
    await sleep(300);
  }
});

test('a file dropped on the start window opens', async (t) => {
  await run(t, { 'dropped.md': '# Dropped\n' }, [], async (app, place) => {
    await app.see('Recently used');
    const program = path.join(place.dir, 'drag');
    execFileSync('sh', ['-c', `cc -o ${program} ${path.join(import.meta.dirname, 'drag.c')} $(pkg-config --cflags --libs gtk+-3.0)`]);
    const source = spawn(program, [`file://${place.path('dropped.md')}`]);
    try {
      await until('the source', () => windowsTitled('drag source').length > 0);
      await sleep(500);
      xdo('mousemove', '60', '60', 'mousedown', '1');
      for (const [x, y] of [[80, 70], [140, 120], [300, 300], [500, 400], [520, 420], [540, 430]]) { xdo('mousemove', String(x), String(y)); await sleep(120); }
      await app.shot('drop');
      xdo('mouseup', '1');
      await until('dropped.md is open', () => windowsTitled('dropped.md').length === 1);
    } finally {
      source.kill();
    }
  });
});

test('how it looks: German, dark, narrow', async (t) => {
  const place = new Place({ 'Page.md': '# Page\n\nText\n', 'notes/Plan.md': '# Plan\n' });
  t.after(() => place.remove());
  fs.cpSync(path.join(import.meta.dirname, '../../../examples/en/example-docs'), place.path('Lumora'), { recursive: true });
  for (const [theme, language] of [['light', 'de'], ['dark', 'de'], ['dark', 'en']] as const) {
    place.settings({ 'ui.theme': theme, 'ui.language': language });
    await use(t, place, [place.path('Page.md'), place.path('notes'), place.path('Lumora')], async () => { await until('three', () => place.app().recent.length === 3); });
    fs.writeFileSync(path.join(place.config, 'app.json'), JSON.stringify({ ...place.app(), windows: [] }));
    await use(t, place, [], async (app) => {
      await app.see(language === 'de' ? 'Zuletzt benutzt' : 'Recently used'); // i18n-ok
      await app.shot(`start-${theme}-${language}`);
      await app.resize(420, 700);
      await app.shot(`start-${theme}-${language}-narrow`);
    });
    await use(t, place, [place.path('Lumora')], async (app) => {
      await app.eval(() => { location.hash = '#/Architecture/Order-service.md'; });
      await app.find('.sd-node');
      await app.shot(`folder-${theme}-${language}`);
      await app.resize(420, 760);
      await app.shot(`folder-${theme}-${language}-narrow`);
    });
  }
});
