// Several windows, folders and starts in the built app: what one of them waits for must not stop the others, and what the
// person gave up stays given up. Found by a second review.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { type App, binary, KEY, Place, sleep, startAgain, until, windowsTitled, xdo } from './driver';
import { closeWindow, command, cursorAfter, front, nativeQuestion, run, saved, slow, titles, use } from './steps';

const PAGE = '# A\n\ntext\n';
const isOpen = (title: string) => windowsTitled(title).length > 0;
const inEditor = (app: App) => app.eval(() => document.querySelector('.cm-content')?.textContent ?? '');
const press = async (app: App, text: string) => (await app.find('button', text)).click();
const leftovers = (dir: string) => fs.readdirSync(dir).filter((n) => n.startsWith('.dyadox'));

/** Goes to the window that shows this file. */
async function toWindow(app: App, name: string) {
  await until(name, async () => {
    for (const h of await app.handles()) {
      await app.switchTo(h);
      if ((await app.eval(() => decodeURI(location.hash))) === `#/${name}` && await app.has('.cm-line')) return true;
    }
    return false;
  });
}

test('a drive that hangs stops only its own window', async (t) => {
  await run(t, { 'slow/a.md': PAGE, 'b.md': PAGE, 'slow/c.md': PAGE }, ['slow/a.md', 'b.md'], async (app, place) => {
    await toWindow(app, 'a.md');
    await cursorAfter(app, 'text');
    await app.type(' HANGS');
    await sleep(600);
    // Its save hangs. Another window saves, another file opens, both close
    await toWindow(app, 'b.md');
    await cursorAfter(app, 'text');
    const start = Date.now();
    await app.type(' FINE');
    await saved(place, 'b.md', 'text FINE');
    assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
    await startAgain(place, [place.path('slow/c.md')]);
    await until('another file of the drive', () => isOpen('c.md'));
    closeWindow('b.md');
    await until('b.md is closed', () => !isOpen('b.md'), 5000);
    assert.equal(nativeQuestion(), 0);
    assert.doesNotMatch(place.read('slow/a.md'), /HANGS/);
  }, slow(t, 40_000, '/slow/'));
});

test('quitting with eight windows whose saves are slow ends the app', async (t) => {
  const names = [...'abcdefgh'].map((c) => `${c}1.md`);
  await run(t, Object.fromEntries(names.map((n) => [n, PAGE])), names, async (app, place) => {
    await until('eight windows', () => names.every(isOpen));
    for (const n of names) {
      await toWindow(app, n);
      await cursorAfter(app, 'text');
    }
    for (const h of await app.handles()) {
      await app.switchTo(h);
      await app.eval(() => { document.querySelector<HTMLElement>('.cm-content')!.focus(); document.execCommand('insertText', false, ' MINE'); });
    }
    front('a1.md');
    const start = Date.now();
    xdo('key', 'ctrl+q');
    await until('all are closed', () => !names.some(isOpen), 9000);
    console.log(`eight slow windows closed after ${Date.now() - start} ms`);
    for (const n of names) assert.match(place.read(n), / MINE/, n);
    assert.deepEqual(leftovers(place.docs), []);
    assert.equal(nativeQuestion(), 0);
  }, slow(t, 2500));
});

for (const other of [false, true]) {
  test(`given up while its save hangs: nothing is written later${other ? ', also if the app goes on' : ''}`, async (t) => {
    await run(t, { 'slow/a.md': PAGE, 'b.md': '# B\n' }, other ? ['slow/a.md', 'b.md'] : ['slow/a.md'], async (app, place) => {
      await toWindow(app, 'a.md');
      await cursorAfter(app, 'text');
      await app.type(' MINE');
      closeWindow('a.md');
      await app.find('dialog.question', 'unusually long');
      assert.equal(leftovers(place.path('slow')).length, 1, 'it is being written');
      await press(app, 'Close without saving');
      await until('closed', () => !isOpen('a.md'));
      // Alone, the app ends and cleans up; otherwise the save comes to its end and changes nothing
      await until('nothing is left behind', () => leftovers(place.path('slow')).length === 0, 9000);
      await sleep(other ? 1000 : 6000);
      assert.equal(place.read('slow/a.md'), PAGE);
      assert.equal(isOpen('b.md'), other);
    }, slow(t, 14_000, '/slow/'));
  });
}

test('the question about a slow save goes once everything is saved, and the window with it', async (t) => {
  await run(t, { 'a.md': PAGE }, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type(' MINE');
    closeWindow('a.md');
    await app.find('dialog.question', 'unusually long');
    await app.shot('slow-save');
    await until('closed by itself', () => !isOpen('a.md'), 8000);
    assert.equal(place.read('a.md'), '# A\n\ntext MINE\n');
  }, slow(t, 11_000));
});

test('a file that grows over the limit is said once, and stays open and comparable', async (t) => {
  const line = 'line of text here, long enough to be a line\n';
  const size = 5 * 1024 * 1024;
  const text = `# BIG\n\ntext\n\n${line.repeat(Math.floor((size - 40) / line.length))}`;
  await run(t, { 'a.md': text }, ['a.md'], async (app, place) => {
    const insert = (what: string) => app.eval((what: string) => {
      const at = [...document.querySelectorAll('.cm-line')].find((l) => l.textContent!.startsWith('text'))!;
      document.querySelector<HTMLElement>('.cm-content')!.focus();
      getSelection()!.selectAllChildren(at);
      getSelection()!.collapseToEnd();
      document.execCommand('insertText', false, what);
    }, what);
    // 5 MB take a while on a busy computer
    await until('the page', () => app.has('.cm-line', 'text'), 40_000);
    await insert(` ${'x'.repeat(80)}`);
    await until('saved', () => place.bytes('a.md').length > size, 40_000);
    await app.see('larger than 5 MB', 30_000);
    await app.shot('grown');
    await until('the notice goes by itself', async () => !(await app.text()).includes('larger than 5 MB'), 30_000);
    // Another program writes: it is still read and shown
    place.write('a.md', place.read('a.md').replace('# BIG', '# FROM OUTSIDE'));
    await until('the change from outside', async () => (await inEditor(app)).includes('FROM OUTSIDE'), 30_000);
    await insert(' more');
    await until('saved again', () => place.read('a.md').includes('x more'), 40_000);
    assert.match(place.read('a.md'), /^# FROM OUTSIDE/);
    await sleep(2000);
    assert.equal((await app.text()).includes('larger than 5 MB'), false, 'only once');
  });
});

test('a hidden file does not offer a folder that would not show it', async (t) => {
  await run(t, { '.notes.md': PAGE, 'b.md': '# B\n' }, ['.notes.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type(' ONE');
    await saved(place, '.notes.md', 'text ONE');
    await app.keys(KEY.ctrl, 'k');
    await app.find('[role="dialog"] input');
    await app.type('>Open');
    await app.find('[role="option"]', 'Open folder');
    assert.equal(await app.has('[role="option"]', 'Open the folder of this file'), false);
    assert.equal(await app.eval(() => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: unknown): Promise<unknown> } }).__TAURI_INTERNALS__.invoke('open_parent', { discard: false })), null);
  });
});

test('"Open the folder of this file" goes to the window that has the folder', async (t) => {
  await run(t, { 'a.md': PAGE, 'b.md': '# B\n\nother\n' }, (p) => [p.docs, p.path('a.md')], async (app, place) => {
    await until('two windows', async () => (await app.handles()).length === 2);
    const folder = await until('the folder', async () => {
      for (const h of await app.handles()) { await app.switchTo(h); if (await app.has('.side')) return h; }
      return null;
    });
    await app.eval(() => { location.hash = '#/b.md'; });
    await app.see('other');
    for (const h of await app.handles()) if (h !== folder) await app.switchTo(h);
    await cursorAfter(app, 'text');
    await app.type(' MINE');
    await command(app, 'Open the folder of this file');
    await until('one window', () => windowsTitled('docs').length === 1);
    await app.switchTo(folder);
    await until('the page', async () => (await inEditor(app)).includes('text MINE'));
    assert.equal(place.read('a.md'), '# A\n\ntext MINE\n');
    await until('the list of windows', () => place.app().windows.map((w) => w.kind).join() === 'folder');
  });
});

test('a rename names the pages whose links nobody could look at', async (t) => {
  const files = { 'Alpha.md': '# Alpha\n\ntext\n', 'locked.md': '# L\n\n[alpha](Alpha.md)\n', 'big.md': `[alpha](Alpha.md)\n${'word '.repeat(1_100_000)}`, 'fine.md': '[alpha](Alpha.md)\n' };
  await run(t, files, (p) => { fs.chmodSync(p.path('locked.md'), 0); return [p.docs]; }, async (app, place) => {
    await (await app.find('.side [role="treeitem"]', 'Alpha')).click();
    await app.keys(KEY.f2);
    await (await app.find('.side input, [role="dialog"] input')).click();
    await app.keys(KEY.ctrl, 'a');
    await app.type('newname');
    await app.keys(KEY.enter);
    await app.see('links in them may lead nowhere now');
    const said = (await app.text()).split('\n').find((l) => l.includes('may lead nowhere'))!;
    assert.match(said, /big\.md/);
    assert.match(said, /locked\.md/);
    await app.shot('rename-unread');
    assert.equal(place.read('fine.md'), '[alpha](newname.md)\n');
    fs.chmodSync(place.path('locked.md'), 0o644);
    assert.equal(place.read('locked.md'), files['locked.md']);
  });
});

test('started from an AppImage in another folder, relative paths are found, by a second start too', async (t) => {
  const place = new Place({ 'a.md': PAGE, 'sub/b.md': '# B\n\nsecond\n', 'c.md': '# C\n', 'other/d.md': '# D\n' });
  t.after(() => place.remove());
  // As its start script does it: the program runs inside the image, the folder of the call is in OWD, or only in PWD
  const image = path.dirname(fs.realpathSync(binary));
  const mounted = { APPDIR: image, OWD: place.docs }, unpacked = { APPDIR: image, PWD: place.docs };
  await use(t, place, [place.path('a.md')], async (app) => {
    await app.see('text');
    await startAgain(place, ['sub/b.md'], image, mounted);
    await until('b.md', () => isOpen('b.md'));
    await startAgain(place, ['c.md'], image, unpacked);
    await until('c.md', () => isOpen('c.md'));
    // Called from a terminal that is an AppImage itself: its variables mean nothing here
    await startAgain(place, ['./other'], place.docs, { APPDIR: '/usr/share', OWD: '/' });
    await until('the folder', () => titles().some((x) => x.endsWith('other')));
    assert.equal(nativeQuestion(), 0, titles().join('; '));
  });
});

// The same with the real one: DYADOX_TEST_APPIMAGE is its path. Containers cannot mount it, so it unpacks itself.
test('the AppImage finds relative paths', { skip: !process.env.DYADOX_TEST_APPIMAGE && 'no DYADOX_TEST_APPIMAGE' }, async (t) => {
  const place = new Place({ 'a.md': PAGE, 'sub/b.md': '# B\n' });
  t.after(() => place.remove());
  const start = (args: string[]) => startAgain(place, args, place.docs, { APPIMAGE_EXTRACT_AND_RUN: '1', PWD: place.docs }, process.env.DYADOX_TEST_APPIMAGE);
  const first = start(['a.md']);
  await until('a.md', () => isOpen('a.md'), 40_000);
  await start(['sub/b.md']);
  await until('b.md', () => isOpen('b.md'), 20_000);
  assert.equal(nativeQuestion(), 0, titles().join('; '));
  front('a.md');
  xdo('key', 'ctrl+q');
  await first;
});
