// Storage on the local file system: a folder is a space.
import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import chokidar from 'chokidar';
import { StorageError, normalizePath, type Change, type ChangeKind, type Entry, type Storage } from './storage';
import { t } from '../../src/core/i18n/index';

/** These names appear neither in the list nor in changes. */
// AGENTS.md/CLAUDE.md are instructions for AI agents (superdoc docs), not doc pages; .superdoc/ are generated files
export const IGNORED = new Set(['.git', 'node_modules', '.obsidian', '.trash', '.DS_Store', '.superdoc', 'AGENTS.md', 'CLAUDE.md']);

const isIgnored = (rel: string) => rel.split('/').some((s) => IGNORED.has(s));

/** Nearest folder with .git above (or `from` itself), otherwise null. */
export function gitRoot(from: string): string | null {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}

/** Largest file that is embedded as code. */
const MAX_CODE_FILE = 2 * 1024 * 1024;

const within = (dir: string, p: string) => {
  const r = path.relative(dir, p);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
};

export function fsStorage(dir: string): Storage {
  const root = path.resolve(dir);

  /** Absolute path for a space path. normalizePath prevents breaking out of the folder. */
  const abs = (rel: string) => path.join(root, normalizePath(rel));

  async function exists(p: string): Promise<boolean> {
    try {
      await fs.access(p);
      return true;
    } catch {
      return false;
    }
  }

  async function notFound<T>(rel: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new StorageError('not-found', t('cli.storageNotFound', { path: rel }));
      throw e;
    }
  }

  async function listDir(dirAbs: string, prefix: string): Promise<Entry[]> {
    const out: Entry[] = [];
    const entries = (await fs.readdir(dirAbs, { withFileTypes: true })).filter((e) => !IGNORED.has(e.name));
    // Get sizes per folder in parallel (for attachment cards and duplicate search)
    const sizes = await Promise.all(entries.map((e) => (e.isFile() ? fs.stat(path.join(dirAbs, e.name)).then((s) => s.size, () => undefined) : undefined)));
    for (const [i, e] of entries.entries()) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push({ path: rel, type: 'dir' });
        out.push(...(await listDir(path.join(dirAbs, e.name), rel)));
      } else if (e.isFile()) {
        out.push(sizes[i] === undefined ? { path: rel, type: 'file' } : { path: rel, type: 'file', size: sizes[i] });
      }
    }
    return out;
  }

  return {
    name: path.basename(root),

    list: () => listDir(root, ''),

    read: (rel) => notFound(rel, () => fs.readFile(abs(rel), 'utf8')),

    readBytes: (rel) => notFound(rel, async () => new Uint8Array(await fs.readFile(abs(rel)))),

    async write(rel, content) {
      const p = abs(rel);
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, content, 'utf8');
    },

    async writeBytes(rel, bytes) {
      const p = abs(rel);
      if (p === root) throw new StorageError('invalid-path', t('cli.pathMissing'));
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, bytes);
    },

    async remove(rel) {
      const p = abs(rel);
      if (p === root) throw new StorageError('invalid-path', t('cli.storageDeleteSpace'));
      await fs.rm(p, { recursive: true, force: true });
    },

    async rename(from, to) {
      const a = abs(from), b = abs(to);
      if (!(await exists(a))) throw new StorageError('not-found', t('cli.storageNotFound', { path: from }));
      if (await exists(b)) throw new StorageError('conflict', t('cli.storageExists', { path: to }));
      await fs.mkdir(path.dirname(b), { recursive: true });
      await fs.rename(a, b);
    },

    async mkdir(rel) {
      await fs.mkdir(abs(rel), { recursive: true });
    },

    // Embedding code (<code-file>): the docs usually live in docs/ of a repo, the code next to them. That is why
    // this one read-only access may go out of the space – but only up to the Git root (without Git:
    // only within the space), never into .git/ and not beyond symbolic links. All writing
    // paths stay restricted to the space via normalizePath.
    async gitUser() {
      const { execFile } = await import('node:child_process');
      return new Promise<string>((resolve) => {
        execFile('git', ['config', 'user.name'], { cwd: root, timeout: 3000 }, (err, out) => resolve(err ? '' : String(out).trim()));
      });
    },

    async readRepoFile(rel) {
      const limit = gitRoot(root) ?? root;
      const p = path.resolve(root, rel.replace(/\\/g, '/'));
      if (!within(limit, p) || path.relative(limit, p).split(path.sep).includes('.git')) {
        throw new StorageError('invalid-path', t('cli.storageOutsideRepo', { path: rel }));
      }
      return notFound(rel, async () => {
        const real = await fs.realpath(p);
        if (!within(await fs.realpath(limit), real)) throw new StorageError('invalid-path', t('cli.storageOutsideRepo', { path: rel }));
        const st = await fs.stat(real);
        if (!st.isFile()) throw new StorageError('not-found', t('cli.storageNotAFile', { path: rel }));
        if (st.size > MAX_CODE_FILE) throw new StorageError('invalid-path', t('cli.storageTooLarge', { path: rel }));
        return fs.readFile(real, 'utf8');
      });
    },

    watch(listener) {
      const watcher = chokidar.watch(root, {
        ignoreInitial: true,
        ignored: (p: string) => isIgnored(path.relative(root, p).split(path.sep).join('/')),
      });
      watcher.on('error', (e) => console.error('[superdoc] file watcher:', (e as Error).message));
      watcher.on('all', (event, p) => {
        const change: Change = { event: event as ChangeKind, path: path.relative(root, p).split(path.sep).join('/') };
        listener(change);
      });
      return () => { void watcher.close(); };
    },
  };
}
