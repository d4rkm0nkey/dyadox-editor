// Typing, and changes by others, while the store (core/store.ts, core/ops.ts) is busy with the same files: moving them,
// reading them again, loading the other version. One case for each thing that went wrong once; storeRandom.test.ts mixes them.
import assert from 'node:assert/strict';

(globalThis as { window?: unknown }).window = globalThis;
const S = await import('../src/core/store');
const O = await import('../src/core/ops');
const L = await import('../src/core/lock');
const { setBackend } = await import('../src/core/backend');
type Backend = Parameters<typeof setBackend>[0];
type Listener = Parameters<Backend['subscribe']>[0];
type Conflict = Parameters<NonNullable<Parameters<typeof S.setConflictSink>[0]>>[0];

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** Longer than the store waits before it saves. */
const saved = async () => { await sleep(420); await S.flushAll(); };

interface World {
  disk: Record<string, string>; slow: { read: number; write: number; rename: number }; failReads: number; asked: Conflict[]; sent: string[];
  outside(p: string, text: string): void; tell(p: string, event?: 'change' | 'unlink' | 'add'): void;
}
const failed: string[] = [];
async function given(name: string, o: { files: Record<string, string>; versions?: boolean; apply?: boolean }, test: (w: World) => Promise<void>) {
  const v: Record<string, number> = {};
  let on: Listener | null = null, n = 0;
  const w: World = {
    disk: { ...o.files }, slow: { read: 0, write: 0, rename: 0 }, failReads: 0, asked: [], sent: [],
    outside(p, text) { w.disk[p] = text; v[p] = ++n; },
    tell(p, event = 'change') { on?.file({ event, path: p, own: false, ...(event === 'unlink' ? {} : mark(p)) }); },
  };
  for (const p of Object.keys(w.disk)) v[p] = ++n;
  const mark = (p: string) => (o.versions ? { version: String(v[p]) } : {});
  const rename = (from: string, to: string) => {
    for (const p of Object.keys(w.disk)) if (p === from || p.startsWith(`${from}/`)) {
      const np = to + p.slice(from.length);
      w.disk[np] = w.disk[p]; v[np] = v[p];
      delete w.disk[p]; delete v[p];
    }
  };
  setBackend({
    fileUrl: (p: string) => p,
    listFiles: async () => ({ root: 'x', files: [...new Set(Object.keys(w.disk).filter((p) => p.includes('/')).map((p) => p.slice(0, p.lastIndexOf('/'))))].map((path) => ({ path, type: 'dir' as const }))
      .concat(Object.keys(w.disk).map((path) => ({ path, type: 'file' as never }))) }),
    async readText(p: string) {
      const got = p in w.disk ? { text: w.disk[p], ...mark(p) } : null;
      if (w.slow.read) await sleep(w.slow.read);
      if (w.failReads) { w.failReads--; throw new Error('busy'); }
      return got;
    },
    async writeText(p: string, text: string, base: { version?: string; exists: boolean }) {
      w.sent.push(p);
      await sleep(w.slow.write);
      if (o.versions && (p in w.disk ? base.version !== String(v[p]) : base.exists)) return { ok: false as const, conflict: true as const, current: p in w.disk ? String(v[p]) : undefined, message: 'changed' };
      w.outside(p, text);
      return { ok: true as const, ...mark(p) };
    },
    async rename(a: string, b: string) { await sleep(w.slow.rename); rename(a, b); },
    ...(o.apply ? { async apply(changes: { op: string; from: string; to: string; path: string; text: string }[]) {
      await sleep(w.slow.rename);
      const versions: Record<string, string> = {};
      for (const c of changes) if (c.op === 'rename') rename(c.from, c.to); else { w.outside(c.path, c.text); if (o.versions) versions[c.path] = String(v[c.path]); }
      return { versions };
    } } : {}),
    remove: async (p: string) => { await sleep(w.slow.rename); delete w.disk[p]; }, mkdir: async () => {}, writeRaw: async () => {},
    subscribe: (l: Listener) => { on = l; return () => { on = null; }; }, prefs: {}, keyBindings: {},
  } as unknown as Backend);
  S.dropUnsaved();
  await S.resetStore();
  L.setReadOnly(null);
  S.setConflictSink((c) => w.asked.push(c));
  await S.loadFiles();
  await S.loadAllTexts();
  const stop = S.connectEvents(() => true);
  try { await test(w); } catch (e) { failed.push(name); console.log(`  FAILED ${name}\n    ${(e as Error).message.split('\n').slice(0, 14).join('\n    ')}`); }
  stop();
}
const type = (p: string, text: string) => S.setText(p, S.getCached(p)! + text);

for (const versions of [true, false]) for (const apply of [true, false]) {
  const how = `${versions ? 'versions' : 'no versions'}, ${apply ? 'apply' : 'single renames'}`;
  const links = { 'A.md': '[b](B.md)\n', 'B.md': 'b [a](A.md)\n', 'd/C.md': 'c\n' };
  const move = () => O.relocate([{ from: 'B.md', to: 'd/B.md' }]);

  await given(`move, typing in a page that links to it (${how})`, { files: links, versions, apply }, async (w) => {
    w.slow.rename = 60;
    type('A.md', 'before ');
    const moving = move();
    await sleep(20);
    type('A.md', 'TYPED');
    await moving;
    assert.equal(S.getCached('A.md'), '[b](d/B.md)\nbefore TYPED');
    await saved();
    assert.deepEqual(w.disk, { 'A.md': '[b](d/B.md)\nbefore TYPED', 'd/B.md': 'b [a](../A.md)\n', 'd/C.md': 'c\n' });
    assert.deepEqual(S.pendingFiles(), []);
    // Undo takes the typing back, not the new link
    while (S.state.canUndo) await S.undo();
    assert.equal(S.getCached('A.md'), '[b](d/B.md)\n');
    assert.deepEqual(w.asked, []);
  });

  await given(`move, typing in the moved page (${how})`, { files: links, versions, apply }, async (w) => {
    w.slow.rename = 60;
    const moving = move();
    await sleep(20);
    type('B.md', 'TYPED');
    await moving;
    await saved();
    assert.equal(w.disk['d/B.md'], 'b [a](../A.md)\nTYPED');
    assert.ok(!('B.md' in w.disk));
    await S.undo();
    assert.equal(S.getCached('d/B.md'), 'b [a](../A.md)\n');
  });

  if (!apply) await given(`move, a page with a link is changed by someone else (${how})`, { files: links, versions, apply }, async (w) => {
    w.slow.rename = 60;
    const moving = move();
    await sleep(20);
    w.outside('A.md', '[b](B.md)\nTHEIRS\n');
    w.tell('A.md');
    await moving;
    await saved();
    assert.equal(w.disk['A.md'], '[b](d/B.md)\nTHEIRS\n');
    assert.equal(S.getCached('A.md'), w.disk['A.md']);
  });

  await given(`page and folder renamed, typing in a page in it (${how})`, { files: { 'P.md': 'p\n', 'P/Sub.md': 's\n' }, versions, apply }, async (w) => {
    w.slow.rename = 450;
    const moving = O.relocate([{ from: 'P.md', to: 'Q.md' }, { from: 'P', to: 'Q' }]);
    await sleep(20);
    type('P/Sub.md', 'TYPED');
    await moving;
    await saved();
    assert.deepEqual(w.disk, { 'Q.md': 'p\n', 'Q/Sub.md': 's\nTYPED' });
    assert.ok(!w.sent.includes('P/Sub.md'), 'nothing was saved under the old name');
  });

  await given(`renamed with an open question (${how})`, { files: links, versions, apply }, async (w) => {
    type('A.md', 'MINE');
    w.outside('A.md', 'THEIRS\n');
    await saved();
    assert.equal(w.asked.at(-1)?.path, 'A.md');
    await O.relocate([{ from: 'A.md', to: 'N.md' }]);
    assert.equal(w.disk['N.md'], 'THEIRS\n', 'not replaced by the links');
    assert.equal(w.asked.at(-1)!.path, 'N.md');
    w.asked.at(-1)!.keepMine();
    await saved();
    assert.equal(w.disk['N.md'], '[b](B.md)\nMINE');
  });
}

for (const versions of [true, false]) {
  const how = versions ? 'versions' : 'no versions';

  await given(`changed outside, not readable at first, then typing (${how})`, { files: { 'A.md': 'a\n' }, versions }, async (w) => {
    w.failReads = 1;
    w.outside('A.md', 'THEIRS\n');
    w.tell('A.md');
    await sleep(20);
    type('A.md', 'TYPED');
    await saved();
    assert.equal(w.disk['A.md'], 'THEIRS\n');
    assert.equal(w.asked.length > 0, true);
    assert.deepEqual(S.pendingFiles(), ['A.md']);
  });

  await given(`changed outside, not readable at first (${how})`, { files: { 'A.md': 'a\n' }, versions }, async (w) => {
    w.failReads = 2;
    w.outside('A.md', 'THEIRS\n');
    w.tell('A.md');
    await sleep(1150);
    assert.equal(S.getCached('A.md'), 'THEIRS\n');
  });

  await given(`the other version is loaded, typing goes on (${how})`, { files: { 'A.md': 'one\n' }, versions }, async (w) => {
    type('A.md', 'MINE');
    w.outside('A.md', 'THEIRS\n');
    await saved();
    w.slow.read = 80;
    w.asked.at(-1)!.takeTheirs();
    w.asked.at(-1)!.takeTheirs();
    type('A.md', ' AND ON');
    await sleep(120);
    assert.equal(S.getCached('A.md'), 'THEIRS\n AND ON');
    w.slow.read = 0;
    await saved();
    assert.equal(w.disk['A.md'], 'THEIRS\n AND ON');
    // What was there before can still be had
    await S.undo();
    assert.match(S.getCached('A.md')!, /^one\nMINE/);
  });

  await given(`the other version cannot be read: the question stays (${how})`, { files: { 'A.md': 'one\n' }, versions }, async (w) => {
    type('A.md', 'MINE');
    w.outside('A.md', 'THEIRS\n');
    await saved();
    const before = w.asked.length;
    w.failReads = 1;
    w.asked.at(-1)!.takeTheirs();
    await sleep(20);
    assert.equal(w.asked.length, before + 1);
    assert.equal(S.getCached('A.md'), 'one\nMINE');
  });

  await given(`given up while a save runs: that one still arrives, nothing after it (${how})`, { files: { 'A.md': 'a\n' }, versions }, async (w) => {
    w.slow.write = 100;
    type('A.md', 'SENT');
    const saving = S.flushAll();
    await sleep(20);
    type('A.md', ' NOT SENT');
    S.dropUnsaved();
    await saving;
    await sleep(500);
    assert.equal(w.disk['A.md'], 'a\nSENT');
    assert.deepEqual(S.pendingFiles(), []);
    assert.equal(w.sent.length, 1);
  });

  await given(`deleted while a save of it waits: it does not come back (${how})`, { files: { 'A.md': 'a\n', 'B.md': 'b\n' }, versions }, async (w) => {
    w.slow.rename = 450;
    const removing = S.removePath('A.md');
    type('A.md', 'TYPED');
    await removing;
    await saved();
    assert.deepEqual(w.disk, { 'B.md': 'b\n' });
  });
}

await given('no versions: deleted outside, and nobody told', { files: { 'A.md': 'a\n' } }, async (w) => {
  type('A.md', 'TYPED');
  delete w.disk['A.md'];
  await saved();
  assert.deepEqual(w.disk, {});
  assert.deepEqual(S.pendingFiles(), ['A.md']);
  w.outside('A.md', 'THEIRS\n');
  w.tell('A.md', 'add');
  await sleep(20);
  assert.equal(w.disk['A.md'], 'THEIRS\n');
  assert.equal(w.asked.length, 1);
});

console.log(failed.length ? `storeTyping: FAILED (${failed.length})` : 'storeTyping: ok');
process.exit(failed.length ? 1 : 0);
