// Live editing (since EDITOR_API 4): the files open in an editor follow a server that orders every change. The store
// (core/store.ts) keeps the texts; this module keeps per live file a state of CodeMirror without a view, with
// collab() from @codemirror/collab: own changes wait there until the server confirms them, changes of others are
// mapped over them. The server decides the order and never transforms; the browser rebases its own unconfirmed
// changes, as every other browser does.
//
// The protocol (LiveIn, LiveOut) is the editor's: a page that embeds it and has a server for live editing passes
// Backend.live and translates the messages for its server. Without it every file saves with writeText as before.
//
// What happens when:
// - follow(paths): the files of the open editors (and their layout.json). A new one is opened, one no longer shown is
//   closed and its version read again.
// - Before the first `opened` own changes are kept as `pending`, based on the text the store had when the file was
//   opened (`base`). With the server's text they are merged like changes of two people: so a page loaded long before
//   loses neither the own nor the other changes. The same merge serves after too long without a connection.
// - One `push` at a time: the next goes out when the server confirmed it (own steps come back) or answered `behind`.
// - The connection breaks: typing goes on, the changes wait; after `hello` every file opens again with `since`.
import { ChangeSet, EditorState, Text } from '@codemirror/state';
import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from '@codemirror/collab';
import { reactive } from 'vue';
import { diffChanges } from './textDiff';

/** A person with the file open, with the selection; `color` is an index 0–7, the colours come from the theme. */
/** `mode`: how the person writes (visual or Markdown, docs/30-editor-ohne-markdown.md), if their editor says so. */
export interface LivePerson { client: string; user: string; name: string; color: number; ranges: { anchor: number; head: number }[]; mode?: WritingMode }

export type WritingMode = 'visual' | 'markdown';

/** Messages of the server. `file` is the server's id of a file; `opened` names its path. */
export type LiveIn =
  | { t: 'hello'; clientId: string }
  | { t: 'opened'; file: string; path: string; version: number; text?: string; canEdit: boolean }
  | { t: 'steps'; file: string; from: number; steps: { changes: unknown; clientId: string; user?: string }[] }
  | { t: 'behind'; file: string; version: number }
  | { t: 'presence'; file: string; people: LivePerson[] }
  | { t: 'moved'; file: string; path: string }
  | { t: 'closed'; file: string; reason: string }
  | { t: 'error'; code: string; file?: string; path?: string; detail?: string };

/** Messages to the server. Steps are ChangeSet.toJSON(); positions count UTF-16 code units. */
export type LiveOut =
  | { t: 'open'; path: string; since?: number }
  | { t: 'push'; file: string; version: number; steps: unknown[] }
  | { t: 'cursor'; file: string; ranges: { anchor: number; head: number }[]; mode?: WritingMode }
  | { t: 'close'; file: string };

/** The connection a backend opens (Backend.live). It reconnects by itself and calls `hello` again each time. */
export interface LiveLink {
  send(m: LiveOut): void;
  close(): void;
}
export interface LiveConnect {
  (on: { message(m: LiveIn): void; disconnected(): void }): LiveLink;
}

/** What the store gives this module. */
export interface LiveHooks {
  text(path: string): string | undefined;
  /** The text as it is stored, if that of `path` has changes that are not saved yet: they go to the server on opening. */
  stored?(path: string): string | undefined;
  /** Changes of others (or the merge after opening) for the store's text of `path`: `text` is the result. */
  apply(path: string, text: string, changes: ChangeSet): void;
  /** The server renamed the file (someone else did). */
  moved(from: string, to: string): void;
  /** The file was deleted or may no longer be read. */
  gone(path: string, reason: 'deleted' | 'access'): void;
  /** No longer live: the store reads its version again (a later save needs it). */
  released(path: string): void;
  /** Live editing never connected (e.g. a proxy without WebSockets): the store saves these files itself. */
  fallback(paths: string[]): void;
  problem(path: string, code: string): void;
}

interface Doc {
  path: string;
  /** The server's id, after `opened`. */
  id: string | null;
  /** collab state, after `opened`; its text equals the store's. */
  state: EditorState | null;
  /** The text at the state's synced version: the server's, without own unconfirmed changes. */
  confirmed: Text | null;
  /** Before `opened`: the store's text at the time of `open` and the own changes since. */
  base: string | null;
  pending: ChangeSet | null;
  /** The server sends back `opened` for this `open`; false after a reconnect until it does. */
  waiting: boolean;
  /** Steps of the last `push` not yet confirmed. */
  inFlight: number;
  canEdit: boolean;
  /** No editor shows it any more: closed once the server has the own changes. */
  leaving: boolean;
  cursorAt: number;
  cursorTimer: number;
  cursor: { anchor: number; head: number }[] | null;
  mode?: WritingMode;
}

const CURSOR_INTERVAL = 200;
/** Without a first `hello` after this long, or after this many failed tries, the files are saved as before. */
const FIRST_HELLO_MS = 10_000;
const FIRST_TRIES = 3;

/** Reactive state for the UI: connection, people per file, and whether changes still wait for the server. */
export const live = reactive({
  /** off: no live backend; connecting until the first `hello`; offline after a break. */
  status: 'off' as 'off' | 'connecting' | 'online' | 'offline',
  people: {} as Record<string, LivePerson[]>,
  /** Files with changes the server has not confirmed yet. */
  unconfirmed: 0,
});

export class LiveFiles {
  private link: LiveLink | null = null;
  private readonly docs = new Map<string, Doc>();
  private readonly byId = new Map<string, Doc>();
  /** Own ids of this tab: one per connection, steps of an earlier one are own too. */
  private readonly own = new Set<string>();
  private readonly clientID = `local-${Math.random().toString(36).slice(2)}`;
  private connected = false;
  /** A `hello` came on this link: from then on a break means waiting, not giving up. */
  private everConnected = false;
  private failures = 0;
  private firstHello = 0;
  private wanted: string[] = [];
  private idle: (() => void)[] = [];

  constructor(private readonly hooks: LiveHooks) {}

  /** Starts with a backend's connection; without one nothing is live. */
  start(connect: LiveConnect | undefined) {
    this.stop();
    if (!connect) return;
    live.status = 'connecting';
    this.everConnected = false;
    this.failures = 0;
    this.firstHello = window.setTimeout(() => this.giveUp(), FIRST_HELLO_MS);
    this.link = connect({ message: (m) => this.receive(m), disconnected: () => this.lost() });
  }

  /** The server for live editing cannot be reached at all: everything is saved as without it. */
  private giveUp() {
    if (this.everConnected || !this.link) return;
    const waiting = [...this.docs.values()].filter((d) => this.unsentOf(d)).map((d) => d.path);
    this.stop();
    this.hooks.fallback(waiting);
  }

  /** Ends the connection; the store saves texts of files that were live with writeText from now on. */
  stop() {
    clearTimeout(this.firstHello);
    this.link?.close();
    this.link = null;
    this.connected = false;
    for (const d of this.docs.values()) clearTimeout(d.cursorTimer);
    this.docs.clear();
    this.byId.clear();
    this.wanted = [];
    live.status = 'off';
    live.people = {};
    live.unconfirmed = 0;
    this.settle();
  }

  get enabled() { return this.link !== null; }

  /** Whether changes of `path` go to the server (true also while it opens). */
  has(path: string) { return this.docs.has(path); }

  /** Whether the server lets this person change `path`. */
  canEdit(path: string) { return this.docs.get(path)?.canEdit ?? true; }

  /** The files to keep live: open ones are added, others closed. */
  follow(paths: string[]) {
    this.wanted = [...new Set(paths)];
    if (!this.link) return;
    for (const [path, d] of [...this.docs]) {
      d.leaving = !this.wanted.includes(path);
      if (d.leaving && !this.unsentOf(d)) this.release(d);
    }
    for (const path of this.wanted) if (!this.docs.has(path) && this.hooks.text(path) !== undefined) this.openNew(path);
    this.count();
  }

  /** A followed file got its text (loaded after follow). */
  loaded(path: string) {
    if (this.link && this.wanted.includes(path) && !this.docs.has(path)) this.openNew(path);
  }

  /** An own change to the store's text of `path`. false: the file is not live, the store saves it itself. */
  change(path: string, changes: ChangeSet): boolean {
    const d = this.docs.get(path);
    if (!d) return false;
    if (d.state) {
      d.state = d.state.update({ changes }).state;
      this.push(d);
    } else d.pending = d.pending ? d.pending.compose(changes) : changes;
    this.count();
    return true;
  }

  /** Own selection in `path` and how the person writes, sent at most every 200 ms. */
  cursor(path: string, ranges: { anchor: number; head: number }[], mode?: WritingMode) {
    const d = this.docs.get(path);
    if (!d) return;
    d.cursor = ranges;
    if (mode) d.mode = mode;
    if (d.cursorTimer) return;
    const wait = Math.max(0, d.cursorAt + CURSOR_INTERVAL - Date.now());
    d.cursorTimer = window.setTimeout(() => {
      d.cursorTimer = 0;
      d.cursorAt = Date.now();
      if (d.id && d.cursor && this.connected && !d.waiting) this.link?.send({ t: 'cursor', file: d.id, ranges: d.cursor, ...(d.mode ? { mode: d.mode } : {}) });
    }, wait);
  }

  /** A file was renamed by this tab (the store moved its text). */
  renamed(from: string, to: string) {
    for (const [path, d] of [...this.docs]) {
      if (path !== from && !path.startsWith(from + '/')) continue;
      const next = to + path.slice(from.length);
      this.docs.delete(path);
      d.path = next;
      this.docs.set(next, d);
      if (live.people[path]) { live.people[next] = live.people[path]; delete live.people[path]; }
    }
    this.wanted = this.wanted.map((p) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p));
  }

  /** Files with own changes the server has not confirmed. */
  unsentPaths(): string[] { return [...this.docs.values()].filter((d) => this.unsentOf(d)).map((d) => d.path); }

  /** Resolves once the server has every own change, or after `timeout` ms. */
  flush(timeout = 3000): Promise<void> {
    if (!this.unsent()) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(done, timeout);
      function done() { clearTimeout(timer); resolve(); }
      this.idle.push(done);
    });
  }

  // ---------------------------------------------------------------------------------------------

  private openNew(path: string) {
    const text = this.hooks.text(path) ?? '';
    const base = this.hooks.stored?.(path) ?? text;
    const d: Doc = { path, id: null, state: null, confirmed: null, base, pending: base === text ? null : diffChanges(base, text), waiting: true, inFlight: 0, canEdit: true, leaving: false, cursorAt: 0, cursorTimer: 0, cursor: null };
    this.docs.set(path, d);
    if (this.connected) this.link!.send({ t: 'open', path });
  }

  private release(d: Doc) {
    clearTimeout(d.cursorTimer);
    this.docs.delete(d.path);
    if (d.id) this.byId.delete(d.id);
    delete live.people[d.path];
    if (d.id && this.connected) this.link?.send({ t: 'close', file: d.id });
    this.hooks.released(d.path);
  }

  private receive(m: LiveIn) {
    switch (m.t) {
      case 'hello': return this.hello(m.clientId);
      case 'opened': return this.opened(m);
      case 'steps': return this.steps(m);
      case 'behind': {
        const d = this.byId.get(m.file);
        if (!d?.state) return;
        d.inFlight = 0;
        // The missing steps came already or come next; then the own ones go out again, rebased.
        if (getSyncedVersion(d.state) >= m.version) this.push(d);
        return;
      }
      case 'presence': {
        const d = this.byId.get(m.file);
        if (d) live.people[d.path] = m.people.filter((p) => !this.own.has(p.client));
        return;
      }
      case 'moved': {
        const d = this.byId.get(m.file);
        if (!d || d.path === m.path) return;
        const from = d.path;
        this.renamed(from, m.path);
        this.hooks.moved(from, m.path);
        return;
      }
      case 'closed': return this.closed(m.file, m.reason);
      case 'error': return this.error(m);
    }
  }

  private hello(clientId: string) {
    this.own.add(clientId);
    this.connected = true;
    this.everConnected = true;
    clearTimeout(this.firstHello);
    live.status = 'online';
    // Open again what was open: with `since` where the version is known, from the start otherwise.
    for (const d of this.docs.values()) {
      d.waiting = true;
      d.inFlight = 0;
      this.link!.send(d.state ? { t: 'open', path: d.path, since: getSyncedVersion(d.state) } : { t: 'open', path: d.path });
    }
    for (const path of this.wanted) if (!this.docs.has(path) && this.hooks.text(path) !== undefined) this.openNew(path);
  }

  private lost() {
    this.connected = false;
    if (!this.everConnected && ++this.failures >= FIRST_TRIES) {
      this.giveUp();
      return;
    }
    if (live.status !== 'off') live.status = 'offline';
    for (const d of this.docs.values()) { d.inFlight = 0; d.waiting = true; }
    live.people = {};
  }

  private opened(m: Extract<LiveIn, { t: 'opened' }>) {
    const d = this.docs.get(m.path) ?? (this.byId.get(m.file) && this.byId.get(m.file)!.path === m.path ? this.byId.get(m.file) : undefined);
    if (!d) {
      // Not wanted any more (closed while it opened)
      this.link?.send({ t: 'close', file: m.file });
      return;
    }
    if (d.id && d.id !== m.file) this.byId.delete(d.id);
    d.id = m.file;
    this.byId.set(m.file, d);
    d.canEdit = m.canEdit;
    d.waiting = false;
    if (d.cursor) this.cursor(d.path, d.cursor);
    if (m.text === undefined && d.state) {
      // Reconnected with `since`: the missed steps follow; own changes go out now (`behind` if others were faster).
      this.push(d);
      return;
    }
    // First open, or again from the start: merge the own changes since `base` with the server's text.
    const server = m.text ?? '';
    const base = d.base ?? this.confirmedText(d) ?? server;
    const local = d.pending ?? (d.state ? this.unconfirmedChanges(d) : null) ?? ChangeSet.empty(base.length);
    const current = this.hooks.text(d.path) ?? base;
    const theirs = diffChanges(base, server);
    const mine = local.length === base.length ? local : diffChanges(base, current);
    d.base = null;
    d.pending = null;
    let state = EditorState.create({ doc: server, extensions: [collab({ startVersion: m.version, clientID: this.clientID })] });
    const mineOnServer = mine.map(theirs, true);
    if (!mineOnServer.empty) state = state.update({ changes: mineOnServer }).state;
    d.state = state;
    d.confirmed = Text.of(server.split('\n'));
    const forStore = theirs.map(mine);
    const text = state.doc.toString();
    if (!forStore.empty && forStore.length === current.length) this.hooks.apply(d.path, text, forStore);
    else if (text !== current) this.hooks.apply(d.path, text, diffChanges(current, text));
    this.count();
    this.push(d);
  }

  private steps(m: Extract<LiveIn, { t: 'steps' }>) {
    const d = this.byId.get(m.file);
    if (!d?.state || d.waiting) return;
    const synced = getSyncedVersion(d.state);
    // The first step has the version `from`; the state knows up to `synced`.
    const skip = synced + 1 - m.from;
    if (skip < 0) {
      // Missed steps (should not happen on one connection): open again from the known version.
      d.waiting = true;
      this.link?.send({ t: 'open', path: d.path, since: synced });
      return;
    }
    const fresh = m.steps.slice(skip);
    if (!fresh.length) return;
    let updates;
    try {
      updates = fresh.map((s) => ({ changes: ChangeSet.fromJSON(s.changes), clientID: this.own.has(s.clientId) ? this.clientID : s.clientId }));
    } catch {
      this.restart(d);
      return;
    }
    const before = d.state;
    const ownCount = updates.filter((u) => u.clientID === this.clientID).length;
    let tr;
    try {
      tr = receiveUpdates(before, updates);
    } catch {
      this.restart(d);
      return;
    }
    d.state = tr.state;
    for (const u of updates) d.confirmed = u.changes.apply(d.confirmed!);
    if (!tr.changes.empty) this.hooks.apply(d.path, d.state.doc.toString(), tr.changes);
    if (ownCount) d.inFlight = Math.max(0, d.inFlight - ownCount);
    this.count();
    this.push(d);
  }

  private closed(file: string, reason: string) {
    const d = this.byId.get(file);
    if (!d) return;
    if (reason === 'too-far-behind' || reason === 'error') {
      // The steps since the own version are gone: open from the start and merge the own unconfirmed changes.
      this.restart(d);
      return;
    }
    clearTimeout(d.cursorTimer);
    this.docs.delete(d.path);
    this.byId.delete(file);
    delete live.people[d.path];
    this.wanted = this.wanted.filter((p) => p !== d.path);
    this.count();
    this.hooks.gone(d.path, reason === 'access' ? 'access' : 'deleted');
  }

  private error(m: Extract<LiveIn, { t: 'error' }>) {
    const d = m.file ? this.byId.get(m.file) : m.path ? this.docs.get(m.path) : undefined;
    if (!d) return;
    if (!d.state) {
      // Could not be opened (not found, no right, too many files): saved as before, without live editing.
      this.docs.delete(d.path);
      this.wanted = this.wanted.filter((p) => p !== d.path);
      if (m.code !== 'not-found') this.hooks.problem(d.path, m.code);
      this.hooks.released(d.path);
      this.count();
      return;
    }
    if (m.code === 'not-open') {
      this.restart(d);
      return;
    }
    // The server refused the own changes (read only, licence, too large, invalid): they are taken back.
    this.hooks.problem(d.path, m.code);
    if (m.code === 'read-only' || m.code === 'license') d.canEdit = false;
    this.discard(d);
  }

  /** Open again from the start; own unconfirmed changes are merged into the server's text. */
  private restart(d: Doc) {
    d.base = this.confirmedText(d);
    d.pending = this.unconfirmedChanges(d);
    d.state = null;
    d.confirmed = null;
    d.waiting = true;
    d.inFlight = 0;
    if (this.connected) this.link?.send({ t: 'open', path: d.path });
  }

  /** Take back the own unconfirmed changes: the text is the server's again. */
  private discard(d: Doc) {
    const confirmed = this.confirmedText(d);
    d.base = confirmed;
    d.pending = null;
    d.state = null;
    d.confirmed = null;
    d.waiting = true;
    d.inFlight = 0;
    const current = this.hooks.text(d.path) ?? '';
    if (confirmed !== null && confirmed !== current) this.hooks.apply(d.path, confirmed, diffChanges(current, confirmed));
    if (this.connected) this.link?.send({ t: 'open', path: d.path });
  }

  /** Own changes the server has not confirmed, as one ChangeSet on the confirmed text. */
  private unconfirmedChanges(d: Doc): ChangeSet | null {
    if (!d.state) return d.pending;
    const updates = sendableUpdates(d.state);
    if (!updates.length) return null;
    return updates.map((u) => u.changes).reduce((a, b) => a.compose(b));
  }

  /** The text as the server last confirmed it. */
  private confirmedText(d: Doc): string | null {
    return d.confirmed ? d.confirmed.toString() : d.base;
  }

  private push(d: Doc) {
    if (!d.state || !d.id || d.waiting || !this.connected || d.inFlight > 0 || !d.canEdit) return;
    const updates = sendableUpdates(d.state);
    if (!updates.length) {
      this.settle();
      return;
    }
    d.inFlight = updates.length;
    this.link!.send({ t: 'push', file: d.id, version: getSyncedVersion(d.state), steps: updates.map((u) => u.changes.toJSON()) });
  }

  private unsentOf(d: Doc) {
    return (d.pending !== null && !d.pending.empty) || (d.state !== null && sendableUpdates(d.state).length > 0);
  }

  private unsent() {
    for (const d of this.docs.values()) if (this.unsentOf(d)) return true;
    return false;
  }

  private count() {
    let n = 0;
    for (const d of [...this.docs.values()]) {
      if (this.unsentOf(d)) n++;
      else if (d.leaving) this.release(d);
    }
    live.unconfirmed = n;
    if (!n) this.settle();
  }

  private settle() {
    const waiting = this.idle;
    this.idle = [];
    for (const done of waiting) done();
  }
}

