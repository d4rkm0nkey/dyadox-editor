// Text that is only in the window, in the built app: another program or a slow, full or missing disk comes in between, and
// the person closes, reloads or changes to the folder. Whatever happens, their text is on the disk or still in the window,
// and nothing of someone else is written over without asking. Each case once lost a text (found by a review).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { test } from 'node:test';
import { type App, KEY, type Place, sleep, until, windowsTitled, xdo } from './driver';
import { closeWindow, command, cursorAfter, nativeQuestion, run, saved, slow } from './steps';

const PAGE = { 'a.md': '# A\n\ntext\n' };
const other = (text: string) => `# A\n\n${text}\n`;
/** The text in the editor, not in notices. */
const inEditor = (app: App) => app.eval(() => document.querySelector('.cm-content')?.textContent ?? '');
const saveState = (app: App, text: string) => app.find('.crumbs .save', text);
const isOpen = () => windowsTitled('a.md').length > 0;
const press = async (app: App, text: string) => (await app.find('button', text)).click();
/** What a reload would do now: ask or not. WebDriver answers the question by itself. */
const asksBeforeReload = (app: App) => app.eval(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

/** Tries to close, keeps the window and closes it for good; `file` is named in the question. */
async function closeAsks(app: App, file = 'a.md') {
  closeWindow('a.md');
  await app.find('dialog.question li', file);
  xdo('key', 'Return');
  await until('the question is gone', async () => !(await app.has('dialog.question')));
  assert.ok(isOpen());
}
async function typeMine(app: App, place: Place) {
  await cursorAfter(app, 'text');
  await app.type(' MINE');
  place.write('a.md', other('other 1'));
  await saveState(app, 'Not saved: changed elsewhere');
}

test('another program saves just before the own save', async (t) => {
  await run(t, PAGE, ['a.md'], async (app, place) => {
    let n = 0;
    for (const wait of [0, 120, 200, 240, 270, 290, 300, 310, 320, 330, 340, 350, 370]) {
      n++;
      place.write('a.md', other(`base${n}`));
      await until(`base${n}`, async () => (await inEditor(app)).includes(`base${n}`));
      await cursorAfter(app, `base${n}`);
      await app.type(` MINE${n}`);
      await sleep(wait);
      const mine = `base${n} MINE${n}`;
      const wasSaved = place.read('a.md').includes(mine);
      place.write('a.md', other(`other${n}`));
      await sleep(1000);
      // Typing takes a while too: after that the save may have been first, and the other program wrote over it
      if (wasSaved) { assert.ok(wait > 250); continue; }
      assert.ok((await inEditor(app)).includes(mine), `wait ${wait}: ${await inEditor(app)}`);
      assert.equal(place.read('a.md'), other(`other${n}`), `wait ${wait}: nothing is written over`);
      await saveState(app, 'Not saved: changed elsewhere');
      if (n % 2) {
        await press(app, 'Save mine anyway');
        await saved(place, 'a.md', mine);
      } else {
        await press(app, 'Load the other version');
        await until('the other text', async () => (await inEditor(app)).includes(`other${n}`));
      }
      await saveState(app, 'Saved');
    }
  });
});

test('after a conflict the file changes again', async (t) => {
  await run(t, PAGE, ['a.md'], async (app, place) => {
    await typeMine(app, place);
    place.write('a.md', other('other 2'));
    await sleep(1200);
    assert.match(await inEditor(app), /text MINE/);
    assert.equal(place.read('a.md'), other('other 2'));
    await saveState(app, 'Not saved: changed elsewhere');
    await app.shot('conflict');
    await closeAsks(app);
    // The choice is about the newest version, and undo brings the own text back
    await press(app, 'Load the other version');
    await until('the other text', async () => /other 2/.test(await inEditor(app)));
    await saveState(app, 'Saved');
    assert.equal(await asksBeforeReload(app), false);
    await press(app, 'Undo');
    await until('the own text', async () => /text MINE/.test(await inEditor(app)));
    await saved(place, 'a.md', 'text MINE');
    closeWindow('a.md');
    await until('closed', () => !isOpen());
  });
});

test('typing on while a slow save runs is no conflict', async (t) => {
  await run(t, PAGE, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    for (const part of [' one', ' two', ' three']) { await app.type(part); await sleep(600); }
    await saved(place, 'a.md', 'text one two three');
    await saveState(app, 'Saved');
    assert.match(await inEditor(app), /text one two three/);
    assert.doesNotMatch(await app.text(), /changed/i);
  }, slow(t, 1200));
});

test('closing during a slow save meets a change of another program', async (t) => {
  await run(t, PAGE, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type(' MINE');
    await sleep(500); // the save has begun
    place.write('a.md', other('other'));
    closeWindow('a.md');
    await app.find('dialog.question li', 'a.md');
    assert.equal(place.read('a.md'), other('other'));
    assert.deepEqual(fs.readdirSync(place.docs), ['a.md']);
    await press(app, 'Close without saving');
    await until('closed', () => !isOpen());
    await sleep(1500);
    assert.equal(place.read('a.md'), other('other'), 'given up is not saved after all');
    assert.equal(nativeQuestion(), 0);
  }, slow(t, 1200));
});

test('after a conflict a new image next to the file does not make the text count as saved', async (t) => {
  await run(t, { 'a.md': '# A\n\n![](p.png)\n\ntext\n' }, ['a.md'], async (app, place) => {
    await typeMine(app, place);
    place.write('p.png', 'x');
    await sleep(1200);
    assert.match(await inEditor(app), /text MINE/);
    assert.equal(await asksBeforeReload(app), true);
    await closeAsks(app);
    assert.equal(place.read('a.md'), other('other 1'));
    await press(app, 'Save mine anyway');
    await saved(place, 'a.md', 'text MINE');
  });
});

test('deleted by another program with text in the window: kept, and created again on demand', async (t) => {
  await run(t, PAGE, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type(' MINE');
    await sleep(60);
    fs.rmSync(place.path('a.md'));
    await sleep(1200);
    await saveState(app, 'Not saved');
    assert.equal(fs.existsSync(place.path('a.md')), false, 'it does not come back by itself');
    await app.shot('deleted-unsaved');
    await closeAsks(app);
    await (await app.find('.empty .actions .btn')).click();
    await saved(place, 'a.md', 'text MINE');
    await saveState(app, 'Saved');
    // The same again, given up this time
    await cursorAfter(app, 'text MINE');
    await app.type(' more');
    await sleep(60);
    fs.rmSync(place.path('a.md'));
    await sleep(1200);
    closeWindow('a.md');
    await press(app, 'Close without saving');
    await until('closed', () => !isOpen());
    assert.equal(fs.existsSync(place.path('a.md')), false);
  });
});

for (const kind of ['file', 'folder']) {
  test(`the folder disappears while typing and comes back (${kind})`, async (t) => {
    await run(t, { ...PAGE, 'b.md': '# B\n' }, (p) => [kind === 'file' ? p.path('a.md') : p.docs], async (app, place) => {
      await app.eval(() => { location.hash = '#/a.md'; });
      await cursorAfter(app, 'text');
      await app.type(' MINE');
      await sleep(60);
      fs.renameSync(place.docs, `${place.docs}2`);
      await app.see('the folder is no longer there');
      await sleep(600);
      const away = `${place.docs}2/a.md`;
      // Either the save was faster or it waits
      if (!fs.readFileSync(away, 'utf8').includes('MINE')) await saveState(app, 'Not saved');
      assert.equal(fs.existsSync(place.docs), false);
      fs.renameSync(`${place.docs}2`, place.docs);
      await saved(place, 'a.md', 'text MINE');
      await until('the page', async () => /text MINE/.test(await inEditor(app)));
      await saveState(app, 'Saved');
    });
  });
}

test('a write-protected file: "Not saved" is shown until it is', async (t) => {
  await run(t, PAGE, ['a.md'], async (app, place) => {
    await cursorAfter(app, 'text');
    assert.equal(await asksBeforeReload(app), false);
    fs.chmodSync(place.path('a.md'), 0o444);
    await app.type(' MINE');
    // From the first keystroke, before any save was tried
    assert.equal(await asksBeforeReload(app), true);
    await saveState(app, 'Not saved');
    await app.shot('not-saved');
    await closeAsks(app);
    await saveState(app, 'Not saved');
    fs.chmodSync(place.path('a.md'), 0o644);
    // Closing tries again
    closeWindow('a.md');
    await until('closed', () => !isOpen());
    assert.equal(place.read('a.md'), other('text MINE'));
  });
});

test('a file that is too large or may not be read stays closed, with the reason', async (t) => {
  const big = '# BIG\n\n' + 'line of text here\n'.repeat(1_300_000);
  await run(t, { 'a.md': big, 'b.md': '# B\n\nsecret text\n' }, ['a.md'], async (app, place) => {
    await app.see('larger than 5 MB');
    await app.shot('too-large');
    assert.equal(await app.has('.cm-content'), false);
    await press(app, 'Try again');
    await sleep(800);
    await app.see('larger than 5 MB');
    assert.equal(fs.statSync(place.path('a.md')).size, big.length);
    // Smaller now: it opens by itself
    place.write('a.md', other('small enough'));
    await cursorAfter(app, 'small enough');
    await app.type(' typed');
    await saved(place, 'a.md', 'small enough typed');
    // In the folder, a page nobody may read
    fs.chmodSync(place.path('b.md'), 0);
    await command(app, 'Open the folder of this file');
    await app.find('.side [role="treeitem"]');
    await app.eval(() => { location.hash = '#/b.md'; });
    await app.see('no permission to read it');
    assert.equal(await app.has('.cm-content'), false);
    await app.shot('no-permission');
    fs.chmodSync(place.path('b.md'), 0o644);
    await press(app, 'Try again');
    await cursorAfter(app, 'secret text');
    await app.type(' typed');
    await saved(place, 'b.md', 'secret text typed');
    assert.match(place.read('b.md'), /^# B/);
  });
});

test('changing to the folder with a conflict: stay, or give up only the own text', async (t) => {
  await run(t, { ...PAGE, 'b.md': '# B\n' }, ['a.md'], async (app, place) => {
    await typeMine(app, place);
    await command(app, 'Open the folder of this file');
    await app.find('dialog.question li', 'a.md');
    // Closing meanwhile waits for the answer, then asks its own question
    xdo('key', 'ctrl+w');
    await sleep(500);
    await press(app, 'Stay here');
    await app.find('dialog.question', 'If you close the window');
    xdo('key', 'Return');
    await until('the question is gone', async () => !(await app.has('dialog.question')));
    assert.match(await inEditor(app), /text MINE/);
    await command(app, 'Open the folder of this file');
    await press(app, 'Open without saving');
    await app.find('.side [role="treeitem"]', 'B');
    await until('the text of the disk', async () => /other 1/.test(await inEditor(app)));
    await sleep(600);
    assert.equal(place.read('a.md'), other('other 1'));
    await cursorAfter(app, 'other 1');
    await app.type(' then mine');
    await saved(place, 'a.md', 'other 1 then mine');
  });
});

test('pages that end in .markdown are pages like any other, alone and in the folder', async (t) => {
  await run(t, { 'n.markdown': '# Nice page\n\ntext\n', 'z.md': '# Zed\n\n[to n](n.markdown)\n' }, ['n.markdown'], async (app, place) => {
    await cursorAfter(app, 'text');
    await app.type(' one');
    await saved(place, 'n.markdown', 'text one');
    await command(app, 'Open the folder of this file');
    await app.find('.side [role="treeitem"]', 'Nice page');
    assert.equal(await app.eval(() => decodeURI(location.hash)), '#/n.markdown');
    await app.shot('markdown-folder');
    await cursorAfter(app, 'text one');
    await app.type(' two');
    await saved(place, 'n.markdown', 'text one two');
    // Renamed with its links, and its ending stays
    await (await app.find('.side [role="treeitem"]', 'Nice page')).click();
    await app.keys(KEY.f2);
    await (await app.find('.side input, [role="dialog"] input')).click();
    await app.keys(KEY.ctrl, 'a');
    await app.type('m');
    await app.keys(KEY.enter);
    await saved(place, 'z.md', '(m.markdown)');
    assert.deepEqual(fs.readdirSync(place.docs).sort(), ['m.markdown', 'z.md']);
  });
});

test('content of other servers is loaded only after a click', async (t) => {
  // Counts who connects; nobody has to understand the answer
  let connections = 0;
  const server = net.createServer((s) => { connections++; s.on('error', () => {}); s.destroy(); });
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  const at = `https://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  const text = `# A\n\ntext\n\n<web-panel src="${at}/panel"></web-panel>\n\n![Picture](${at}/p.png)\n\n<video src="${at}/v.mp4" poster="${at}/v.png"></video>\n\n<div style="background: url(${at}/s.png)">styled</div>\n\nend\n`;
  await run(t, { 'a.md': text, 'theme.css': `@import "${at}/t.css";\n:root { --picture: url(${at}/b.png); }\n.sd-doc { background: url(${at}/c.png); }\n` }, (p) => [p.docs], async (app) => {
    await app.eval(() => { location.hash = '#/a.md'; });
    await app.find('button', 'Load');
    await app.see('styled');
    await sleep(2500);
    assert.equal(connections, 0);
    await app.shot('external');
    await (await app.find('.wp-ask button', 'Load')).click();
    await until('the panel connects', () => connections > 0);
  });
});
