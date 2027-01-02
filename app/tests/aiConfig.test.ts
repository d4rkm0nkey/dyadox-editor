// Settings of the AI service (server/aiApi.ts): the key goes only to the server it was entered for.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-ai-'));
process.env.XDG_CONFIG_HOME = home;
const { aiHandler, configFile } = await import('../server/aiApi');

const servers: http.Server[] = [];
async function listen(handler: http.RequestListener): Promise<string> {
  const s = http.createServer(handler);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
/** An AI service that remembers the Authorization headers it got. */
async function service() {
  const got: (string | undefined)[] = [];
  const url = await listen((req, res) => { got.push(req.headers.authorization); res.setHeader('Content-Type', 'application/json'); res.end('{"data":[{"id":"m"}]}'); });
  return { url, got };
}

try {
  const handler = aiHandler();
  const api = await listen((req, res) => void handler(req, res, () => { res.statusCode = 404; res.end(); }));
  const put = async (body: object) => (await fetch(`${api}/api/ai/config`, { method: 'PUT', body: JSON.stringify(body) })).json();
  const get = async () => (await fetch(`${api}/api/ai/config`)).json();
  const ask = async () => {
    assert.equal((await fetch(`${api}/api/ai/models`)).status, 200);
    assert.equal((await fetch(`${api}/api/ai/chat`, { method: 'POST', body: '{"messages":[]}' })).status, 200);
  };
  const a = await service(), b = await service();

  const first = await put({ baseUrl: `${a.url}/v1`, model: 'm', apiKey: 'sk-test' });
  assert.deepEqual([first.hasKey, first.keyFor], [true, a.url]);
  assert.ok(!JSON.stringify(first).includes('sk-test') && !JSON.stringify(await get()).includes('sk-test'), 'the key never goes to the browser');
  await ask();
  assert.deepEqual(a.got, ['Bearer sk-test', 'Bearer sk-test']);

  // Another path on the same server keeps the key
  assert.equal((await put({ baseUrl: `${a.url}/v2`, model: 'm' })).hasKey, true);

  // Another server does not get it, neither for the models nor for the chat
  const moved = await put({ baseUrl: `${b.url}/v1`, model: 'm' });
  assert.deepEqual([moved.hasKey, moved.keyFor], [false, a.url]);
  await ask();
  assert.deepEqual(b.got, [undefined, undefined]);
  // … also not in two steps, with no address in between
  await put({ baseUrl: '', model: '' });
  await put({ baseUrl: `${b.url}/v1`, model: 'm' });
  await ask();
  assert.ok(b.got.every((h) => h === undefined));

  // Back at the first server it is still there
  assert.equal((await put({ baseUrl: `${a.url}/v1`, model: 'm' })).hasKey, true);
  a.got.length = 0;
  await ask();
  assert.deepEqual(a.got, ['Bearer sk-test', 'Bearer sk-test']);

  // Settings of older versions: the key belongs to the address stored with it
  fs.writeFileSync(configFile(), JSON.stringify({ baseUrl: `${a.url}/v1`, model: 'm', apiKey: 'sk-old' }));
  assert.deepEqual([(await get()).hasKey, (await get()).keyFor], [true, a.url]);
  assert.equal((await put({ baseUrl: `${b.url}/v1`, model: 'm' })).hasKey, false);

  // A server that redirects elsewhere does not pass the key on
  for (const status of [302, 307]) {
    const redirects = await listen((req, res) => { res.writeHead(status, { Location: `${b.url}${req.url}` }); res.end(); });
    await put({ baseUrl: `${redirects}/v1`, model: 'm', apiKey: 'sk-redirect' });
    b.got.length = 0;
    await ask();
    assert.deepEqual(b.got, [undefined, undefined], `redirect ${status}`);
  }

  // A key without a server would be stored but never used
  const lost = await put({ baseUrl: '', model: '', apiKey: 'sk-nowhere' });
  assert.deepEqual([lost.hasKey, lost.keyFor], [false, '']);
  assert.ok(!fs.readFileSync(configFile(), 'utf8').includes('sk-'));

  // A new key replaces it, an empty one deletes it
  assert.equal((await put({ baseUrl: `${b.url}/v1`, model: 'm', apiKey: 'sk-new' })).keyFor, b.url);
  const none = await put({ baseUrl: `${b.url}/v1`, model: 'm', apiKey: '' });
  assert.deepEqual([none.hasKey, none.keyFor], [false, '']);
  assert.ok(!fs.readFileSync(configFile(), 'utf8').includes('sk-'));
} finally {
  for (const s of servers) { s.closeAllConnections?.(); s.close(); }
  fs.rmSync(home, { recursive: true, force: true });
}
console.log('aiConfig: ok');
