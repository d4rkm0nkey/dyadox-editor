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
  /** These pages kept their links. */
  onLinksLeft?(paths: string[]): void;
}

export interface DesktopBackend extends Backend {
  /** Why the file can only be read, null if it can be changed (or was not read yet). */
  lockOf(path: string): Lock | null;
  /** Changes that could not be saved, by path with the reason. */
  readonly unsaved: ReadonlyMap<string, string>;
  /** Resolves once no save is under way any more. */
  settled(): Promise<void>;
  /** The path as the disk has it. */
  onDisk(path: string): string;
}

interface Known { format: TextFormat; lock: Lock | null }

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The editor treats only `.md` as a page. A single file with another Markdown ending has this one in the editor; on disk
 * nothing changes, and as it is the only file no link can go astray.
 */
export const pageName = (name: string) => (ext(name) === '.md' ? name : name.replace(/\.[^.]+$/, '') + '.md');

const layoutOf = (file: string) => file.replace(/\.[^./]+$/, '') + '/layout.json';

export function desktopBackend(o: DesktopOptions): DesktopBackend {
  const only = o.only ?? null;
  const page = only && pageName(only);
  const onDisk = (path: string) => (page !== null && path === page ? only! : path);
  const inEditor = (path: string) => (only !== null && path === only ? page! : path);
  const call = <T>(command: string, args?: Record<string, unknown> | Uint8Array, headers?: Record<string, string>): Promise<T> =>
    o.bridge.invoke<T>(command, args, headers && { headers }).catch((e: unknown) => { throw failure(e, inEditor); });

  const known = new Map<string, Known>();
  const unsaved = new Map<string, string>();
  const writing = new Set<Promise<unknown>>();
  let listener: { file(e: FileEvent): void } | undefined;

  /** The answer of `read_text`: a byte (may be changed), the version (32 bytes), the content. */
  function decode(path: string, answer: Uint8Array): TextFile {
    const text = decodeText(answer.subarray(33));
    const lock: Lock | null = !text.editable ? text.reason : answer[0] ? null : 'file';
    const before = known.get(path);
    known.set(path, { format: text.format, lock });
    if ((before?.lock ?? null) !== lock) o.onLock?.();
    return { text: text.text, version: hex(answer.subarray(1, 33)) };
  }

  async function readText(path: string): Promise<TextFile | null> {
    try {
      const file = decode(path, new Uint8Array(await call<ArrayBuffer>('read_text', { path: onDisk(path) })));
      unsaved.delete(path);
      return file;
    } catch (e) {
      if ((e as { code?: string }).code === 'not-found') return null;
      throw e;
    }
  }

  /** Runs `job`; `settled` waits for it. */
  function counted<A extends unknown[], T>(job: (...args: A) => Promise<T>) {
    return (...args: A): Promise<T> => {
      const run = job(...args);
      const end = run.then(() => {}, () => {}).then(() => { writing.delete(end); });
      writing.add(end);
      return run;
    };
  }

  /** What is gone has no form any more: a new file under the same name starts afresh. */
  function forget(path: string) {
    for (const k of [...known.keys()]) if (k === path || k.startsWith(path + '/')) known.delete(k);
    for (const k of [...unsaved.keys()]) if (k === path || k.startsWith(path + '/')) unsaved.delete(k);
  }

  /** The text as it goes into the file; as a string, because it crosses to Rust as JSON. */
  const encode = (path: string, text: string) => decoder.decode(encodeText(text, known.get(path)?.format ?? DEFAULT_FORMAT));

  // --- A single file: what it shows of the files next to it ---------------------------------------

  /** Files the text of `path` shows: images, views and the positions of its diagrams. Rust picks what it may give out. */
  const shownIn = (path: string, text: string) => [...linksIn(path, text).filter((l) => !l.kind).map((l) => l.target), layoutOf(path)];

  /** Tells Rust which neighbours the page shows, also those shown in its views. True if there are new ones. */
  async function showNeighbours(text: string): Promise<boolean> {
    const seen = new Set<string>();
    let any = false;
    let next = shownIn(page!, text);
    for (let depth = 0; next.length && depth < 6; depth++) {
      const fresh = [...new Set(next)].filter((p) => p !== page && !seen.has(p));
      fresh.forEach((p) => seen.add(p));
      if (fresh.length && await call<boolean>('show_neighbours', { paths: fresh })) any = true;
      const views = await Promise.all(fresh.filter((p) => ext(p) === '.viz').map((p) => readText(p).then((f) => (f ? shownIn(p, f.text) : []), () => [])));
      next = views.flat();
    }
    return any;
  }

  // --- Several changes in one step ------------------------------------------------------------------

  function moveKnown(from: string, to: string) {
    for (const [path, k] of [...known]) {
      if (path !== from && !path.startsWith(from + '/')) continue;
      known.delete(path);
      known.set(to + path.slice(from.length), k);
    }
  }

  async function apply(changes: Change[]): Promise<{ versions: Record<string, string> }> {
    const before = new Map(known);
    const left: { path: string; reason: string }[] = [];
    try {
      const out: Change[] = [];
      for (const c of changes) {
        if (c.op === 'rename') moveKnown(c.from, c.to);
        if (c.op === 'remove') forget(c.path);
        if (c.op !== 'write') { out.push(c); continue; }
        const lock = known.get(c.path)?.lock;
        if (lock) left.push({ path: c.path, reason: lockText(lock) });
        else out.push({ ...c, text: encode(c.path, c.text) });
      }
      if (left.length) {
        if (!o.askLockedLinks || !changes.some((c) => c.op === 'rename')) throw new Error(td('errorLocked', left[0]));
        if (!(await o.askLockedLinks(left))) throw new Error(td('linksCancelled'));
      }
      const versions = await call<Record<string, string>>('apply', { changes: out });
      for (const c of out) if (c.op === 'write' && !known.has(c.path)) known.set(c.path, { format: DEFAULT_FORMAT, lock: null });
      if (left.length) window.setTimeout(() => void keepAsOnDisk(left.map((l) => l.path)));
      return { versions };
    } catch (e) {
      // Nothing has changed on disk
      known.clear();
      before.forEach((k, path) => known.set(path, k));
      throw e;
    }
  }

  /** The editor counts every text of a step as written. For those that were left out it reads the disk again. */
  async function keepAsOnDisk(paths: string[]) {
    for (const path of paths) listener?.file({ event: 'change', path, own: false });
    await Promise.all(paths.map((p) => readText(p).catch(() => null)));
    // After the editor's own notice that they have changed
    window.setTimeout(() => o.onLinksLeft?.(paths), 100);
  }

  return {
    fileUrl: (path) => o.files + encodeURI(path).replace(/[?#]/g, encodeURIComponent),

    async listFiles() {
      if (page !== null) {
        const text = await readText(page).catch(() => null);
        if (text) await showNeighbours(text.text);
      }
      const list = await call<{ root: string; files: FileEntry[]; truncated: boolean }>('list_files');
      if (list.truncated) o.onTruncated?.(list.files.length);
      const files = list.files.map((f) => ({ ...f, path: inEditor(f.path) }));
      // The folders of the neighbours too, so that nothing counts as missing
      const dirs = page === null ? [] : [...new Set(files.map((f) => dirname(f.path)).filter(Boolean))].map((path): FileEntry => ({ path, type: 'dir' }));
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

    writeText: counted(async (path, text, base) => {
      try {
        const lock = known.get(path)?.lock;
        if (lock) throw new Error(lockText(lock));
        const answer = await call<{ version: string } | { conflict: true; current: string | null }>('write_text', { path: onDisk(path), text: encode(path, text), version: base.version ?? null });
        if ('conflict' in answer) {
          const message = td('errorConflict', { path });
          unsaved.set(path, message);
          return { ok: false, conflict: true, current: answer.current ?? undefined, message };
        }
        unsaved.delete(path);
        if (!known.has(path)) known.set(path, { format: DEFAULT_FORMAT, lock: null });
        if (path === page) void showNeighbours(text).catch(() => {});
        return { ok: true, version: answer.version };
      } catch (e) {
        unsaved.set(path, (e as Error).message);
        throw e;
      }
    }),

    writeRaw: counted((path, bytes) => call('write_raw', bytes, { path: encodeURIComponent(path) })),

    async remove(path) {
      await call('remove', { path: onDisk(path) });
      forget(path);
    },

    async rename(from, to) {
      await call('rename', { from, to });
      moveKnown(from, to);
    },

    mkdir: (path) => call('mkdir', { path }),

    apply: counted(apply),

    subscribe(on) {
      listener = on;
      let stopped = false;
      let stop = () => { stopped = true; };
      void o.bridge.listen<Batch>('files', (batch) => {
        if (stopped) return;
        if (batch.gone !== undefined) o.onGone?.(batch.gone);
        for (const e of batch.events) {
          const path = inEditor(e.path);
          on.file({ ...e, path, own: false });
          if (e.event === 'change' && e.version === undefined) o.onMedia?.(path);
          // The only file was changed outside: it may show other neighbours now
          if (path === page && e.event !== 'unlink') void readText(path).then((f) => f && showNeighbours(f.text)).catch(() => {});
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

    lockOf: (path) => known.get(path)?.lock ?? null,
    unsaved,
    async settled() { while (writing.size) await Promise.all(writing); },
    onDisk,
  };
}
