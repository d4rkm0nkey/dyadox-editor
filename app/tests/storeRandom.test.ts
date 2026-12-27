// The store (core/store.ts, core/ops.ts) in random order: typing, changes and deletions from outside, renaming pages with
// their folders and links, the lock, conflicts and both answers, undo, saving, giving up, with a backend that is slow,
// fails before or after it wrote, with and without versions, with and without `apply`. Afterwards nothing typed may be
// gone without the store saying so, no text of someone else may be replaced unasked, and links must lead somewhere.
//
// Fixed seeds and a clock of its own: every run is the same, and waiting costs no time. One run alone, with its log:
//   npx tsx tests/storeRandom.test.ts <versions|plain> <apply|single> <seed>
// More of them: RUNS=5000 npx tsx tests/storeRandom.test.ts
import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------------------------- the clock

interface Timer { at: number; id: number; run(): void }
let clock = 1_000_000, lastId = 0;
const timers = new Map<number, Timer>();
const immediate = setImmediate;
Object.assign(globalThis, {
  window: globalThis,
  setTimeout: (f: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => { const id = ++lastId; timers.set(id, { at: clock + Math.max(0, ms), id, run: () => f(...a) }); return id; },
  clearTimeout: (id: number) => { timers.delete(id); },
});
Date.now = () => clock;
/** Lets everything run that needs no time. */
const settle = () => new Promise<void>((ok) => { immediate(ok); });
async function pass(ms: number) {
  const end = clock + ms;
  for (;;) {
    await settle();
    let next: Timer | undefined;
    for (const x of timers.values()) if (x.at <= end && (!next || x.at < next.at || (x.at === next.at && x.id < next.id))) next = x;
    if (!next) break;
    clock = next.at;
    timers.delete(next.id);
    next.run();
  }
  clock = end;
}
const sleep = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms); });

const S = await import('../src/core/store');
const O = await import('../src/core/ops');
const L = await import('../src/core/lock');
const { setBackend } = await import('../src/core/backend');
type Backend = Parameters<typeof setBackend>[0];
type Listener = Parameters<Backend['subscribe']>[0];
type Conflict = Parameters<NonNullable<Parameters<typeof S.setConflictSink>[0]>>[0];
const { linksIn } = await import('../src/core/linkCheck');

// ---------------------------------------------------------------------------------------------- one run

interface Stored { text: string; v: number }

async function once(versioned: boolean, withApply: boolean, seed: number): Promise<{ problems: string[]; log: string[]; unavoidable: number }> {
  let state = (seed * 7919 + (versioned ? 1 : 0) + (withApply ? 2 : 0)) >>> 0;
  const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
  const int = (n: number) => Math.floor(rnd() * n);
  const pick = <T>(a: readonly T[]) => a[int(a.length)];

  const log: string[] = [];
  const say = (s: string) => { log.push(`${clock % 1_000_000} ${s}`); };
  const problems: string[] = [];
  let unavoidable = 0;
  /** Replaced unasked: a problem, unless the store brings it back by itself. */
  const lost = new Map<string, string>();

  const disk = new Map<string, Stored>();
  let v = 0, n = 0;
  const start: Record<string, string> = { 'A.md': '[b](B.md) [p](B/P.md)\n', 'B.md': '[a](A.md) [p](B/P.md)\n', 'B/P.md': '[a](../A.md) [q](Q.md)\n', 'B/Q.md': '[b](../B.md)\n', 'C.md': '[q](B/Q.md)\n' };
  for (const [p, text] of Object.entries(start)) disk.set(p, { text, v: ++v });

  let maxDelay = pick([0, 100, 600, 1500]);
  let fail = pick([0, 0, 0.15, 0.4]);
  let on: Listener | null = null;
  say(`delay ${maxDelay} fail ${fail}`);
  /** Text by someone else that is stored now, by file, and the newest version the store has read. */
  const foreign = new Map<string, string>();
  const read = new Map<string, number>();
  /** The person said "save mine" over it. */
  const consent = new Set<string>();
  /** What the open question of a file is about; `again`: only asked anew under a new name. */
  const offered = new Map<string, string | undefined>();
  const again = new Set<string>();
  /** Typed, and then given up or replaced by a decision of the person or by someone else after it was stored. */
  const dropped = new Set<string>();
  const typed: string[] = [];
  let raced = false, gaveUp = false, renaming = 0;

  const io = async (what = '') => { await sleep(int(maxDelay + 1)); if (rnd() < fail) { say(`failed ${what}`); throw new Error('io'); } };
  let line: Promise<unknown> = Promise.resolve();
  const inLine = <T>(f: () => Promise<T>): Promise<T> => { const r = line.then(f); line = r.catch(() => {}); return r; };
  // Late, but in order
  let heard = 0;
  const event = (e: Parameters<Listener['file']>[0]) => { heard = Math.max(heard, clock + int(150)); setTimeout(() => on?.file(e), heard - clock); };
  const mark = (p: string) => (versioned ? { version: String(disk.get(p)!.v) } : {});
  const tokensIn = (text: string) => typed.filter((x) => text.includes(x));
  /** Someone else's text is about to be replaced by `text`. */
  function replacing(p: string, text: string, known: number) {
    const f = foreign.get(p), was = disk.get(p);
    if (!f || !was?.text.includes(f) || text.includes(f)) return;
    foreign.delete(p);
    if (consent.has(f)) return;
    // Without versions nobody can see what is written between the last look and the save
    if (!versioned && known < was.v) { unavoidable++; say(`unavoidable: ${f} in ${p}`); } else lost.set(f, `FOREIGN-LOST ${f} in ${p} by ${JSON.stringify(text)}`);
  }
  function rename(from: string, to: string) {
    const all = [...disk.keys()].filter((k) => k === from || k.startsWith(`${from}/`));
    if (!all.length) throw new Error(`missing ${from}`);
    for (const k of all) {
      const nk = to + k.slice(from.length);
      if (disk.has(nk)) problems.push(`GHOST ${nk}`);
      disk.set(nk, disk.get(k)!);
      disk.delete(k);
      if (offered.has(k) && S.state.conflicts.includes(k)) again.add(nk);
      for (const m of [foreign, read, offered] as Map<string, unknown>[]) if (m.has(k)) { m.set(nk, m.get(k)); m.delete(k); }
    }
    say(`renamed ${from} ${to}`);
  }
  const write = (p: string, text: string, known: number) => {
    if (gaveUp) problems.push(`WRITTEN-AFTER-DISCARD ${p}`);
    replacing(p, text, known);
    disk.set(p, { text, v: ++v });
    say(`wrote ${p} v${v} ${JSON.stringify(text)}`);
    event({ event: 'change', path: p, own: true, ...mark(p) });
  };
  const backend = {
    fileUrl: (p: string) => p,
    async listFiles() {
      await sleep(int(maxDelay / 4 + 1));
      const dirs = new Set<string>();
      for (const p of disk.keys()) for (let d = p.lastIndexOf('/'); d > 0; d = p.lastIndexOf('/', d - 1)) dirs.add(p.slice(0, d));
      return { root: 'x', files: [...[...dirs].map((path) => ({ path, type: 'dir' as const })), ...[...disk.keys()].map((path) => ({ path, type: 'file' as const }))] };
    },
    async readText(p: string) {
      await io(`read ${p}`);
      const f = disk.get(p);
      if (f) read.set(p, f.v);
      return f ? { text: f.text, ...mark(p) } : null;
    },
    writeText: (p: string, text: string, base: { version?: string; exists: boolean }) => { const known = read.get(p) ?? 0; return inLine(async () => {
      await io(`write ${p}`);
      const f = disk.get(p);
      if (versioned && (f ? base.version !== String(f.v) : base.exists)) { say(`conflict ${p}`); return { ok: false as const, conflict: true as const, current: f && String(f.v), message: '' }; }
      write(p, text, known);
      // The answer gets lost
      if (rnd() < fail / 3) { say(`answer lost ${p}`); throw new Error('io'); }
      return { ok: true as const, ...mark(p) };
    }); },
    rename: (a: string, b: string) => inLine(async () => { await io(`rename ${a}`); rename(a, b); }),
    ...(withApply ? { apply: (changes: { op: string; from: string; to: string; path: string; text: string; version?: string }[]) => { const known = new Map(read); return inLine(async () => {
      await io('apply');
      const now = new Map([...disk].map(([k, f]) => [k, f.v]));
      const at = (p: string) => { for (const c of changes) if (c.op === 'rename' && (p === c.to || p.startsWith(`${c.to}/`))) return c.from + p.slice(c.to.length); return p; };
      if (changes.some((c) => (c.op === 'rename' ? ![...now.keys()].some((k) => k === c.from || k.startsWith(`${c.from}/`)) : versioned && String(now.get(at(c.path))) !== c.version))) throw new Error('changed');
      const written: Record<string, string> = {};
      for (const c of changes) { if (c.op === 'rename') rename(c.from, c.to); else { write(c.path, c.text, known.get(at(c.path)) ?? 0); written[c.path] = String(v); } }
      return { versions: versioned ? written : {} };
    }); } } : {}),
    remove: async () => {}, mkdir: async () => {}, writeRaw: async () => {},
    subscribe: (l: Listener) => { on = l; return () => { on = null; }; },
    prefs: {}, keyBindings: {},
  } as unknown as Backend;

  /** Nothing of this run may reach into the next one. */
  const end = async () => {
    stop();
    fail = maxDelay = 0;
    await pass(60_000);
    S.dropUnsaved();
    const clean = S.resetStore();
    await pass(1000);
    await clean;
    return { problems, log, unavoidable };
  };

  setBackend(backend);
  const loading = (async () => {
    const speed = [maxDelay, fail] as const;
    maxDelay = fail = 0;
    await S.resetStore();
    L.setReadOnly(null);
    await S.loadFiles();
    await S.loadAllTexts();
    [maxDelay, fail] = speed;
  })();
  await pass(1000);
  await loading;
  // How the texts were loaded does not count
  state = (seed * 7919 + 1) >>> 0;
  const asked = new Map<string, Conflict>();
  S.setConflictSink((c) => {
    say(`asked ${c.path}`);
    asked.set(c.path, c);
    if (!again.delete(c.path)) offered.set(c.path, foreign.get(c.path));
  });
  const stop = S.connectEvents(() => true);

  const files = () => S.state.files.filter((f) => f.type === 'file').map((f) => f.path).filter((p) => S.getCached(p) !== undefined);
  /** When a deleted file came back last: the store lists it a moment later. */
  let back = 0;
  let locked = false, away: { p: string; f: Stored } | null = null, names = 0;
  const outside = (p: string) => {
    const f = disk.get(p)!;
    for (const x of tokensIn(f.text)) dropped.add(x);
    const mine = `<e${++n}>`;
    // Its links stay as they are
    disk.set(p, { text: `${f.text.split('\n')[0]}\n${mine}\n`, v: ++v });
    foreign.set(p, mine);
    // The new links were not stored yet: they are only in the own text, which the person may give up
    if (renaming || linksIn(p, f.text).some((l) => !disk.has(l.target))) raced = true;
    say(`outside ${p} ${mine} v${v}`);
  };
  for (let i = 0; i < 30; i++) {
    const op = int(24);
    const p = pick(files());
    if (!p) { await pass(100); continue; }
    if (op < 10) {
      const x = `<t${++n}>`;
      S.setText(p, `${S.getCached(p)}${x}`);
      if (S.getCached(p)?.includes(x)) { typed.push(x); say(`typed ${p} ${x}`); }
    } else if (op < 13) {
      if (disk.has(p)) { outside(p); event({ event: 'change', path: p, own: false, ...mark(p) }); }
    } else if (op < 15) {
      if (!renaming && !locked && !away) {
        const page = !p.includes('/') && rnd() < 0.7;
        const name = `N${++names}`;
        const moves = page ? O.movesFor(p, S.hasDir(p.slice(0, -3)) ? p.slice(0, -3) : undefined, '', name) : [{ from: p, to: `${p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : ''}${name}.md` }];
        renaming++;
        // The text of someone else that a conflict is about gets no new links
        if (S.state.conflicts.length || foreign.size || clock - back < 500) raced = true;
        say(`rename ${moves.map((m) => `${m.from} to ${m.to}`).join(', ')}`);
        void O.relocate(moves).then(() => say('rename done'), (e: Error) => { raced = true; say(`rename refused: ${e.message}`); }).finally(() => { renaming--; });
      }
    } else if (op < 16) {
      locked = !locked;
      say(`lock ${locked}`);
      if (locked && renaming) raced = true;
      L.setReadOnly(locked ? 'x' : null);
    } else if (op < 19) {
      const c = [...asked.values()].reverse().find((x) => S.state.conflicts.includes(x.path));
      if (c) {
        asked.delete(c.path);
        if (rnd() < 0.5) { const f = offered.get(c.path); if (f) consent.add(f); say(`mine ${c.path}`); c.keepMine(); }
        else { for (const x of tokensIn(S.getCached(c.path) ?? '')) dropped.add(x); if (linksIn(c.path, disk.get(c.path)?.text ?? '').some((l) => !disk.has(l.target))) raced = true; say(`theirs ${c.path}`); c.takeTheirs(); }
      }
    } else if (op < 20) { say('save'); void S.flushAll(); } else if (op < 21) {
      if (away) { if (!disk.has(away.p)) { disk.set(away.p, away.f); say(`back ${away.p}`); back = clock; if (rnd() < 0.5) outside(away.p); event({ event: 'add', path: away.p, own: false, ...mark(away.p) }); } away = null; }
      else if (!renaming && disk.has(p)) { away = { p, f: disk.get(p)! }; disk.delete(p); say(`gone ${p}`); event({ event: 'unlink', path: p, own: false }); }
    } else if (op < 23) {
      if (!renaming && S.state.canUndo && !locked) {
        const all = [...new Set([...files(), ...disk.keys(), ...away ? [away.p] : []])].filter((f) => S.getCached(f) !== undefined);
        const before = new Map(all.map((f) => [f, S.getCached(f)!]));
        say('undo');
        void S.undo();
        for (const f of all) {
          const now = S.getCached(f) ?? '';
          for (const x of tokensIn(before.get(f)!)) if (!now.includes(x)) dropped.add(x);
          const e = foreign.get(f);
          if (e && before.get(f)!.includes(e) && !now.includes(e)) consent.add(e);
        }
      }
    } else maxDelay = pick([0, 100, 600]);
    await pass(pick([0, 20, 100, 400, 700]));
  }

  if (int(5) === 0) {
    // Given up: only a save that runs already may still arrive
    while (renaming) await pass(500);
    say('discard');
    fail = 0;
    S.dropUnsaved();
    await pass(12_000);
    gaveUp = true;
    L.setReadOnly(null);
    await pass(20_000);
    if (S.pendingFiles().length) problems.push(`PENDING-AFTER-DISCARD ${S.pendingFiles().join()}`);
    return end();
  }

  if (away && !disk.has(away.p)) { disk.set(away.p, away.f); say(`back ${away.p}`); event({ event: 'add', path: away.p, own: false, ...mark(away.p) }); }
  say('quiet');
  fail = 0;
  maxDelay = 0;
  L.setReadOnly(null);
  await pass(20_000);
  void S.flushAll();
  await pass(5000);
  const pending = S.pendingFiles();
  for (const [f, what] of lost) if (![...disk.values()].some((x) => x.text.includes(f))) problems.push(what);
  for (const x of typed) {
    if (dropped.has(x) || [...disk.values()].some((f) => f.text.includes(x))) continue;
    if (!pending.some((p) => S.getCached(p)?.includes(x))) problems.push(`TYPED-LOST ${x}`);
  }
  for (const [p, f] of disk) {
    const c = S.getCached(p);
    if (c !== undefined && c !== f.text && !pending.includes(p)) problems.push(`STALE ${p}: ${JSON.stringify(c)} but stored ${JSON.stringify(f.text)}`);
    if (!raced && !pending.length) for (const l of linksIn(p, f.text)) if (!disk.has(l.target)) problems.push(`BROKEN-LINK ${p} to ${l.target}`);
  }
  for (const p of pending) {
    if (disk.get(p)?.text === S.getCached(p)) problems.push(`STUCK ${p}`);
    else if (!S.state.conflicts.includes(p) || !asked.has(p)) problems.push(`NOT-ASKED ${p}`);
  }
  if (S.state.saving) problems.push('SAVING');
  return end();
}

// ---------------------------------------------------------------------------------------------- all runs

const [mode, how, only] = process.argv.slice(2);
if (only) {
  for (let i = Number(process.env.FROM ?? only); i < Number(only); i++) await once(mode === 'versions', how === 'apply', i);
  const r = await once(mode === 'versions', how === 'apply', Number(only));
  console.log(r.log.join('\n'));
  console.log(r.problems.join('\n') || 'no problem', r.unavoidable ? `(${r.unavoidable} unavoidable)` : '');
  process.exit(0);
}
const RUNS = Number(process.env.RUNS ?? 500);
const found: string[] = [];
const counts: string[] = [];
for (const versioned of [true, false]) for (const withApply of [true, false]) {
  let unavoidable = 0, bad = 0;
  for (let seed = 1; seed <= RUNS; seed++) {
    const r = await once(versioned, withApply, seed);
    unavoidable += r.unavoidable ? 1 : 0;
    if (r.problems.length) { bad++; found.push(`${versioned ? 'versions' : 'plain'} ${withApply ? 'apply' : 'single'} ${seed}: ${r.problems.join('; ')}`); }
  }
  counts.push(`${versioned ? 'versions' : 'plain'}/${withApply ? 'apply' : 'single'} ${bad} bad${versioned ? '' : `, ${unavoidable} unavoidable`}`);
  if (versioned) assert.equal(unavoidable, 0);
}
if (found.length) console.log(found.slice(0, Number(process.env.SHOW ?? 12)).join('\n'));
console.log(`storeRandom: ${found.length ? 'FAILED' : 'ok'} (${RUNS} runs each: ${counts.join('; ')})`);
process.exit(found.length ? 1 : 0);
