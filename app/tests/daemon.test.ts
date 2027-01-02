import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-daemon-'));
process.env.XDG_CONFIG_HOME = path.join(home, 'config');
process.env.XDG_STATE_HOME = path.join(home, 'state');
const { startDaemon, ensureToken, projectId } = await import('../server/daemon');

const dist = path.join(home, 'dist');
await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><title>Dyadox</title>');
await fs.writeFile(path.join(dist, 'assets', 'a-123.js'), 'console.log(1)');
const docsA = path.join(home, 'repo-a', 'docs');
const docsB = path.join(home, 'repo-b');
await fs.mkdir(docsA, { recursive: true });
await fs.mkdir(docsB, { recursive: true });
await fs.writeFile(path.join(docsA, 'Start.md'), '# A');
await fs.writeFile(path.join(docsB, 'Start.md'), '# B');

// Project IDs: stable, readable, docs/ carries the name of the repo
assert.match(projectId(docsA), /^repo-a-[0-9a-f]{8}$/);
assert.equal(projectId(docsA), projectId(docsA + '/'));
assert.notEqual(projectId(docsA), projectId(docsB));

const port = 5300 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const { server } = await startDaemon({ port, distDir: dist });
const token = await ensureToken();
assert.equal((await fs.stat(path.join(home, 'state', 'dyadox', 'token'))).mode & 0o777, 0o600);

try {
  const open = (dir: string, t = token) => fetch(`${base}/_dyadox/open`, { method: 'POST', headers: { 'X-Dyadox-Token': t }, body: JSON.stringify({ dir }) });

  assert.equal((await (await fetch(`${base}/_dyadox/ping`)).json()).app, 'dyadox');
  assert.equal((await open(docsA, 'falsch'.padEnd(64, '0'))).status, 401);
  assert.equal((await open(path.join(home, 'fehlt'))).status, 500);
  // A repo brings its docs folder as a link that leads out of it
  await fs.mkdir(path.join(home, 'repo-link', '.git'), { recursive: true });
  await fs.symlink(docsB, path.join(home, 'repo-link', 'docs'));
  const linked = await open(path.join(home, 'repo-link', 'docs'));
  assert.equal(linked.status, 500);
  assert.ok((await linked.text()).includes(path.basename(docsB)), 'the message names the target');

  const a = await (await open(docsA)).json() as { id: string; url: string; windows: number };
  assert.equal(a.windows, 0);
  assert.match(a.url, new RegExp(`^${base}/p/${a.id}/\\?ticket=[0-9a-f]+$`));

  // No data without a cookie, the frontend itself is free
  assert.equal((await fetch(`${base}/p/${a.id}/api/files`)).status, 401);
  assert.equal((await fetch(`${base}/p/${a.id}/files/Start.md`)).status, 401);
  assert.equal((await fetch(`${base}/p/${a.id}/`)).status, 200);
  assert.equal((await fetch(`${base}/p/${a.id}/assets/a-123.js`)).headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await fetch(`${base}/p/${a.id}/../../etc/passwd`)).status, 404);
  assert.equal((await fetch(`${base}/p/${a.id}`, { redirect: 'manual' })).headers.get('location'), `/p/${a.id}/`);

  // Exchange the ticket for a cookie, valid only once
  const r = await fetch(a.url, { redirect: 'manual' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/p/${a.id}/`);
  const setCookie = r.headers.get('set-cookie')!;
  assert.match(setCookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await fetch(a.url, { redirect: 'manual' })).status, 401);
  const cookie = setCookie.split(';')[0];
  const get = (p: string, h: Record<string, string> = {}) => fetch(`${base}${p}`, { headers: { cookie, ...h } });

  const files = await (await get(`/p/${a.id}/api/files`)).json() as { files: unknown[] };
  assert.ok(JSON.stringify(files).includes('Start.md'));
  assert.equal(await (await get(`/p/${a.id}/api/file?path=Start.md`)).text(), '# A');
  assert.equal(await (await get(`/p/${a.id}/files/Start.md`)).text(), '# A');

  // Second project with its own files and its own project state
  const b = await (await open(docsB)).json() as { id: string };
  assert.equal(await (await get(`/p/${b.id}/api/file?path=Start.md`)).text(), '# B');
  await fetch(`${base}/p/${a.id}/api/prefs?kind=project`, { method: 'POST', headers: { cookie }, body: JSON.stringify({ 'tree.expanded': ['X'] }) });
  assert.deepEqual((await (await get(`/p/${a.id}/api/prefs`)).json()).project, { 'tree.expanded': ['X'] });
  assert.deepEqual((await (await get(`/p/${b.id}/api/prefs`)).json()).project, {});
  // same folder = same ID, no second project
  assert.equal((await (await open(docsA + '/')).json()).id, a.id);

  // Protection against foreign pages and DNS rebinding
  const put = (h: Record<string, string>) => fetch(`${base}/p/${a.id}/api/file?path=x.md`, { method: 'PUT', headers: { cookie, ...h }, body: 'böse' }); // i18n-ok test data
  assert.equal((await put({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await put({ origin: 'null' })).status, 403);
  // fetch replaces the Host header, hence http.request
  const rebound = await new Promise<number>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: `/p/${a.id}/api/files`, headers: { host: `evil.example:${port}`, cookie } }, (res) => { res.resume(); resolve(res.statusCode!); }).on('error', reject);
  });
  assert.equal(rebound, 403);
  await assert.rejects(fs.access(path.join(docsA, 'x.md')));
  assert.equal((await put({ origin: base })).status, 200);
  assert.equal(await fs.readFile(path.join(docsA, 'x.md'), 'utf8'), 'böse'); // i18n-ok test data

  // open windows = SSE connections
  const ctrl = new AbortController();
  const sse = await fetch(`${base}/p/${a.id}/api/events`, { headers: { cookie }, signal: ctrl.signal });
  assert.equal(sse.status, 200);
  assert.equal((await (await open(docsA)).json()).windows, 1);
  ctrl.abort();

  // unknown ID
  assert.equal((await get('/p/gibts-nicht-12345678/api/files')).status, 404);

  console.log('daemon: ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  server.closeAllConnections();
  server.close();
  await fs.rm(home, { recursive: true, force: true });
  process.exit(process.exitCode ?? 0);
}
