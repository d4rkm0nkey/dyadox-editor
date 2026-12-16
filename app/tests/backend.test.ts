// The store talks to its files only through a Backend (src/core/backend.ts). A backend with versions (as a server
// that keeps docs in a database) gets the version a save is based on and turns a change by someone else into a
// conflict; the editor keeps its own text and can save over the other version on purpose. Events with the loaded
// version fetch nothing, `reset` reads everything again, resetStore() forgets the files of the last mount.
// The editor knows no particular server: no address of one in src/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Backend, Change, FileEvent, WriteBase } from '../src/core/backend';

(globalThis as { window?: unknown }).window ??= globalThis;

const { setBackend } = await import('../src/core/backend');
const store = await import('../src/core/store');

/** In-memory backend with versions: every write makes a new one, a write based on an old one is a conflict. */
function memoryBackend() {
  const files = new Map<string, { text: string; version: string }>();
  let n = 0;
  const writes: { path: string; base: WriteBase }[] = [];
  let reads = 0;
  let on: { file(e: FileEvent): void; reset(): void } | null = null;
  const put = (path: string, text: string) => {
    const version = `v${++n}`;
    files.set(path, { text, version });
    return version;
  };
  const backend: Backend = {
    fileUrl: (p) => `/files/${p}`,
    listFiles: async () => ({ root: 'mem', files: [...files.keys()].map((p) => ({ path: p, type: 'file' as const })) }),
    readText: async (p) => { reads++; const f = files.get(p); return f ? { ...f } : null; },
    async writeText(p, text, base) {
      writes.push({ path: p, base });
      const f = files.get(p);
      if (f ? base.version !== f.version : base.exists) return { ok: false, conflict: true, current: f?.version, message: 'conflict' };
      return { ok: true, version: put(p, text) };
    },
    writeRaw: async () => {},
    remove: async (p) => { files.delete(p); },
    rename: async (a, b) => { const f = files.get(a)!; files.delete(a); files.set(b, f); },
    mkdir: async () => {},
    subscribe(handlers) { on = handlers; return () => { on = null; }; },
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [] }), save: async () => {} },
  };
  return { backend, files, writes, put, reads: () => reads, emit: () => on };
}

const mem = memoryBackend();
setBackend(mem.backend);
mem.put('Start.md', '# Start\n');

await store.loadFiles();
assert.deepEqual(store.state.files.map((f) => f.path), ['Start.md']);
assert.equal(await store.getText('Start.md'), '# Start\n');

// A save sends the version it is based on
store.setText('Start.md', '# Start\n\nMine.\n', 'test');
await store.saveNow('Start.md');
assert.deepEqual(mem.writes.at(-1), { path: 'Start.md', base: { version: 'v1', exists: true } });
assert.equal(mem.files.get('Start.md')!.text, '# Start\n\nMine.\n');

// Someone else saves in between: conflict, the own text stays, the button saves over their version
mem.put('Start.md', '# Start\n\nTheirs.\n');
store.setText('Start.md', '# Start\n\nMine, again.\n', 'test');
await store.saveNow('Start.md');
assert.equal(mem.files.get('Start.md')!.text, '# Start\n\nTheirs.\n', 'not overwritten');
assert.equal(store.getCached('Start.md'), '# Start\n\nMine, again.\n', 'own text kept');
assert.ok(store.state.noticeAction, 'offers to save anyway');
store.state.noticeAction!.run();
await new Promise((r) => setTimeout(r, 0));
assert.equal(mem.writes.at(-1)!.base.version, 'v3', 'saved over their version on purpose');
assert.equal(mem.files.get('Start.md')!.text, '# Start\n\nMine, again.\n');
store.state.notice = '';
store.state.noticeAction = null;

// A new file may only be created
await store.createFile('Neu.md', '# Neu\n');
assert.deepEqual(mem.writes.at(-1), { path: 'Neu.md', base: { version: undefined, exists: false } });

// Events: the loaded version fetches nothing, another one loads the new text
const stop = store.connectEvents(() => true);
const events = mem.emit()!;
const before = mem.reads();
events.file({ event: 'change', path: 'Start.md', own: false, version: mem.files.get('Start.md')!.version });
await new Promise((r) => setTimeout(r, 0));
assert.equal(mem.reads(), before, 'same version: nothing fetched');
const v = mem.put('Start.md', '# Start\n\nFrom outside.\n');
events.file({ event: 'change', path: 'Start.md', own: false, version: v });
await new Promise((r) => setTimeout(r, 10));
assert.equal(store.getCached('Start.md'), '# Start\n\nFrom outside.\n');

// reset: everything loaded is read again
mem.files.set('Neu.md', { text: '# Neu\n\nMissed.\n', version: 'v99' });
events.reset();
await new Promise((r) => setTimeout(r, 200));
assert.equal(store.getCached('Neu.md'), '# Neu\n\nMissed.\n');
stop();
assert.equal(mem.emit(), null, 'stops following');

// Another set of files: nothing of the last one stays
await store.resetStore();
assert.deepEqual(store.state.files, []);
assert.equal(store.getCached('Start.md'), undefined);
assert.equal(store.state.canUndo, false);

// A backend that applies several changes at once: renaming with links is one call, all or none, and all texts come
// in one request
{
  const { relocate } = await import('../src/core/ops');
  const applied: Change[][] = [];
  let textReads = 0;
  const batch = memoryBackend();
  batch.backend.apply = async (changes) => {
    applied.push(changes);
    const versions: Record<string, string> = {};
    for (const c of changes) {
      if (c.op === 'rename') {
        const f = batch.files.get(c.from)!;
        batch.files.delete(c.from);
        batch.files.set(c.to, f);
      } else {
        if (batch.files.get(c.path)?.version !== c.version) throw new Error('conflict');
        versions[c.path] = batch.put(c.path, c.text);
      }
    }
    return { versions };
  };
  batch.backend.readTexts = async () => { textReads++; return [...batch.files].map(([p, f]) => ({ path: p, ...f })); };
  setBackend(batch.backend);
  batch.put('Ablauf.md', '# Ablauf\n');
  const startVersion = batch.put('Start.md', 'See [Ablauf](Ablauf.md).\n');
  batch.put('Other.md', 'No links.\n');
  await store.loadFiles();
  const readsBefore = batch.reads();

  await relocate([{ from: 'Ablauf.md', to: 'Prozess/Ablauf.md' }]);

  assert.equal(textReads, 1, 'all texts in one request');
  assert.equal(batch.reads(), readsBefore, 'no request per file');
  assert.equal(applied.length, 1, 'one call');
  assert.deepEqual(applied[0], [
    { op: 'rename', from: 'Ablauf.md', to: 'Prozess/Ablauf.md' },
    { op: 'write', path: 'Start.md', text: 'See [Ablauf](Prozess/Ablauf.md).\n', version: startVersion },
  ]);
  assert.equal(store.getCached('Start.md'), 'See [Ablauf](Prozess/Ablauf.md).\n');
  assert.equal(store.getCached('Prozess/Ablauf.md'), '# Ablauf\n');
  assert.equal(batch.writes.length, 0, 'nothing saved file by file');

  // The next save is based on the version the batch returned
  store.setText('Start.md', 'Changed.\n', 'test');
  await store.saveNow('Start.md');
  assert.equal(batch.files.get('Start.md')!.text, 'Changed.\n', 'saved without conflict');
  await store.resetStore();
}

// No particular server in the source: hosts bring their backend (src/lib.ts)
const offenders: string[] = [];
const walk = (dir: string) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|vue)$/.test(e.name) && /\/api\/spaces|X-Dyadox-Client|If-Match/.test(fs.readFileSync(p, 'utf8'))) offenders.push(p);
  }
};
walk('src');
assert.deepEqual(offenders, [], 'server-specific requests belong into a backend of the page that embeds the editor');

console.log('backend: ok');
