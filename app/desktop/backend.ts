// Backend of the editor (src/core/backend.ts) on the files of this computer. Rust reads, writes and watches
// (src-tauri/src/); here are the parts shared with the web app: line endings, byte order mark and encoding
// (local/textFormat.ts), and what a single file shows of the files next to it.
import type { Backend, Change, FileEvent, KeyBinding, PathText, PrefKind, Prefs, TextFile } from '../src/core/backend';
import type { FileEntry } from '../src/core/store';
import { linksIn } from '../src/core/linkCheck';
import { dirname, ext } from '../src/core/paths';
import { decodeText, DEFAULT_FORMAT, encodeText, type ReadOnlyReason, type TextFormat } from '../local/textFormat';
import { failure, type Bridge } from './bridge';
import { td, type DesktopKey } from './i18n';

/** Why a file can only be read. */
export type Lock = ReadOnlyReason | 'file';

const LOCKS: Record<Lock, DesktopKey> = {
  'mixed-eol': 'lockMixedEol', 'utf-16': 'lockUtf16', encoding: 'lockEncoding', binary: 'lockBinary', file: 'lockFile',
};

export const lockText = (lock: Lock): string => td(LOCKS[lock]);

/** What Rust reports when something changes on disk (src-tauri/src/watch.rs, Batch). */
interface Batch { events: Omit<FileEvent, 'own'>[]; reset: boolean; gone?: boolean }

export interface DesktopOptions {
  bridge: Bridge;
  /** The only file, by its name on disk; without it a whole folder. */
  only?: string | null;
  /** Address of files for the web view, ends with `/`. */
  files: string;
  /** A file turned out to be readable only, or writable again. */
  onLock?(): void;
  /** The folder has more entries than are listed. */
  onTruncated?(shown: number): void;
  /** The folder itself disappeared (true) or is back (false). */
  onGone?(gone: boolean): void;
  /** An image or attachment has new content under the same address. */
  onMedia?(path: string): void;
  /** A rename would change links in pages that can only be read: go on without these? Without this function it fails. */
  askLockedLinks?(pages: { path: string; reason: string }[]): Promise<boolean>;
  /** After a rename: `left` kept their links, and what links are in `unread` nobody knows, as they cannot be read. */
  onLinksLeft?(left: string[], unread: string[]): void;
  /** A file has grown so much that it could not be opened again. Said once for each. */
  onLarge?(path: string): void;
}

export interface DesktopBackend extends Backend {
  /** The only file; null with a folder. */
  readonly only: string | null;
  /** Why the file can only be read, null if it can be changed (or was not read yet). */
  lockOf(path: string): Lock | null;
}

interface Known { format: TextFormat; lock: Lock | null }

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const layoutOf = (file: string) => file.replace(/\.[^./]+$/, '') + '/layout.json';

export function desktopBackend(o: DesktopOptions): DesktopBackend {
  const only = o.only ?? null;
  const call = <T>(command: string, args?: Record<string, unknown> | Uint8Array, headers?: Record<string, string>): Promise<T> =>
    o.bridge.invoke<T>(command, args, headers && { headers }).catch((e: unknown) => { throw failure(e, command); });

  const known = new Map<string, Known>();
  /** Files that exist but could not be read. */
  const unread = new Set<string>();
  const large = new Set<string>();
  let listener: { file(e: FileEvent): void } | undefined;

  /** The answer of `read_text`: a byte (may be changed), the version (32 bytes), the content. */
  function decode(path: string, answer: Uint8Array): TextFile {
    const text = decodeText(answer.subarray(33));
    const lock: Lock | null = !text.editable ? text.reason : answer[0] ? null : 'file';
    const before = known.get(path);
    known.set(path, { format: text.format, lock });
    unread.delete(path);
    if ((before?.lock ?? null) !== lock) o.onLock?.();
    return { text: text.text, version: hex(answer.subarray(1, 33)) };
  }

  /** Null only if the file does not exist: anything else keeps it closed, with the reason (failure). */
  async function readText(path: string): Promise<TextFile | null> {
    try {
      return decode(path, new Uint8Array(await call<ArrayBuffer>('read_text', { path })));
    } catch (e) {
      if ((e as { code?: string }).code === 'not-found') { unread.delete(path); return null; }
      unread.add(path);
      throw e;
    }
  }

  /** What is gone has no form any more: a new file under the same name starts afresh. */
  function forget(path: string, of: { keys(): Iterable<string>; delete(path: string): unknown }[] = [known, unread, large]) {
    for (const all of of) for (const k of [...all.keys()]) if (k === path || k.startsWith(path + '/')) all.delete(k);
  }

  /** The text as it goes into the file; as a string, because it crosses to Rust as JSON. */
  const encode = (path: string, text: string, from = known) => decoder.decode(encodeText(text, from.get(path)?.format ?? DEFAULT_FORMAT));

  // --- A single file: what it shows of the files next to it ---------------------------------------

  /** Files the text of `path` shows: images, views and the positions of its diagrams. Rust picks what it may give out. */
  const shownIn = (path: string, text: string) => [...linksIn(path, text).filter((l) => !l.kind).map((l) => l.target), layoutOf(path)];

  /** Tells Rust which neighbours the page shows, also those shown in its views. True if there are new ones. */
  async function showNeighbours(text: string): Promise<boolean> {
    const seen = new Set<string>();
    let any = false;
    let next = shownIn(only!, text);
    for (let depth = 0; next.length && depth < 6; depth++) {
      const fresh = [...new Set(next)].filter((p) => p !== only && !seen.has(p));
      fresh.forEach((p) => seen.add(p));
      if (fresh.length && await call<boolean>('show_neighbours', { paths: fresh })) any = true;
      const views = await Promise.all(fresh.filter((p) => ext(p) === '.viz').map((p) => readText(p).then((f) => (f ? shownIn(p, f.text) : []), () => [])));
      next = views.flat();
    }
    return any;
  }

  // --- Several changes in one step ------------------------------------------------------------------

  function moveKnown(from: string, to: string, all = known) {
    for (const [path, k] of [...all]) {
      if (path !== from && !path.startsWith(from + '/')) continue;
      all.delete(path);
      all.set(to + path.slice(from.length), k);
    }
  }

  async function apply(changes: Change[]): Promise<{ versions: Record<string, string> }> {
    // How the files are named after each change. What is known stays under the old names until it has happened: the person
    // may think about the question for a while, or say no.
    const then = new Map(known);
    const left: { path: string; reason: string; version?: string }[] = [];
    const out: Change[] = [];
    for (const c of changes) {
      if (c.op === 'rename') moveKnown(c.from, c.to, then);
      if (c.op === 'remove') forget(c.path, [then]);
      if (c.op !== 'write') { out.push(c); continue; }
      const lock = then.get(c.path)?.lock;
      if (lock) left.push({ path: c.path, reason: lockText(lock), version: c.version });
      else out.push({ ...c, text: encode(c.path, c.text, then) });
    }
    const renames = changes.filter((c) => c.op === 'rename');
    if (left.length) {
      if (!o.askLockedLinks || !renames.length) throw new Error(td('errorLocked', { path: left[0].path, reason: left[0].reason }));
      if (!(await o.askLockedLinks(left))) throw new Error(td('linksCancelled'));
    }
    const versions = await call<Record<string, string>>('apply', { changes: out });
    for (const c of out) {
      if (c.op === 'rename') {
        moveKnown(c.from, c.to);
        for (const p of [...unread]) if (p === c.from || p.startsWith(c.from + '/')) { unread.delete(p); unread.add(c.to + p.slice(c.from.length)); }
      } else if (c.op === 'remove') forget(c.path);
      else if (!known.has(c.path)) known.set(c.path, { format: DEFAULT_FORMAT, lock: null });
    }
    // Pages and views only: nothing else has links
    const blind = renames.length ? [...unread].filter((p) => ['.md', '.viz'].includes(ext(p))) : [];
    if (left.length || blind.length) window.setTimeout(() => void keepAsOnDisk(left.map((l) => l.path), blind));
    // Those that were left out are still at the version they had
    for (const l of left) if (l.version) versions[l.path] = l.version;
    return { versions };
  }

  /** The editor counts every text of a step as written. For those that were left out it reads the disk again. */
  async function keepAsOnDisk(paths: string[], blind: string[]) {
    for (const path of paths) listener?.file({ event: 'change', path, own: false });
    await Promise.all(paths.map((p) => readText(p).catch(() => null)));
    // After the editor's own notice that they have changed
    window.setTimeout(() => o.onLinksLeft?.(paths, blind), 100);
  }

  return {
    fileUrl: (path) => o.files + encodeURI(path).replace(/[?#]/g, encodeURIComponent),

    async listFiles() {
      if (only !== null) {
        const text = await readText(only).catch(() => null);
        if (text) await showNeighbours(text.text);
      }
      const list = await call<{ root: string; files: FileEntry[]; truncated: boolean }>('list_files');
      if (list.truncated) o.onTruncated?.(list.files.length);
      const { files } = list;
      // The folders of the neighbours too, so that nothing counts as missing
      const dirs = only === null ? [] : [...new Set(files.map((f) => dirname(f.path)).filter(Boolean))].map((path): FileEntry => ({ path, type: 'dir' }));
      return { root: list.root, files: [...dirs, ...files] };
    },

    readText,

    async readTexts() {
      const all = new Uint8Array(await call<ArrayBuffer>('read_texts'));
      const view = new DataView(all.buffer, all.byteOffset, all.byteLength);
      const out: PathText[] = [];
      for (let at = 0; at < all.length;) {
        const nameEnd = at + 4 + view.getUint32(at, true);
        const path = decoder.decode(all.subarray(at + 4, nameEnd));
        const end = nameEnd + 4 + 33 + view.getUint32(nameEnd, true);
        out.push({ path, ...decode(path, all.subarray(nameEnd + 4, end)) });
        at = end;
      }
      return out;
    },

    async writeText(path, text, base) {
      const lock = known.get(path)?.lock;
      if (lock) throw new Error(lockText(lock));
      // Without a version the file must be new: Rust never writes over one the editor has not read (base.exists says nothing more)
      const answer = await call<{ version: string; large?: boolean } | { conflict: true; current: string | null }>('write_text', { path, text: encode(path, text), version: base.version ?? null });
      if ('conflict' in answer) return { ok: false, conflict: true, current: answer.current ?? undefined, message: td('errorConflict', { path }) };
      if (!known.has(path)) known.set(path, { format: DEFAULT_FORMAT, lock: null });
      if (answer.large && !large.has(path)) { large.add(path); o.onLarge?.(path); }
      if (path === only) void showNeighbours(text).catch(() => {});
      return { ok: true, version: answer.version };
    },

    writeRaw: (path, bytes) => call('write_raw', bytes, { path: encodeURIComponent(path) }),

    async remove(path) {
      await call('remove', { path });
      forget(path);
    },

    async rename(from, to) {
      await call('rename', { from, to });
      moveKnown(from, to);
    },

    mkdir: (path) => call('mkdir', { path }),

    apply,

    subscribe(on) {
      listener = on;
      let stopped = false;
      let stop = () => { stopped = true; };
      void o.bridge.listen<Batch>('files', (batch) => {
        if (stopped) return;
        if (batch.gone !== undefined) o.onGone?.(batch.gone);
        for (const e of batch.events) {
          on.file({ ...e, own: false });
          if (e.event === 'change' && e.version === undefined) o.onMedia?.(e.path);
          // The only file was changed outside: it may show other neighbours now
          if (e.path === only && e.event !== 'unlink') void readText(only).then((f) => f && showNeighbours(f.text)).catch(() => {});
        }
        if (batch.reset) on.reset();
      }).then(async (unlisten) => {
        const wasStopped = stopped;
        stop = () => { stopped = true; unlisten(); };
        if (wasStopped) unlisten();
        else await call('watch');
      });
      return () => stop();
    },

    prefs: {
      load: () => call<{ data: Partial<Record<PrefKind, Prefs>>; paths: Partial<Record<PrefKind, string>>; errors: Partial<Record<PrefKind, string>> }>('load_prefs'),
      save: (kind, patch) => call('save_prefs', { kind, patch }),
      saveOnExit: (kind, patch) => { void call('save_prefs', { kind, patch }).catch(() => {}); },
    },

    keyBindings: {
      async load() {
        const keys = await call<{ list: KeyBinding[]; path: string; error: string | null }>('load_keys');
        return { list: Array.isArray(keys.list) ? keys.list : [], path: keys.path, error: keys.error ?? undefined };
      },
      save: (list) => call('save_keys', { list }),
    },

    only,

    lockOf: (path) => known.get(path)?.lock ?? null,
  };
}
