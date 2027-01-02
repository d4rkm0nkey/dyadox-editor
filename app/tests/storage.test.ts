import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fsStorage } from '../server/storage/fsStorage';
import { StorageError, normalizePath, type Change } from '../server/storage/storage';

const code = (c: string) => (e: unknown) => e instanceof StorageError && e.code === c;

// Paths
assert.equal(normalizePath('/a//b/./c'), 'a/b/c');
assert.equal(normalizePath('a\\b'), 'a/b');
assert.equal(normalizePath(''), '');
assert.throws(() => normalizePath('../x'), code('invalid-path'));
assert.throws(() => normalizePath('a/../../x'), code('invalid-path'));

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-storage-'));
try {
  const s = fsStorage(dir);
  assert.equal(s.name, path.basename(dir));

  // Writing creates folders, reading returns text and bytes
  await s.write('Retoure/kontext.viz', '<flow>A -> B</flow>');
  assert.equal(await s.read('Retoure/kontext.viz'), '<flow>A -> B</flow>');
  assert.equal(new TextDecoder().decode(await s.readBytes('/Retoure/kontext.viz')), '<flow>A -> B</flow>');
  await assert.rejects(s.read('fehlt.md'), code('not-found'));
  await assert.rejects(s.readBytes('fehlt.png'), code('not-found'));
  await assert.rejects(s.read('../ausserhalb.md'), code('invalid-path'));

  // List: folders before content, ignored entries missing
  await s.write('Retoure.md', '# Retoure');
  await fs.mkdir(path.join(dir, '.git'));
  await fs.writeFile(path.join(dir, '.git', 'HEAD'), 'ref');
  const list = await s.list();
  assert.deepEqual(list.map((e) => `${e.type}:${e.path}`).sort(), ['dir:Retoure', 'file:Retoure.md', 'file:Retoure/kontext.viz']);
  assert.ok(list.findIndex((e) => e.path === 'Retoure') < list.findIndex((e) => e.path === 'Retoure/kontext.viz'));

  // Rename
  await s.rename('Retoure', 'Archiv/Retoure');
  assert.equal(await s.read('Archiv/Retoure/kontext.viz'), '<flow>A -> B</flow>');
  await assert.rejects(s.rename('fehlt.md', 'x.md'), code('not-found'));
  await assert.rejects(s.rename('Retoure.md', 'Archiv'), code('conflict'));

  // Write raw content (images, attachments): creates folders, bytes stay unchanged, the list knows the size
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 10, 13]);
  await s.writeBytes('Seite/bild.png', png);
  assert.deepEqual(await s.readBytes('Seite/bild.png'), png);
  assert.equal((await s.list()).find((e) => e.path === 'Seite/bild.png')?.size, 8);
  assert.equal((await s.list()).find((e) => e.path === 'Seite')?.size, undefined);
  await assert.rejects(s.writeBytes('../raus.png', png), code('invalid-path'));
  await assert.rejects(s.writeBytes('', png), code('invalid-path'));
  await s.remove('Seite');

  // Create and delete folders
  await s.mkdir('Leer/tief');
  assert.ok((await s.list()).some((e) => e.path === 'Leer/tief' && e.type === 'dir'));
  await s.remove('Leer');
  await s.remove('gibt-es-nicht');
  assert.ok(!(await s.list()).some((e) => e.path.startsWith('Leer')));
  await assert.rejects(s.remove(''), code('invalid-path'));

  // Changes from outside are reported, ignored entries are not
  const changes: Change[] = [];
  const stop = s.watch((c) => changes.push(c));
  await new Promise((r) => setTimeout(r, 300));
  await fs.writeFile(path.join(dir, '.git', 'index'), 'x');
  await fs.writeFile(path.join(dir, 'Neu.md'), '# Neu');
  for (let i = 0; i < 30 && !changes.some((c) => c.path === 'Neu.md'); i++) await new Promise((r) => setTimeout(r, 100));
  stop();
  assert.ok(changes.some((c) => c.event === 'add' && c.path === 'Neu.md'), `change missing: ${JSON.stringify(changes)}`);
  assert.ok(!changes.some((c) => c.path.startsWith('.git')));
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}

// Embedding code: reading out of the space, but only up to the Git root (never into .git/)
const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-repo-'));
try {
  await fs.mkdir(path.join(repo, '.git'));
  await fs.writeFile(path.join(repo, '.git', 'config'), 'geheim');
  await fs.mkdir(path.join(repo, 'src'));
  await fs.writeFile(path.join(repo, 'src', 'Gutschrift.cs'), 'class Gutschrift {}\n');
  await fs.mkdir(path.join(repo, 'docs'));
  await fs.writeFile(path.join(repo, 'docs', 'Seite.md'), '# Seite');
  const s = fsStorage(path.join(repo, 'docs'));
  assert.equal(await s.readRepoFile!('../src/Gutschrift.cs'), 'class Gutschrift {}\n');
  assert.equal(await s.readRepoFile!('Seite.md'), '# Seite');
  await assert.rejects(s.readRepoFile!('../src/fehlt.cs'), code('not-found'));
  await assert.rejects(s.readRepoFile!('../src'), code('not-found'));
  await assert.rejects(s.readRepoFile!('../.git/config'), code('invalid-path'));
  await assert.rejects(s.readRepoFile!('../../ausserhalb.txt'), code('invalid-path'));
  await assert.rejects(s.readRepoFile!('/etc/passwd'), code('invalid-path'));
  // A symbolic link out of the repo counts as outside
  const draussen = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-draussen-'));
  await fs.writeFile(path.join(draussen, 'x.txt'), 'x');
  await fs.symlink(draussen, path.join(repo, 'src', 'raus'));
  await assert.rejects(s.readRepoFile!('../src/raus/x.txt'), code('invalid-path'));
  await fs.rm(draussen, { recursive: true, force: true });
  // Writing paths stay restricted to the space
  await assert.rejects(s.read('../src/Gutschrift.cs'), code('invalid-path'));
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

// Symbolic links: reading up to the Git root, writing only inside the docs, nothing through a link that leads out
{
  const top = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-links-'));
  const docs = path.join(top, 'repo', 'docs'), away = path.join(top, 'away');
  const s = fsStorage(docs);
  const there = (p: string) => fs.lstat(p).then(() => true, () => false);
  try {
    for (const d of [path.join(top, 'repo', '.git'), path.join(top, 'repo', 'assets'), path.join(docs, 'real'), away]) await fs.mkdir(d, { recursive: true });
    await fs.writeFile(path.join(top, 'repo', '.git', 'config'), 'secret');
    await fs.writeFile(path.join(top, 'repo', 'assets', 'logo.svg'), '<svg/>');
    await fs.writeFile(path.join(docs, 'real', 'page.md'), 'page');
    await fs.writeFile(path.join(away, 'secret.md'), 'secret');
    const link = (target: string, name: string) => fs.symlink(target, path.join(docs, name));
    await link(path.join(away, 'secret.md'), 'file.md');
    await link(away, 'folder');
    await link(path.join(away, 'new.md'), 'nowhere.md');
    await link('../.git', 'git');
    await link('../assets', 'assets');
    await link('real/page.md', 'inside.md');

    for (const p of ['file.md', 'folder/secret.md', 'git/config']) {
      await assert.rejects(s.read(p), code('invalid-path'), `read ${p}`);
      await assert.rejects(s.readBytes(p), code('invalid-path'), `readBytes ${p}`);
      await assert.rejects(s.readRepoFile!(p), code('invalid-path'), `readRepoFile ${p}`);
    }
    await assert.rejects(s.read('nowhere.md'), code('not-found'));
    for (const p of ['file.md', 'folder/secret.md', 'folder/new.md', 'folder/deep/new.md', 'nowhere.md', 'git/hooks/pre-commit', 'assets/logo.svg', 'assets/new.svg']) {
      await assert.rejects(s.write(p, 'x'), code('invalid-path'), `write ${p}`);
      await assert.rejects(s.writeBytes(p, new Uint8Array([1])), code('invalid-path'), `writeBytes ${p}`);
    }
    await assert.rejects(s.mkdir('folder/new'), code('invalid-path'));
    await assert.rejects(s.remove('folder/secret.md'), code('invalid-path'));
    await assert.rejects(s.rename('folder/secret.md', 'taken.md'), code('invalid-path'));
    await assert.rejects(s.rename('real/page.md', 'folder/page.md'), code('invalid-path'));
    assert.deepEqual(await fs.readdir(away), ['secret.md']);
    assert.equal(await fs.readFile(path.join(away, 'secret.md'), 'utf8'), 'secret');
    assert.deepEqual(await fs.readdir(path.join(top, 'repo', '.git')), ['config']);

    // Links that stay inside keep working: reading in the repo, writing in the docs (the link stays, its target changes)
    assert.equal(await s.read('assets/logo.svg'), '<svg/>');
    await s.write('inside.md', 'changed');
    assert.equal(await fs.readFile(path.join(docs, 'real', 'page.md'), 'utf8'), 'changed');
    assert.ok((await fs.lstat(path.join(docs, 'inside.md'))).isSymbolicLink());
    // Deleting and renaming mean the link itself, never what it points to
    await s.rename('file.md', 'other.md');
    await s.remove('other.md');
    await s.remove('folder');
    assert.ok(!await there(path.join(docs, 'other.md')) && !await there(path.join(docs, 'folder')));
    assert.ok(await there(path.join(away, 'secret.md')));

    // The docs folder itself is not deleted through a link either
    await link('..', 'up');
    await assert.rejects(s.remove('up/docs'), code('invalid-path'));
    await assert.rejects(s.rename('up/docs', 'up/gone'), code('invalid-path'));

    // The docs folder itself may be a link that the user made …
    await fs.symlink(away, path.join(top, 'my-docs'));
    const mine = fsStorage(path.join(top, 'my-docs'));
    assert.equal(await mine.read('secret.md'), 'secret');
    await mine.write('deep/new.md', 'new');
    assert.equal(await fs.readFile(path.join(away, 'deep', 'new.md'), 'utf8'), 'new');
    await fs.symlink(path.join(top, 'repo', 'docs'), path.join(top, 'repo-docs'));
    assert.equal(await fsStorage(path.join(top, 'repo-docs')).read('assets/logo.svg'), '<svg/>', 'the repo is that of the real folder');
    await fs.symlink('docs', path.join(top, 'repo', 'documentation'));
    assert.equal(await fsStorage(path.join(top, 'repo', 'documentation')).read('real/page.md'), 'changed');
    // … but one that a repo brings must not lead out of it: into .git, a folder outside or another repo
    await fs.mkdir(path.join(top, 'other', '.git'), { recursive: true });
    await fs.writeFile(path.join(top, 'other', 'secret.md'), 'secret');
    for (const [name, target, file] of [['a', '.git', 'config'], ['b', away, 'secret.md'], ['c', '../other', 'secret.md']]) {
      await fs.symlink(target, path.join(top, 'repo', name));
      const bad = fsStorage(path.join(top, 'repo', name));
      await assert.rejects(bad.read(file), code('invalid-path'), `read through ${name}`);
      await assert.rejects(bad.write('new.md', 'x'), code('invalid-path'), `write through ${name}`);
      // … nor through a link of the user that leads to it, at its end or in the middle
      await fs.symlink(path.join(top, 'repo', name), path.join(top, 'chain'));
      await assert.rejects(fsStorage(path.join(top, 'chain')).read(file), code('invalid-path'), `chain to ${name}`);
      await fs.unlink(path.join(top, 'chain'));
      await fs.symlink(path.join(top, 'repo'), path.join(top, 'work'));
      await assert.rejects(fsStorage(path.join(top, 'work', name)).read(file), code('invalid-path'), `${name} in a linked repo`);
      await fs.unlink(path.join(top, 'work'));
      await fs.unlink(path.join(top, 'repo', name));
    }
    // A linked projects folder is no problem
    await fs.symlink(top, path.join(away, 'projects'));
    assert.equal(await fsStorage(path.join(away, 'projects', 'repo', 'docs')).read('real/page.md'), 'changed');

    // A link to a file that does not exist yet: inside the docs it is created, the link stays
    await link('later.md', 'early.md');
    await s.write('early.md', 'text');
    assert.equal(await fs.readFile(path.join(docs, 'later.md'), 'utf8'), 'text');
    assert.ok((await fs.lstat(path.join(docs, 'early.md'))).isSymbolicLink());

    // If the docs are the root of the repo, .git is off limits as well, in any spelling
    const whole = fsStorage(path.join(top, 'repo'));
    await assert.rejects(whole.read('.git/config'), code('invalid-path'));
    await assert.rejects(whole.write('.git/hooks/pre-commit', 'x'), code('invalid-path'));
    for (const p of ['.GIT', '.git.', '.git ', '.git::$INDEX_ALLOCATION', 'git~1', '.g\u200cit']) {
      await assert.rejects(whole.write(`${p}/hooks/pre-commit`, 'x'), code('invalid-path'), p);
      await assert.rejects(whole.mkdir(p), code('invalid-path'), p);
      await assert.rejects(whole.remove(p), code('invalid-path'), p);
      await assert.rejects(whole.rename(p, 'x'), code('invalid-path'), p);
    }
    await whole.write('.gitignore', 'x');
    await whole.write('..notes.md', 'x');
  } finally {
    await fs.rm(top, { recursive: true, force: true });
  }
}

const plain = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-plain-'));
try {
  await fs.mkdir(path.join(plain, 'docs'));
  await fs.writeFile(path.join(plain, 'code.txt'), 'x');
  const s = fsStorage(path.join(plain, 'docs'));
  // Only meaningful if the temp directory itself is not in a Git repo
  const { gitRoot } = await import('../server/storage/fsStorage');
  if (!gitRoot(plain)) await assert.rejects(s.readRepoFile!('../code.txt'), code('invalid-path'));
} finally {
  await fs.rm(plain, { recursive: true, force: true });
}

// HTTP: PUT /api/raw writes bytes, reports the echo as own, rejects too large files and breakouts
{
  const http = await import('node:http');
  const { docsHandler, MAX_RAW } = await import('../server/docsApi');
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-raw-'));
  const h = docsHandler(fsStorage(d));
  const server = http.createServer((req, res) => h.handle(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const events: { path: string; own: boolean }[] = [];
    h.onChange((e) => events.push(e));
    await new Promise((r) => setTimeout(r, 300));
    const bytes = new Uint8Array([1, 2, 3, 250]);
    let r = await fetch(`${base}/api/raw?path=${encodeURIComponent('Seite/datei.bin')}`, { method: 'PUT', body: bytes });
    assert.equal(r.status, 200);
    assert.deepEqual(new Uint8Array(await fs.readFile(path.join(d, 'Seite', 'datei.bin'))), bytes);
    r = await fetch(`${base}/files/Seite/datei.bin`);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), bytes);
    const files = (await (await fetch(`${base}/api/files`)).json()).files as { path: string; size?: number }[];
    assert.equal(files.find((f) => f.path === 'Seite/datei.bin')?.size, 4);
    for (let i = 0; i < 30 && !events.some((e) => e.path === 'Seite/datei.bin'); i++) await new Promise((res) => setTimeout(res, 100));
    assert.ok(events.some((e) => e.path === 'Seite/datei.bin' && e.own), `echo missing: ${JSON.stringify(events)}`);
    r = await fetch(`${base}/api/raw?path=${encodeURIComponent('../raus.bin')}`, { method: 'PUT', body: bytes });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/api/raw?path=`, { method: 'PUT', body: bytes });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/api/raw?path=gross.bin`, { method: 'PUT', body: new Uint8Array(MAX_RAW + 1) }).catch(() => null);
    if (r) assert.equal(r.status, 413);
    assert.ok(!(await fs.readdir(d)).includes('gross.bin'));
    // PDF gets the right type (embedded in the browser viewer)
    await fs.writeFile(path.join(d, 'h.pdf'), '%PDF-1.4');
    assert.equal((await fetch(`${base}/files/h.pdf`)).headers.get('content-type'), 'application/pdf');
  } finally {
    h.close();
    server.closeAllConnections?.();
    await new Promise((res) => server.close(res));
    await fs.rm(d, { recursive: true, force: true });
  }
}

console.log('storage: ok');
