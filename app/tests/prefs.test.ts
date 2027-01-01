import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

const home = await fs.mkdtemp(path.join(os.tmpdir(), 'dyadox-prefs-'));
process.env.XDG_CONFIG_HOME = path.join(home, 'config');
process.env.XDG_STATE_HOME = path.join(home, 'state');
const { PrefsError, patchPrefs, prefsFile, projectFile, readPrefs } = await import('../server/prefs');
const { prefsHandler } = await import('../server/prefsApi');
const { setLocale } = await import('../src/core/i18n/index');
// The expected error message below is German
setLocale('de');

try {
  // Paths follow XDG
  assert.equal(prefsFile('settings', '/x'), path.join(home, 'config', 'dyadox', 'settings.json'));
  assert.equal(prefsFile('state', '/x'), path.join(home, 'state', 'dyadox', 'state.json'));
  // one file per project; the same folder name in another place gives another one
  assert.match(projectFile('/a/docs'), /projects\/docs-[0-9a-f]{12}\.json$/);
  assert.notEqual(projectFile('/a/docs'), projectFile('/b/docs'));
  assert.equal(projectFile('/a/docs/'), projectFile('/a/docs'));

  // missing file = empty; a patch sets and removes
  const f = prefsFile('settings', '/x');
  assert.deepEqual(await readPrefs(f), {});
  await patchPrefs(f, { 'vim.enabled': true, 'editor.mode': 'raw' });
  await patchPrefs(f, { 'editor.mode': null, 'tips.enabled': false });
  assert.deepEqual(await readPrefs(f), { 'tips.enabled': false, 'vim.enabled': true });
  assert.match(await fs.readFile(f, 'utf8'), /^\{\n {2}"tips\.enabled": false,\n {2}"vim\.enabled": true\n\}\n$/);

  // many simultaneous patches do not get lost (two windows)
  await Promise.all(Array.from({ length: 20 }, (_, i) => patchPrefs(f, { [`k${i}`]: i })));
  assert.equal(Object.keys(await readPrefs(f)).length, 22);

  // a broken file is reported and never overwritten
  await fs.writeFile(f, '{ "vim.enabled": true, // Kommentar\n}');
  await assert.rejects(readPrefs(f), PrefsError);
  await assert.rejects(patchPrefs(f, { x: 1 }), PrefsError);
  assert.match(await fs.readFile(f, 'utf8'), /Kommentar/);
  await fs.writeFile(f, '[1]');
  await assert.rejects(readPrefs(f), PrefsError);
  await fs.rm(f);

  // HTTP
  const handler = prefsHandler(path.join(home, 'meine-doku'));
  async function call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
    Object.assign(req, { method, url, headers });
    let status = 0; let out = '';
    const res = { statusCode: 0, setHeader() {}, end(b: string) { status = this.statusCode; out = b; } } as unknown as ServerResponse;
    let passed = false;
    await handler(req, res, () => { passed = true; });
    return { status, json: out ? JSON.parse(out) : undefined, passed };
  }
  assert.equal((await call('GET', '/api/files')).passed, true);
  assert.equal((await call('POST', '/api/prefs?kind=project', { 'tree.expanded': ['A'] })).status, 200);
  assert.equal((await call('POST', '/api/prefs?kind=nope', {})).status, 400);
  assert.equal((await call('POST', '/api/prefs?kind=state', [1])).status, 400);
  // A form in the docs cannot allow the scripts of its folder; the app itself (fetch, sendBeacon) can
  assert.equal((await call('POST', '/api/prefs?kind=project', { trusted: true }, { 'sec-fetch-mode': 'navigate' })).status, 403);
  for (const mode of ['cors', 'no-cors']) assert.equal((await call('POST', '/api/prefs?kind=project', {}, { 'sec-fetch-mode': mode })).status, 200);
  const got = await call('GET', '/api/prefs');
  assert.deepEqual(got.json.project, { 'tree.expanded': ['A'] });
  assert.deepEqual(got.json.settings, {});
  assert.match(got.json.paths.project, /meine-doku-/);
  await fs.writeFile(prefsFile('settings', '/x'), 'kaputt');
  assert.match((await call('GET', '/api/prefs')).json.errors.settings, /kein gültiges JSON/);
  setLocale('en');
  assert.match((await call('GET', '/api/prefs')).json.errors.settings, /is not valid JSON/);
  setLocale('de');
  assert.equal((await call('POST', '/api/prefs?kind=settings', { a: 1 })).status, 409);

  console.log('prefs: ok');
} finally {
  await fs.rm(home, { recursive: true, force: true });
}
