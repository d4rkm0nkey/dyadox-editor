// Standalone server for all projects (started by cli.ts).
//
//   GET  /_dyadox/ping                 → { app: 'dyadox', version, pid }       (without login)
//   POST /_dyadox/open  { dir }        → { id, url, windows }                     (token from the CLI)
//   POST /_dyadox/stop                 → stops the daemon                         (token from the CLI)
//   GET  /p/<id>/?ticket=…               → sets the session cookie and redirects to /p/<id>/
//   *    /p/<id>/api/…, /p/<id>/files/…  → docsHandler, prefsHandler, aiHandler     (cookie)
//   GET  /p/<id>/…                       → built frontend (dist/)
//
// Security: the server can write files and runs for a long time. Therefore it only listens on 127.0.0.1,
// only accepts matching Host headers (against DNS rebinding) and requires a cookie with SameSite=Strict for
// everything that reads or writes data. Only who presents a one-time ticket from the CLI gets the cookie;
// for this the CLI reads the token from a file only the user may read.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { docsHandler } from './docsApi';
import { prefsHandler } from './prefsApi';
import { aiHandler } from './aiApi';
import { fsStorage } from './storage/fsStorage';
import { docsRoot } from './storage/inside';
import { folderTrusted, patchPrefs, readPrefs, stateDir } from './prefs';
import { getLocale, t } from '../src/core/i18n/index';

export { APP_VERSION as VERSION } from '../src/core/version';
import { APP_VERSION as VERSION } from '../src/core/version';
export const DEFAULT_PORT = 5180;

/** After this much time without an open window the daemon exits. */
const IDLE_MS = Number(process.env.DYADOX_IDLE_MS) || 60_000;

export const tokenFile = () => path.join(stateDir(), 'token');
export const daemonFile = () => path.join(stateDir(), 'daemon.json');
const projectsFile = () => path.join(stateDir(), 'projects.json');

/** Secret token of the user, stays the same across restarts (otherwise open windows would be logged out). */
export async function ensureToken(): Promise<string> {
  try {
    const t = (await fs.readFile(tokenFile(), 'utf8')).trim();
    if (t.length >= 32) return t;
  } catch { /* create a new one */ }
  const t = randomBytes(32).toString('hex');
  await fs.mkdir(stateDir(), { recursive: true });
  await fs.writeFile(tokenFile(), t + '\n', { mode: 0o600 });
  await fs.chmod(tokenFile(), 0o600);
  return t;
}

/** Stable project ID from folder name and path: the same docs always have the same address. */
export function projectId(root: string): string {
  const abs = path.resolve(root);
  let name = path.basename(abs);
  if (name === 'docs' || name === 'doku' || name === 'doc') name = path.basename(path.dirname(abs)) || name;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'projekt';
  return `${slug}-${createHash('sha256').update(abs).digest('hex').slice(0, 8)}`;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json', '.wasm': 'application/wasm',
};

interface Project {
  id: string;
  root: string;
  docs: ReturnType<typeof docsHandler>;
  prefs: ReturnType<typeof prefsHandler>;
}

export interface DaemonOptions { port: number; distDir: string }

export async function startDaemon({ port, distDir }: DaemonOptions) {
  const token = await ensureToken();
  const cookieName = `dyadox_${port}`;
  const tickets = new Map<string, { id: string; until: number }>();
  const projects = new Map<string, Project>();
  const ai = aiHandler();
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);

  const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

  function send(res: ServerResponse, status: number, body: unknown, type = 'application/json') {
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  }

  async function readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }

  function cookie(req: IncomingMessage): string {
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === cookieName) return v.join('=');
    }
    return '';
  }

  // ------------------------------------------------------------------------------------------
  // Projects

  let idleSince = Date.now();
  const windows = () => [...projects.values()].reduce((n, p) => n + p.docs.clientCount(), 0);

  const opening = new Map<string, Promise<Project>>();
  function openProject(root: string): Promise<Project> {
    const id = projectId(root);
    const known = projects.get(id);
    if (known) return Promise.resolve(known);
    // Two simultaneous calls for the same project must not create two watchers
    if (!opening.has(id)) opening.set(id, createProject(root).finally(() => opening.delete(id)));
    return opening.get(id)!;
  }

  async function createProject(root: string): Promise<Project> {
    const abs = path.resolve(root);
    const id = projectId(abs);
    if (!statSync(abs, { throwIfNoEntry: false })?.isDirectory()) throw new Error(t('cli.notAFolder', { path: abs }));
    docsRoot(abs);   // throws if a repo brings the folder as a link that leads out
    const docs = docsHandler(fsStorage(abs), () => folderTrusted(abs));
    docs.onClients(() => { if (!windows()) idleSince = Date.now(); });
    const p: Project = { id, root: abs, docs, prefs: prefsHandler(abs) };
    projects.set(id, p);
    // Remember, so that an open window can keep working after a restart of the daemon
    await patchPrefs(projectsFile(), { [id]: abs }).catch(() => undefined);
    return p;
  }

  async function findProject(id: string): Promise<Project | null> {
    const p = projects.get(id);
    if (p) return p;
    const known = await readPrefs(projectsFile()).catch(() => ({} as Record<string, unknown>));
    const root = known[id];
    if (typeof root !== 'string' || projectId(root) !== id) return null;
    return openProject(root).catch(() => null);
  }

  // ------------------------------------------------------------------------------------------
  // Frontend

  async function serveStatic(res: ServerResponse, rel: string) {
    const file = path.join(distDir, path.normalize('/' + rel));
    const st = statSync(file, { throwIfNoEntry: false });
    if (!st?.isFile()) return send(res, 404, t('cli.serverNotFound'), 'text/plain; charset=utf-8');
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
    // Files in assets/ carry a hash in their name and never change
    res.setHeader('Cache-Control', rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-store');
    createReadStream(file).pipe(res);
  }

  const loginHint = () => `<!doctype html><html lang="${getLocale()}"><meta charset="utf-8"><title>Dyadox</title>
<body style="font:16px system-ui;max-width:36em;margin:4em auto;line-height:1.5">
<h1>Dyadox</h1><p>${t('cli.loginHint')}</p>
<pre style="background:#f3f3f3;padding:.8em">dyadox</pre></body>`;

  // ------------------------------------------------------------------------------------------
  // Requests

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (!allowedHosts.has(req.headers.host ?? '')) return send(res, 403, { error: t('cli.serverUnknownHost') });
    const origin = req.headers.origin;
    const reading = req.method === 'GET' || req.method === 'HEAD';
    // Foreign pages must not trigger anything; `null` comes from sandbox iframes and file://
    if (origin && (origin === 'null' ? !reading : !allowedHosts.has(origin.replace(/^https?:\/\//, '')))) return send(res, 403, { error: t('cli.serverForeignOrigin') });

    const url = new URL(req.url ?? '/', 'http://x');

    if (url.pathname === '/_dyadox/ping') return send(res, 200, { app: 'dyadox', version: VERSION, pid: process.pid });
    if (url.pathname.startsWith('/_dyadox/')) {
      if (req.method !== 'POST' || !same(String(req.headers['x-dyadox-token'] ?? ''), token)) return send(res, 401, { error: t('cli.serverNotLoggedIn') });
      if (url.pathname === '/_dyadox/open') {
        const { dir } = JSON.parse(await readBody(req)) as { dir: string };
        const p = await openProject(dir);
        const ticket = randomBytes(24).toString('hex');
        tickets.set(ticket, { id: p.id, until: Date.now() + 60_000 });
        return send(res, 200, { id: p.id, root: p.root, url: `http://127.0.0.1:${port}/p/${p.id}/?ticket=${ticket}`, windows: p.docs.clientCount() });
      }
      if (url.pathname === '/_dyadox/stop') {
        send(res, 200, { ok: true });
        return shutdown();
      }
      return send(res, 404, { error: t('cli.serverUnknownCall') });
    }

    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, loginHint(), 'text/html; charset=utf-8');

    const m = url.pathname.match(/^\/p\/([a-z0-9-]+)(\/.*)?$/);
    if (!m) return send(res, 404, t('cli.serverNotFound'), 'text/plain; charset=utf-8');
    const [, id, rest] = m;
    if (!rest) { res.statusCode = 308; res.setHeader('Location', `/p/${id}/${url.search}`); return res.end(); }

    // Exchange the ticket for a cookie, then continue without the ticket in the address
    const ticket = url.searchParams.get('ticket');
    if (ticket) {
      const t = tickets.get(ticket);
      tickets.delete(ticket);
      if (!t || t.until < Date.now() || t.id !== id) return send(res, 401, loginHint(), 'text/html; charset=utf-8');
      res.statusCode = 303;
      res.setHeader('Set-Cookie', `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`);
      res.setHeader('Location', `/p/${id}/`);
      return res.end();
    }

    const sub = rest.slice(1); // without the leading slash
    const isData = sub.startsWith('api/') || sub.startsWith('files/');
    if (!isData) {
      // The frontend itself is not secret; data only with a cookie
      return serveStatic(res, sub === '' ? 'index.html' : sub);
    }

    if (!same(cookie(req), token)) return send(res, 401, { error: t('cli.serverOpenFromConsole') });
    const p = await findProject(id);
    if (!p) return send(res, 404, { error: t('cli.serverUnknownProject', { id }) });

    // Handlers only know paths without /p/<id>
    req.url = rest + url.search;
    const next = () => send(res, 404, { error: t('cli.serverUnknownCall') });
    if (rest.startsWith('/api/ai/')) return ai(req, res, next);
    if (rest === '/api/prefs') return p.prefs(req, res, next);
    return p.docs.handle(req, res, next);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => { if (!res.headersSent) send(res, 500, { error: (e as Error).message }); else res.end(); });
  });

  // Clean up expired tickets and exit without open windows
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, t] of tickets) if (t.until < now) tickets.delete(k);
    if (!windows() && now - idleSince > IDLE_MS) shutdown();
  }, 5_000);

  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    for (const p of projects.values()) p.docs.close();
    await fs.rm(daemonFile(), { force: true });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  await fs.writeFile(daemonFile(), JSON.stringify({ port, pid: process.pid, version: VERSION, started: new Date().toISOString() }, null, 2) + '\n');
  return { server, shutdown, openProject };
}
