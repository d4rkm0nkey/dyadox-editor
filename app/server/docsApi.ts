// Provides a space as a small REST API (as a Vite plugin in the dev server, otherwise in the daemon).
// Where the files come from is decided by the storage implementation (server/storage/).
//   GET    /api/files                 → list of all files/folders
//   GET    /api/file?path=…           → file content (text)
//   PUT    /api/file?path=…           → write a file (creates folders)
//   DELETE /api/file?path=…           → delete a file or folder
//   PUT    /api/raw?path=…            → write a raw file (images, attachments; at most 50 MB)
//   POST   /api/rename {from,to}      → rename/move
//   POST   /api/mkdir {path}          → create a folder
//   GET    /api/events                → server-sent events on changes
//   GET    /files/<path>              → raw file (images etc.)
//   GET    /api/code-file?path=…      → code for <code-file>, read only; may go out of the space up to the Git root
//   GET    /api/git-user              → { name } from `git config user.name` (author placeholder in templates)
//   GET/PUT /api/keybindings          → the user's own keyboard shortcuts (~/.config/dyadox/keybindings.json)
import type { Plugin } from 'vite';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { configDir } from './prefs';
import { StorageError, normalizePath, type Storage, type StorageErrorCode } from './storage/storage';
import { t } from '../src/core/i18n/index';
import { fromForm, RUNS_SCRIPTS } from './requests';

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.json': 'application/json', '.css': 'text/css',
  '.md': 'text/markdown; charset=utf-8', '.viz': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
  '.csv': 'text/csv; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel', '.ppt': 'application/vnd.ms-powerpoint',
  '.odt': 'application/vnd.oasis.opendocument.text', '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
};

/** Largest raw file accepted via PUT /api/raw. */
export const MAX_RAW = 50 * 1024 * 1024;

class TooLarge extends Error {}

const STATUS: Record<StorageErrorCode, number> = { 'not-found': 404, conflict: 409, 'invalid-path': 400 };

type Next = () => void;
export type FsEvent = { event: string; path: string; own: boolean };

/** Handler without Vite: for the dev server (docsApi) and the standalone server (daemon.ts). */
/** `scripts`: may the docs run scripts (folderTrusted in prefs.ts)? Without it they may not. */
export function docsHandler(storage: Storage, scripts: () => boolean | Promise<boolean> = () => false) {
  async function readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }

  /** Raw content with an upper limit; aborts as soon as it is exceeded. */
  async function readBytes(req: IncomingMessage, max: number): Promise<Uint8Array> {
    if (Number(req.headers['content-length'] ?? 0) > max) throw new TooLarge();
    const chunks: Buffer[] = [];
    let n = 0;
    for await (const c of req) {
      n += (c as Buffer).length;
      if (n > max) throw new TooLarge();
      chunks.push(c as Buffer);
    }
    return new Uint8Array(Buffer.concat(chunks));
  }

  function send(res: ServerResponse, status: number, body: unknown, type = 'application/json') {
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.end(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body));
  }

  const clients = new Set<ServerResponse>();
  // Briefly remember own writes, so that the client can recognize its own echo: per normalized path (as watch()
  // reports it) the hashes of what was written (null = deleted). An event counts as own only if the file on disk
  // matches one of them, so a change from outside right after an own write is still reported. Several entries,
  // because the event of one autosave may arrive when the next one is already on disk.
  const OWN_MS = 1500;
  const ownWrites = new Map<string, { hash: string | null; time: number }[]>();
  const hash = (content: string | Uint8Array) => createHash('sha1').update(content).digest('hex');
  const markOwn = (p: string, content: string | Uint8Array | null) => {
    const key = normalizePath(p), now = Date.now();
    ownWrites.set(key, [...(ownWrites.get(key) ?? []).filter((w) => w.time > now - OWN_MS), { hash: content === null ? null : hash(content), time: now }]);
  };
  /** disk: hash of the file for add/change, undefined if it is gone. */
  function isOwn(event: string, rel: string, disk: string | undefined): boolean {
    const recent = (ownWrites.get(rel) ?? []).filter((w) => w.time > Date.now() - OWN_MS);
    if (!recent.length) return false;
    if (event === 'unlink' || event === 'unlinkDir') return recent.some((w) => w.hash === null);
    if (event !== 'add' && event !== 'change') return true;
    return disk !== undefined && recent.some((w) => w.hash === disk);
  }

  const listeners = new Set<(e: FsEvent) => void>();
  // Reading the file is asynchronous: one chain keeps the events in order
  let queue = Promise.resolve();
  /** seen: hash reported before; the file is reported again only if it has changed since. */
  function report(event: string, rel: string, seen?: string) {
    queue = queue.then(async () => {
      const disk = event === 'add' || event === 'change' ? await storage.readBytes(rel).then(hash, () => undefined) : undefined;
      if (seen && (disk === undefined || disk === seen)) return;
      const e: FsEvent = { event, path: rel, own: isOwn(event, rel, disk) };
      const msg = `data: ${JSON.stringify(e)}\n\n`;
      for (const c of clients) c.write(msg);
      for (const l of listeners) l(e);
      // The watcher drops a change within 50 ms of the previous one: look again whether the file is still as reported
      if (disk) setTimeout(() => report('change', rel, disk), 100);
    }).catch((err) => console.error('[dyadox] file event:', (err as Error).message));
  }
  const unwatch = storage.watch(({ event, path: rel }) => report(event, rel));

  async function handle(req: IncomingMessage, res: ServerResponse, next: Next) {
    const url = new URL(req.url ?? '/', 'http://x');
    try {
      if (fromForm(req)) return send(res, 403, { error: t('cli.serverForm') });
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write(': ok\n\n');
        clients.add(res);
        onClients?.(clients.size);
        req.on('close', () => { clients.delete(res); onClients?.(clients.size); });
        return;
      }
      if (url.pathname === '/api/git-user' && req.method === 'GET') return send(res, 200, { name: storage.gitUser ? await storage.gitUser() : '' });
      if (url.pathname === '/api/files') return send(res, 200, { root: storage.name, files: await storage.list() });

      // Own keyboard shortcuts: per user, not in the space (XDG_CONFIG_HOME or ~/.config)
      if (url.pathname === '/api/keybindings') {
        const file = path.join(configDir(), 'keybindings.json');
        if (req.method === 'GET') {
          if (!existsSync(file)) return send(res, 200, { path: file, bindings: [] });
          try {
            const bindings = JSON.parse(await fs.readFile(file, 'utf8'));
            return send(res, 200, { path: file, bindings: Array.isArray(bindings) ? bindings : [] });
          } catch (e) {
            return send(res, 200, { path: file, bindings: [], error: t('cli.invalidJson', { file, error: (e as Error).message }) });
          }
        }
        if (req.method === 'PUT') {
          const body = await readBody(req);
          const list = JSON.parse(body);
          if (!Array.isArray(list)) return send(res, 400, { error: t('cli.expectedList') });
          await fs.mkdir(path.dirname(file), { recursive: true });
          await fs.writeFile(file, JSON.stringify(list, null, 2) + '\n', 'utf8');
          return send(res, 200, { ok: true, path: file });
        }
      }

      if (url.pathname === '/api/file') {
        const rel = url.searchParams.get('path') ?? '';
        if (req.method === 'GET') return send(res, 200, await storage.read(rel), 'text/plain; charset=utf-8');
        if (req.method === 'PUT') {
          const content = await readBody(req);
          markOwn(rel, content);
          await storage.write(rel, content);
          return send(res, 200, { ok: true });
        }
        if (req.method === 'DELETE') {
          markOwn(rel, null);
          await storage.remove(rel);
          return send(res, 200, { ok: true });
        }
      }
      if (url.pathname === '/api/raw' && req.method === 'PUT') {
        const rel = url.searchParams.get('path') ?? '';
        if (!normalizePath(rel)) return send(res, 400, { error: t('cli.pathMissing') });
        const bytes = await readBytes(req, MAX_RAW);
        markOwn(rel, bytes);
        await storage.writeBytes(rel, bytes);
        return send(res, 200, { ok: true, size: bytes.length });
      }
      if (url.pathname === '/api/code-file' && req.method === 'GET') {
        const rel = url.searchParams.get('path') ?? '';
        const text = storage.readRepoFile ? await storage.readRepoFile(rel) : await storage.read(rel);
        return send(res, 200, text, 'text/plain; charset=utf-8');
      }
      if (url.pathname === '/api/rename' && req.method === 'POST') {
        const { from, to } = JSON.parse(await readBody(req));
        markOwn(from, null);
        markOwn(to, await storage.readBytes(from).catch(() => null));   // folder: null, its addDir counts by time
        await storage.rename(from, to);
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/mkdir' && req.method === 'POST') {
        const { path: rel } = JSON.parse(await readBody(req));
        await storage.mkdir(rel);
        return send(res, 200, { ok: true });
      }
      if (url.pathname.startsWith('/files/')) {
        const rel = decodeURIComponent(url.pathname.slice('/files/'.length));
        const type = MIME[path.extname(rel).toLowerCase()] ?? 'application/octet-stream';
        // Opened on its own, such a file would run its scripts with the access of the app
        if (RUNS_SCRIPTS.test(rel) && !await scripts()) res.setHeader('Content-Security-Policy', 'sandbox');
        return send(res, 200, await storage.readBytes(rel), type);
      }
    } catch (e) {
      if (e instanceof TooLarge) {
        res.setHeader('Connection', 'close');
        return send(res, 413, { error: t('cli.fileTooLarge', { mb: MAX_RAW / 1024 / 1024 }) });
      }
      if (e instanceof StorageError) {
        const status = STATUS[e.code];
        return url.pathname.startsWith('/files/')
          ? send(res, status, e.message, 'text/plain; charset=utf-8')
          : send(res, status, { error: e.message });
      }
      return send(res, 500, { error: (e as Error).message });
    }
    next();
  }

  let onClients: ((n: number) => void) | undefined;
  return {
    handle,
    /** Report changes another way as well (dev server: HMR WebSocket). */
    onChange(fn: (e: FsEvent) => void) { listeners.add(fn); },
    /** Called on every new or closed SSE connection (open windows). */
    onClients(fn: (n: number) => void) { onClients = fn; },
    clientCount: () => clients.size,
    close() { unwatch(); for (const c of clients) c.end(); clients.clear(); },
  };
}

export function docsApi(storage: Storage, scripts?: () => boolean | Promise<boolean>): Plugin {
  return {
    name: 'dyadox-docs-api',
    configureServer(server) {
      const h = docsHandler(storage, scripts);
      // Over the HMR WebSocket that is open anyway: does not count against the 6 HTTP connections per host
      // a browser keeps open in parallel. Otherwise ~6 open tabs block every further one.
      h.onChange((e) => server.ws.send('dyadox:fs', e));
      server.httpServer?.once('close', h.close);
      server.middlewares.use(h.handle);
    },
  };
}
