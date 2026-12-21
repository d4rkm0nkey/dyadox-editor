// Live editing (src/core/live.ts, src/core/textDiff.ts) against a server simulated in memory that orders changes the
// way a real one does: a push on an old version is `behind`, accepted steps go to every tab, own ones included.
// Messages arrive late and interleaved; tabs lose the connection and type on. In the end every tab has the server's
// text. The store keeps texts and undo: undo takes back only the own change, also after changes of others.
import assert from 'node:assert/strict';
import { ChangeSet, Text } from '@codemirror/state';
import type { Backend } from '../src/core/backend';
import type { LiveConnect, LiveIn, LiveOut } from '../src/core/live';

(globalThis as { window?: unknown }).window ??= globalThis;

const { diffChanges } = await import('../src/core/textDiff');
const { LiveFiles, live } = await import('../src/core/live');
const { setBackend } = await import('../src/core/backend');
const store = await import('../src/core/store');

// ---- a seeded random source, so a failure can be repeated
let seed = 20261220;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const WORDS = ['a', 'Retoure', '\n', ' ', 'ü', '😀', 'Lager\n', '## ', '- ', 'x'];

// ---- textDiff
{
  const cases: [string, string][] = [
    ['', ''], ['', 'a'], ['a', ''], ['a\nb\nc\n', 'a\nB\nc\n'], ['a\nb\nc', 'a\nb\nc\nd'], ['x\n', '\nx\n'],
    ['one 😀 two', 'one 😁 two'], ['a\r\nb', 'a\nb'], ['same\n', 'same\n'],
  ];
  for (let i = 0; i < 600; i++) {
    const a = Array.from({ length: Math.floor(rand() * 12) }, () => pick(WORDS)).join('');
    let b = a;
    for (let k = Math.floor(rand() * 4); k > 0; k--) {
      const at = Math.floor(rand() * (b.length + 1));
      b = rand() < 0.5 ? b.slice(0, at) + pick(WORDS) + b.slice(at) : b.slice(0, at) + b.slice(at + 1 + Math.floor(rand() * 3));
    }
    cases.push([a, b]);
  }
  for (const [a, b] of cases) {
    const c = diffChanges(a, b);
    assert.equal(c.length, a.length);
    assert.equal(c.apply(Text.of(a.split('\n'))).toString(), b, JSON.stringify([a, b]));
    // Never between the two halves of a character
    c.iterChanges((fromA, toA) => {
      for (const p of [fromA, toA]) assert.ok(p === 0 || p === a.length || !(a.charCodeAt(p) >= 0xdc00 && a.charCodeAt(p) <= 0xdfff), `split at ${p} of ${JSON.stringify(a)}`);
    });
  }
  // Two distant changes stay two small ones; a typed word replaces no line
  const page = Array.from({ length: 200 }, (_, i) => `Line ${i}\n`).join('');
  const two = diffChanges(page, page.replace('Line 10\n', 'Line ten\n').replace('Line 190\n', 'Line 190!\n'));
  const parts: [number, number, string][] = [];
  two.iterChanges((fromA, toA, _fb, _tb, ins) => parts.push([fromA, toA, ins.toString()]));
  assert.deepEqual(parts.map((p) => p[2]), ['ten', '!']);
  // Large texts stay fast
  const big = Array.from({ length: 20000 }, (_, i) => `Row ${i % 97} ${i}\n`).join('');
  const shuffled = big.split('\n').map((l, i) => (i % 7 === 0 ? l + ' changed' : l)).join('\n');
  const t0 = Date.now();
  assert.equal(diffChanges(big, shuffled).apply(Text.of(big.split('\n'))).toString(), shuffled);
  assert.ok(Date.now() - t0 < 2000, `diff of 20000 lines took ${Date.now() - t0} ms`);
}

// ---- the simulated server
const seenCount = { behind: 0, drops: 0, rejoins: 0, accepted: 0 };
interface Conn { id: string; inbox: LiveIn[]; on: { message(m: LiveIn): void; disconnected(): void }; open: Set<string>; up: boolean; link: { conn: Conn } }

class Server {
  text: string;
  version = 0;
  steps: { changes: unknown; clientId: string }[] = [];
  conns: Conn[] = [];
  private n = 0;
  constructor(text: string, readonly file = 'f1', readonly path = 'Page.md') { this.text = text; }

  /** One link per tab; after a break it gets a new connection (and id) as a page's backend would. */
  connect: LiveConnect = (on) => {
    const link = { conn: null as unknown as Conn };
    this.join(link, on);
    return { send: (m) => { if (link.conn.up) this.receive(link.conn, m); }, close: () => { link.conn.up = false; } };
  };

  private join(link: { conn: Conn }, on: Conn['on']) {
    const conn: Conn = { id: `c${++this.n}`, inbox: [], on, open: new Set(), up: true, link };
    link.conn = conn;
    this.conns.push(conn);
    conn.inbox.push({ t: 'hello', clientId: conn.id });
  }

  /** The tab of `conn` connects again. */
  rejoin(conn: Conn) {
    seenCount.rejoins++;
    this.join(conn.link, conn.on);
  }

  private receive(conn: Conn, m: LiveOut) {
    if (m.t === 'open') {
      conn.open.add(this.file);
      if (m.since === undefined) conn.inbox.push({ t: 'opened', file: this.file, path: this.path, version: this.version, text: this.text, canEdit: true });
      else {
        conn.inbox.push({ t: 'opened', file: this.file, path: this.path, version: m.since, canEdit: true });
        if (m.since < this.version) conn.inbox.push({ t: 'steps', file: this.file, from: m.since + 1, steps: this.steps.slice(m.since) });
      }
    } else if (m.t === 'push') {
      if (m.version !== this.version) { seenCount.behind++; conn.inbox.push({ t: 'behind', file: this.file, version: this.version }); return; }
      seenCount.accepted++;
      const from = this.version + 1;
      let doc = Text.of(this.text.split('\n'));
      for (const s of m.steps) doc = ChangeSet.fromJSON(s).apply(doc);
      this.text = doc.toString();
      const steps = m.steps.map((changes) => ({ changes, clientId: conn.id }));
      this.steps.push(...steps);
      this.version += steps.length;
      for (const c of this.conns) if (c.up && c.open.has(this.file)) c.inbox.push({ t: 'steps', file: this.file, from, steps });
    } else if (m.t === 'close') conn.open.delete(this.file);
  }

  /** Delivers one waiting message to `conn`; false if none waits. */
  deliver(conn: Conn): boolean {
    const m = conn.inbox.shift();
    if (!m) return false;
    conn.on.message(m);
    return true;
  }

  drop(conn: Conn) {
    seenCount.drops++;
    conn.up = false;
    conn.inbox.length = 0;
    conn.on.disconnected();
  }

  settle() {
    for (let i = 0; i < 100000; i++) if (!this.conns.some((c) => c.up && this.deliver(c))) return;
    throw new Error('does not settle');
  }
}

/** A tab: LiveFiles with its own texts, as the store would keep them. */
function tab(server: Server, start: string) {
  const texts = new Map([[server.path, start]]);
  const files = new LiveFiles({
    text: (p) => texts.get(p),
    apply: (p, text, changes) => {
      assert.equal(changes.apply(Text.of(texts.get(p)!.split('\n'))).toString(), text, 'changes lead to the text');
      texts.set(p, text);
    },
    moved: () => {}, gone: () => {}, released: () => {}, fallback: () => { throw new Error('gave up'); }, problem: (p, code) => { throw new Error(`${p}: ${code}`); },
  });
  let conn: Conn | null = null;
  const t = {
    texts,
    files,
    get conn() { return conn!.link.conn; },
    start() {
      files.start((on) => { const link = server.connect(on); conn = server.conns.at(-1)!; return link; });
      files.follow([server.path]);
    },
    type() {
      const old = texts.get(server.path)!;
      const at = Math.floor(rand() * (old.length + 1));
      let changes;
      if (rand() < 0.65 || !old.length) changes = ChangeSet.of({ from: at, insert: pick(WORDS) }, old.length);
      else {
        const to = Math.min(old.length, at + 1 + Math.floor(rand() * 4));
        changes = ChangeSet.of({ from: Math.min(at, to), to }, old.length);
      }
      // Never into the middle of a character (the editor does not put a cursor there)
      let bad = false;
      changes.iterChanges((fromA, toA) => { for (const p of [fromA, toA]) if (p > 0 && p < old.length && old.charCodeAt(p) >= 0xdc00 && old.charCodeAt(p) <= 0xdfff) bad = true; });
      if (bad) return;
      const text = changes.apply(Text.of(old.split('\n'))).toString();
      texts.set(server.path, text);
      assert.ok(files.change(server.path, changes));
    },
  };
  return t;
}

// ---- convergence: three tabs, random typing, random delivery, one tab offline for a while
for (let round = 0; round < 40; round++) {
  const start = '# Ablauf\n\nErst prüfen, dann buchen.\n';
  const server = new Server(start);
  const tabs = [tab(server, start), tab(server, start), tab(server, start)];
  for (const t of tabs) t.start();
  const conns = () => tabs.map((t) => t.conn).filter((c) => c.up);
  let offline: (typeof tabs)[number] | null = null;
  for (let i = 0; i < 300; i++) {
    const r = rand();
    if (r < 0.4) pick(tabs).type();
    else if (r < 0.97) { const c = conns(); if (c.length) server.deliver(pick(c)); }
    else if (!offline && rand() < 0.5) { offline = pick(tabs); server.drop(offline.conn); }
    else if (offline) {
      // Back online: a new connection, `hello` opens again with since
      server.rejoin(offline.conn);
      offline = null;
    }
  }
  if (offline) server.rejoin(offline.conn);
  server.settle();
  for (const t of tabs) assert.equal(t.texts.get(server.path), server.text, `round ${round}: every tab has the server's text`);
  for (const t of tabs) t.files.stop();
}

// The rounds covered what they should: rebased pushes, breaks, reconnects
assert.ok(seenCount.behind > 50 && seenCount.drops > 10 && seenCount.rejoins >= seenCount.drops - 1 && seenCount.accepted > 500, JSON.stringify(seenCount));

// ---- a tab that edited before `opened` keeps its changes and the others'
{
  const server = new Server('one\ntwo\nthree\n');
  const a = tab(server, 'one\ntwo\nthree\n');
  a.start();
  server.settle();
  // b loaded the page earlier, someone typed since; b types before its `open` is answered
  const b = tab(server, 'one\ntwo\nthree\n');
  a.texts.set(server.path, 'one\ntwo\nthree\nfour\n');
  a.files.change(server.path, ChangeSet.of({ from: 14, insert: 'four\n' }, 14));
  server.settle();
  b.start();
  b.texts.set(server.path, 'ONE\ntwo\nthree\n');
  b.files.change(server.path, ChangeSet.of({ from: 0, to: 3, insert: 'ONE' }, 14));
  server.settle();
  assert.equal(server.text, 'ONE\ntwo\nthree\nfour\n');
  assert.equal(b.texts.get(server.path), server.text);
  assert.equal(a.texts.get(server.path), server.text);
}

// ---- the store: changes go live instead of being saved, undo takes back only the own change
{
  const server = new Server('# Seite\n\nAnfang.\n');
  const writes: string[] = [];
  const backend: Backend = {
    fileUrl: (p) => `/f/${p}`,
    listFiles: async () => ({ root: 'mem', files: [{ path: 'Page.md', type: 'file' }] }),
    readText: async () => ({ text: server.text, version: `v${server.version}` }),
    writeText: async (p) => { writes.push(p); return { ok: true }; },
    writeRaw: async () => {}, remove: async () => {}, rename: async () => {}, mkdir: async () => {},
    subscribe: () => () => {},
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [] }), save: async () => {} },
    live: server.connect,
  };
  setBackend(backend);
  await store.resetStore();
  store.startLive();
  await store.loadFiles();
  await store.getText('Page.md');
  store.followLive(['Page.md']);
  server.settle();
  assert.equal(live.status, 'online');
  const own = server.conns.at(-1)!;
  // Someone else's tab
  const other = tab(server, server.text);
  other.start();
  server.settle();

  const seen: (ChangeSet | undefined)[] = [];
  const stop = store.subscribe('Page.md', (_t, origin, changes) => { if (origin === 'remote') seen.push(changes); });
  store.setText('Page.md', '# Seite\n\nAnfang. Mein Satz.\n', 'test');
  server.settle();
  assert.equal(server.text, '# Seite\n\nAnfang. Mein Satz.\n', 'sent as a change');
  assert.deepEqual(writes, [], 'nothing saved with writeText');

  // The other person adds a line at the top and one at the end
  const before = other.texts.get(server.path)!;
  other.texts.set(server.path, '# Seite\nVon Cem.\n\nAnfang. Mein Satz.\nEnde.\n');
  other.files.change(server.path, diffChanges(before, other.texts.get(server.path)!));
  server.settle();
  assert.equal(store.getCached('Page.md'), '# Seite\nVon Cem.\n\nAnfang. Mein Satz.\nEnde.\n');
  assert.ok(seen.length && seen[0], 'the editor gets the changes, not only the text');
  let parts = 0;
  seen[0]!.iterChanges(() => parts++);
  assert.equal(parts, 2, 'two places stay two changes');

  // Undo removes only the own sentence; the other person's lines stay
  await new Promise((r) => setTimeout(r, 130));
  await store.undo();
  server.settle();
  assert.equal(store.getCached('Page.md'), '# Seite\nVon Cem.\n\nAnfang.\nEnde.\n');
  assert.equal(server.text, store.getCached('Page.md'));
  await store.redo();
  server.settle();
  assert.equal(server.text, '# Seite\nVon Cem.\n\nAnfang. Mein Satz.\nEnde.\n');

  // Without a connection the change waits, the state says so; after reconnecting it goes out
  server.drop(own);
  assert.equal(live.status, 'offline');
  store.setText('Page.md', store.getCached('Page.md')! + 'Offline.\n', 'test');
  assert.equal(live.unconfirmed, 1);
  stop();
  await store.resetStore();
  assert.equal(live.status, 'off');
}

// ---- a server that never answers (a proxy without WebSockets): after three failed tries the store saves as before
{
  const writes: string[] = [];
  let tries = 0;
  const backend: Backend = {
    fileUrl: (p) => `/f/${p}`,
    listFiles: async () => ({ root: 'mem', files: [{ path: 'Page.md', type: 'file' }] }),
    readText: async () => ({ text: 'Text.\n', version: 'v1' }),
    writeText: async (_p, text) => { writes.push(text); return { ok: true, version: 'v2' }; },
    writeRaw: async () => {}, remove: async () => {}, rename: async () => {}, mkdir: async () => {},
    subscribe: () => () => {},
    prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
    keyBindings: { load: async () => ({ list: [] }), save: async () => {} },
    live: (on) => {
      const fail = () => { tries++; on.disconnected(); if (tries < 3) setTimeout(fail, 5); };
      setTimeout(fail, 5);
      return { send: () => {}, close: () => {} };
    },
  };
  setBackend(backend);
  await store.resetStore();
  store.startLive();
  await store.loadFiles();
  await store.getText('Page.md');
  store.followLive(['Page.md']);
  store.setText('Page.md', 'Text. Mehr.\n', 'test');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(live.status, 'off', 'gave up on live editing');
  assert.deepEqual(writes, ['Text. Mehr.\n'], 'the waiting change was saved with writeText');
  await store.resetStore();
}

console.log(`live: ok ${JSON.stringify(seenCount)}`);
