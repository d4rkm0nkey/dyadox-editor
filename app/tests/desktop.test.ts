// The TypeScript side of the desktop app (desktop/) with a stand-in for Rust: line endings and encoding, conflicts, several
// changes in one step, neighbours of a single file. What Rust does is tested in desktop/src-tauri/tests, both together in
// desktop/tests/ui.test.ts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { desktopBackend } from '../desktop/backend';
import type { Bridge } from '../desktop/bridge';
import { nativeFile, nativeMessages } from '../desktop/i18n/export';
import { de, en } from '../desktop/i18n/messages';
import '../desktop/i18n/index';
import { setLocale } from '../src/core/i18n/index';

setLocale('en');
const desktop = path.join(import.meta.dirname, '../desktop');

// --- texts and commands fit together ---------------------------------------------------------------

const holes = (s: string) => [...s.matchAll(/\{\w+\}/g)].map(String).sort().join();
for (const [key, text] of Object.entries(en)) assert.equal(holes(de[key as keyof typeof en] as string), holes(text), `placeholders of ${key}`);
assert.equal(fs.readFileSync(nativeFile, 'utf8'), nativeMessages(), 'messages.json is out of date: npm run desktop:messages');
const rust = fs.readdirSync(path.join(desktop, 'src-tauri/src')).map((f) => fs.readFileSync(path.join(desktop, 'src-tauri/src', f), 'utf8')).join('\n');
const native = Object.keys((JSON.parse(nativeMessages()) as { en: object }).en);
for (const key of native) assert.ok(rust.includes(`"${key}"`), `${key} is used by Rust`);
for (const [, key] of rust.matchAll(/"((?:menu|native)[A-Z]\w+)"/g)) assert.ok(native.includes(key), `${key} has a text`);

const ts = ['backend.ts', 'document.ts', 'question.ts', 'main.ts', 'webview.ts', 'start/index.ts', 'start/StartWindow.vue'].map((f) => fs.readFileSync(path.join(desktop, f), 'utf8')).join('\n');
const called = new Set([...ts.matchAll(/(?:\binvoke|\bcall|\bact)(?:<[^(]*>)?\(\s*'(\w+)'/g)].map((m) => m[1]));
const declared = new Set([...fs.readFileSync(path.join(desktop, 'src-tauri/build.rs'), 'utf8').matchAll(/"(\w+)"/g)].map((m) => m[1]));
const allowed = new Set(['start', 'document'].flatMap((c) => (JSON.parse(fs.readFileSync(path.join(desktop, `src-tauri/capabilities/${c}.json`), 'utf8')) as { permissions: string[] }).permissions)
  .filter((p) => !p.includes(':')).map((p) => p.replace(/^allow-/, '').replaceAll('-', '_')));
assert.ok(called.size > 20);
for (const c of called) assert.ok(declared.has(c) && allowed.has(c), `${c} is declared and allowed`);
for (const c of declared) assert.ok(called.has(c), `${c} is used`);

// --- a stand-in for Rust ------------------------------------------------------------------------------

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const bytes = (s: string) => new TextEncoder().encode(s);
class Fake implements Bridge {
  files = new Map<string, Uint8Array>();
  protected = new Set<string>();
  broken = new Map<string, string>();
  calls: [string, unknown][] = [];
  shown: string[] = [];
  emit: (batch: unknown) => void = () => {};
  stopped = false;
  constructor(files: Record<string, string | Uint8Array>) { for (const [p, c] of Object.entries(files)) this.files.set(p, typeof c === 'string' ? bytes(c) : c); }
  text(p: string) { return Buffer.from(this.files.get(p)!).toString('latin1'); }
  record(p: string) { const b = this.files.get(p)!; return Buffer.concat([Buffer.from([this.protected.has(p) ? 0 : 1]), Buffer.from(sha(b), 'hex'), b]); }
  async invoke<T>(command: string, args?: unknown): Promise<T> {
    this.calls.push([command, args]);
    const a = args as Record<string, never>;
    const fail = (code: string) => { throw { code, path: a.path, detail: '' }; };
    const answer = (): unknown => {
      switch (command) {
        case 'read_text': if (this.broken.has(a.path)) fail(this.broken.get(a.path)!); return this.files.has(a.path) ? new Uint8Array(this.record(a.path)).buffer : fail('not-found');
        case 'read_texts': return new Uint8Array(Buffer.concat([...this.files.keys()].flatMap((p) => {
          const r = this.record(p); const n = Buffer.alloc(4); const l = Buffer.alloc(4);
          n.writeUInt32LE(Buffer.byteLength(p)); l.writeUInt32LE(r.length - 33);
          return [n, Buffer.from(p), l, r];
        }))).buffer;
        case 'write_text': {
          if (this.broken.has(a.path)) fail(this.broken.get(a.path)!);
          const now = this.files.get(a.path);
          if ((now ? sha(now) : null) !== a.version) return { conflict: true, current: now ? sha(now) : null };
          this.files.set(a.path, bytes(a.text));
          return { version: sha(this.files.get(a.path)!), large: (a.text as string).startsWith('LARGE') };
        }
        case 'apply': {
          const versions: Record<string, string> = {};
          const list = a.changes as { op: string; from: string; to: string; path: string; text: string }[];
          if (list.some((c) => c.op === 'remove' && c.path === 'x.md')) throw { code: 'trash', path: 'x.md', detail: 'full' };
          for (const c of list) {
            if (c.op === 'rename') for (const [p, b] of [...this.files]) if (p === c.from || p.startsWith(c.from + '/')) { this.files.delete(p); this.files.set(c.to + p.slice(c.from.length), b); }
            if (c.op === 'remove') this.files.delete(c.path);
            if (c.op === 'write') { this.files.set(c.path, bytes(c.text)); versions[c.path] = sha(this.files.get(c.path)!); }
          }
          return versions;
        }
        case 'remove': for (const p of [...this.files.keys()]) if (p === a.path || p.startsWith(a.path + '/')) this.files.delete(p); return null;
        case 'show_neighbours': { const fresh = (a.paths as string[]).filter((p) => this.files.has(p) && !this.shown.includes(p)); this.shown.push(...fresh); return fresh.length > 0; }
        case 'list_files': return { root: 'docs', truncated: false, files: [...this.files.keys()].filter((p) => !this.shown.length || this.shown.includes(p) || !p.includes('/')).map((p) => ({ path: p, type: 'file' })) };
        default: return null;
      }
    };
    return answer() as T;
  }
  async listen<T>(_: string, on: (p: T) => void) { this.emit = on as never; return () => { this.stopped = true; }; }
}
const make = (files: Record<string, string | Uint8Array>, only?: string, more = {}) => {
  const fake = new Fake(files);
  return { fake, b: desktopBackend({ bridge: fake, only, files: 'dyadox-file://localhost/', ...more }) };
};

// Line endings and byte order mark: the editor sees plain text, the file keeps its form
{
  const { fake, b } = make({ 'a.md': '\uFEFFone\r\ntwo\r\n' });
  const f = await b.readText('a.md');
  assert.equal(f!.text, 'one\ntwo\n');
  assert.equal(f!.version, sha(bytes('\uFEFFone\r\ntwo\r\n')));
  const done = await b.writeText('a.md', 'one\n2\n', { version: f!.version, exists: true });
  assert.deepEqual(done, { ok: true, version: sha(bytes('\uFEFFone\r\n2\r\n')) });
  assert.equal(Buffer.from(fake.files.get('a.md')!).toString(), '\uFEFFone\r\n2\r\n');
  // Also after a rename in one step with the change
  await b.apply!([{ op: 'rename', from: 'a.md', to: 'sub/b.md' }, { op: 'write', path: 'sub/b.md', text: 'x\ny\n', version: sha(bytes('x')) }] as never);
  assert.equal(Buffer.from(fake.files.get('sub/b.md')!).toString(), '\uFEFFx\r\ny\r\n');
  // And if the step fails, the form still belongs to the old name
  await assert.rejects(b.apply!([{ op: 'rename', from: 'sub/b.md', to: 'c.md' }, { op: 'remove', path: 'x.md' }] as never), /trash: full/);
  const g = await b.readText('sub/b.md');
  await b.writeText('sub/b.md', 'z\n', { version: g!.version, exists: true });
  assert.equal(Buffer.from(fake.files.get('sub/b.md')!).toString(), '\uFEFFz\r\n');
  assert.equal(await b.readText('missing.md'), null);
}

// Reading only: with the reason, and never written
{
  let changes = 0;
  const { fake, b } = make({ 'mixed.md': 'a\r\nb\n', 'latin.md': Uint8Array.of(0x63, 0xe9, 0x0a), 'fixed.md': 'x\n', 'ok.md': 'x\n' }, undefined, { onLock: () => { changes++; } });
  fake.protected.add('fixed.md');
  const all = await b.readTexts();
  assert.equal(all.length, 4);
  assert.deepEqual(['mixed.md', 'latin.md', 'fixed.md', 'ok.md'].map((p) => b.lockOf(p)), ['mixed-eol', 'encoding', 'file', null]);
  assert.equal(changes, 3);
  await assert.rejects(b.writeText('mixed.md', 'x', { version: 'x', exists: true }), /line endings/);
  await assert.rejects(b.apply!([{ op: 'write', path: 'fixed.md', text: 'y' }] as never), /fixed\.md: .*write-protected/);
  assert.ok(!fake.calls.some(([c]) => c === 'write_text' || c === 'apply'));
  fake.protected.clear();
  await b.readText('fixed.md');
  assert.equal(b.lockOf('fixed.md'), null);
}

// A page that could only be read is deleted: a new one under the same name is an ordinary file
for (const together of [false, true]) {
  const { fake, b } = make({ 'mixed.md': 'a\r\nb\n', 'd/latin.md': Uint8Array.of(0x63, 0xe9, 0x0a), 'crlf.md': 'a\r\n' });
  await b.readTexts();
  const paths = ['mixed.md', 'd/latin.md', 'crlf.md'];
  if (together) await b.apply!(paths.map((path) => ({ op: 'remove' as const, path })));
  else for (const path of ['mixed.md', 'd', 'crlf.md']) await b.remove(path);
  for (const path of paths) {
    assert.equal(b.lockOf(path), null, path);
    assert.ok((await b.writeText(path, 'one\ntwo\n', { exists: false })).ok, path);
    assert.equal(fake.text(path), 'one\ntwo\n', `${path} has no form of the old file`);
  }
}

// A rename touches links in pages that can only be read: asked with their names, then without them or not at all
{
  const asked: string[][] = [], left: string[][] = [], seen: string[] = [];
  let answer = false;
  const files = { 'a.md': 'a\n', 'mixed.md': '[a](a.md)\r\n\n', 'ok.md': '[a](a.md)\n' };
  const { fake, b } = make(files, undefined, {
    askLockedLinks: (pages: { path: string; reason: string }[]) => { asked.push(pages.map((p) => `${p.path}: ${p.reason}`)); return Promise.resolve(answer); },
    onLinksLeft: (paths: string[]) => { left.push(paths); },
  });
  b.subscribe({ file: (e) => seen.push(`${e.event} ${e.path}`), reset: () => {} });
  await b.readTexts();
  const changes = [{ op: 'rename', from: 'a.md', to: 'n.md' }, { op: 'write', path: 'mixed.md', text: '[a](n.md)\n\n' }, { op: 'write', path: 'ok.md', text: '[a](n.md)\n' }] as never;
  await assert.rejects(b.apply!(changes), /Nothing was renamed/);
  assert.match(asked[0].join(), /^mixed\.md: .*line endings/);
  assert.ok(fake.files.has('a.md') && !fake.calls.some(([c]) => c === 'apply'));
  answer = true;
  (globalThis as { window?: unknown }).window ??= globalThis;
  const { versions } = await b.apply!(changes);
  assert.deepEqual(Object.keys(versions), ['ok.md']);
  assert.deepEqual([fake.files.has('n.md'), fake.text('ok.md'), fake.text('mixed.md')], [true, '[a](n.md)\n', files['mixed.md']]);
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual([seen, left], [['change mixed.md'], [['mixed.md']]], 'the editor reads that page again');
  // Nobody to ask: it fails, with the name
  const other = make(files).b;
  await other.readTexts();
  await assert.rejects(other.apply!(changes), /^Error: mixed\.md: .*line endings/);
}

// While the person thinks about that question nothing has been renamed yet: a save under the old name keeps the form of the file
for (const yes of [false, true]) {
  let during = () => Promise.resolve();
  const { fake, b } = make({ 'a.md': 'a\r\n', 'mixed.md': '[a](a.md)\r\n\n' }, undefined, { askLockedLinks: () => during().then(() => yes) });
  await b.readTexts();
  const version = sha(bytes('a\r\n'));
  during = async () => { assert.ok((await b.writeText('a.md', 'b\n', { version, exists: true })).ok); };
  const locked = sha(bytes('[a](a.md)\r\n\n'));
  const run = b.apply!([{ op: 'rename', from: 'a.md', to: 'n.md' }, { op: 'write', path: 'mixed.md', text: '[a](n.md)\n\n', version: locked }]);
  if (yes) assert.deepEqual((await run).versions, { 'mixed.md': locked }, 'every page has a version, also one left as it is');
  else await assert.rejects(run, /Nothing was renamed/);
  const name = yes ? 'n.md' : 'a.md';
  assert.equal(fake.text(name), 'b\r\n');
  assert.ok((await b.writeText(name, 'c\n', { version: sha(bytes('b\r\n')), exists: true })).ok);
  assert.equal(fake.text(name), 'c\r\n');
}

// A rename says which pages could not be looked at. Not without a rename, and not once they can be read
{
  const said: string[][][] = [];
  const { fake, b } = make({ 'a.md': 'a\n', 'b.md': 'b\n', 'x.png': 'x' }, undefined, { onLinksLeft: (...all: string[][]) => { said.push(all); } });
  const wait = () => new Promise((r) => { setTimeout(r, 150); });
  for (const p of ['b.md', 'x.png']) { fake.broken.set(p, 'no-access'); await assert.rejects(b.readText(p)); }
  await b.apply!([{ op: 'write', path: 'a.md', text: 'a2\n' }]);
  await wait();
  assert.deepEqual(said, []);
  await b.apply!([{ op: 'rename', from: 'a.md', to: 'n.md' }]);
  await b.apply!([{ op: 'rename', from: 'b.md', to: 'd/c.md' }]);
  await wait();
  assert.deepEqual(said, [[[], ['b.md']], [[], ['d/c.md']]]);
  fake.broken.clear();
  await b.readText('d/c.md');
  await b.apply!([{ op: 'rename', from: 'n.md', to: 'a.md' }]);
  await wait();
  assert.equal(said.length, 2);
}

// Grown over the limit: said once
{
  const said: string[] = [];
  const { b } = make({}, undefined, { onLarge: (p: string) => { said.push(p); } });
  for (const text of ['small', 'LARGE 1', 'LARGE 2']) await b.writeText(`${text.slice(0, 5)}.md`, text, { exists: false });
  await b.writeText('LARGE.md', 'LARGE 3', { version: sha(bytes('LARGE 1')), exists: true });
  assert.deepEqual(said, ['LARGE.md']);
}

// A conflict is an answer, not an error. Without a version the file must be new, whatever the editor's list says
{
  const { fake, b } = make({ 'a.md': 'theirs\n' });
  for (const base of [{ version: sha(bytes('old\n')), exists: true }, { exists: false }, { exists: true }]) {
    const r = await b.writeText('a.md', 'mine\n', base);
    assert.ok(!r.ok && r.conflict && r.current === sha(bytes('theirs\n')));
    assert.equal(fake.text('a.md'), 'theirs\n');
  }
  assert.ok((await b.writeText('new.md', 'mine\n', { exists: false })).ok);
}

// Only a file that does not exist reads as null. Everything else says why, without the name: the editor adds that
{
  const { fake, b } = make({ 'a.md': 'a\n' });
  for (const [code, text] of [['too-large', /^it is larger than 5 MB/], ['no-access', /^you have no permission/], ['gone', /^the folder is no longer there/], ['outside', /^its link leads out/], ['io', /^the system reports/]] as const) {
    fake.broken.set('a.md', code);
    await assert.rejects(b.readText('a.md'), (e: Error) => text.test(e.message), code);
  }
  fake.broken.clear();
  assert.equal((await b.readText('a.md'))!.text, 'a\n');
  assert.equal(await b.readText('no.md'), null);
  // The same for saving
  for (const [code, text] of [['read-only', 'the file is write-protected'], ['full', 'the disk is full. The file is as it was before.']]) {
    fake.broken.set('a.md', code);
    await assert.rejects(b.writeText('a.md', 'b\n', { exists: true }), (e: Error) => e.message === text);
  }
}

// A single file: neighbours through its views
{
  const { fake, b } = make({
    'n.markdown': '![](pic.png)\n\n![](n/v.viz)\n\n[other](other.md)\n', 'pic.png': 'p', 'n/v.viz': '<div><img src="deep.png"></div>', 'n/deep.png': 'd', 'n/v/layout.json': '{}', 'other.md': 'x',
  }, 'n.markdown');
  const list = await b.listFiles();
  assert.ok(list.files.some((f) => f.path === 'n.markdown'));
  assert.ok(['pic.png', 'n/v.viz', 'n/v/layout.json'].every((p) => fake.shown.includes(p)), fake.shown.join());
  const f = await b.readText('n.markdown');
  await b.writeText('n.markdown', f!.text + '\nmore', { version: f!.version, exists: true });
  assert.match(fake.text('n.markdown'), /more$/);
  assert.equal(fake.files.has('n.md'), false);
  // Events are passed on, also a reset
  const seen: unknown[] = [];
  const stop = b.subscribe({ file: (e) => seen.push([e.event, e.path, e.own]), reset: () => seen.push('reset') });
  await new Promise((r) => { setTimeout(r, 10); });
  fake.emit({ events: [{ event: 'change', path: 'n.markdown', version: 'v' }, { event: 'add', path: 'pic.png' }], reset: true });
  assert.deepEqual(seen, [['change', 'n.markdown', false], ['add', 'pic.png', false], 'reset']);
  stop();
  assert.ok(fake.stopped);
  assert.equal(b.fileUrl('a b/c#d?.png'), 'dyadox-file://localhost/a%20b/c%23d%3F.png');
  assert.equal(b.service, undefined, 'no AI, no Git');
}

console.log('desktop: all tests passed');
