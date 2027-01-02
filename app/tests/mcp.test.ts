// dyadox mcp (server/mcp.ts): protocol, read and write tools, check after writing, path safety.
// Render needs a browser and is covered by render.test.ts; here only its argument checks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { DocsTools, handle, mcpTools, startMcp, PROTOCOL_VERSIONS, type McpOptions } from '../server/mcp';
import { setLocale } from '../src/core/i18n/index';

setLocale('en');

function dir(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-mcp-'));
  for (const [p, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), t);
  }
  return root;
}

const root = dir({
  'index.md': '# Start\n\nSee [Returns](Returns.md).\n',
  'Returns.md': '# Returns\n\nIntro.\n\n## Refund\n\nThe refund is booked asynchronously by the payment service.\n\n## Responsibility\n\nCustomer service.\n',
  'Returns/Details.md': '# Details\n\nMore.\n',
  '.git/config': 'secret',
});
const opts: McpOptions = { root, distDir: path.join(root, 'no-dist'), version: '0.0.0-test' };
const tools = new DocsTools(opts);
const out = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await tools.call(name, args);
  return { text: r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n'), isError: !!r.isError };
};

// --- protocol -----------------------------------------------------------------------------------

{
  const init = await handle(tools, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, opts);
  assert.equal(init!.result.protocolVersion, '2025-06-18');
  assert.equal(init!.result.serverInfo.name, 'dyadox');
  assert.ok(init!.result.capabilities.tools);
  assert.match(init!.result.instructions, /get_component_docs/);
  const unknownVersion = await handle(tools, { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, opts);
  assert.equal(unknownVersion!.result.protocolVersion, PROTOCOL_VERSIONS[0]);
  assert.equal(await handle(tools, { jsonrpc: '2.0', method: 'notifications/initialized' }, opts), null);
  assert.deepEqual((await handle(tools, { jsonrpc: '2.0', id: 3, method: 'ping' }, opts))!.result, {});
  assert.equal((await handle(tools, { jsonrpc: '2.0', id: 4, method: 'nope' }, opts))!.error.code, -32601);
  assert.equal((await handle(tools, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'rm_rf' } }, opts))!.error.code, -32602);

  const list = (await handle(tools, { jsonrpc: '2.0', id: 6, method: 'tools/list' }, opts))!.result.tools as { name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[];
  const names = list.map((t) => t.name);
  for (const n of ['list_pages', 'search_pages', 'read_section', 'replace_text', 'create_page', 'check_docs', 'render', 'get_component_docs']) assert.ok(names.includes(n), n);
  assert.ok(list.every((t) => t.inputSchema.type === 'object'));
  assert.equal(list.find((t) => t.name === 'replace_text')!.annotations.readOnlyHint, false);
  assert.equal(list.find((t) => t.name === 'render')!.annotations.readOnlyHint, true);
  assert.ok(!mcpTools(true).some((t) => t.name === 'replace_text'), 'read-only hides write tools');
  // The Dyadox Hub embeds `dyadox mcp --tools` (= mcpTools(true)) and serves these read tools under /mcp
  for (const n of ['list_pages', 'search_pages', 'get_outline', 'read_section', 'read_lines']) assert.ok(mcpTools(true).some((t) => t.name === n), `read-only keeps ${n}`);
}

// --- reading ------------------------------------------------------------------------------------

{
  const tree = (await out('list_pages')).text;
  assert.match(tree, /Returns\.md/);
  assert.match(tree, /Returns\/Details\.md/);
  assert.doesNotMatch(tree, /\.git/);

  const hits = (await out('search_pages', { query: 'refund payment' })).text;
  assert.match(hits, /Returns\.md › Returns > Refund/);

  assert.match((await out('get_outline', { path: 'Returns.md' })).text, /## Refund {2}\(lines 5–7\)/);
  const sec = (await out('read_section', { path: 'Returns.md', section: 'Refund' })).text;
  assert.match(sec, /7\| The refund is booked/);
  assert.match((await out('read_lines', { path: 'Returns.md', from: 1, to: 1 })).text, /1\| # Returns\n… \(continue with read_lines from=2\)/);

  const missing = await out('read_section', { path: 'Details.md', section: 'x' });
  assert.ok(missing.isError);
  assert.match(missing.text, /Did you mean Returns\/Details\.md/);
}

// --- path safety --------------------------------------------------------------------------------

// A symbolic link in the docs must not lead the agent out of them
{
  const away = dir({ 'secret.md': '# Secret\n' });
  fs.symlinkSync(path.join(away, 'secret.md'), path.join(root, 'link.md'));
  fs.symlinkSync(away, path.join(root, 'linked'));
  const calls: [string, Record<string, unknown>][] = [
    ['read_lines', { path: 'link.md' }],
    ['read_lines', { path: 'linked/secret.md' }],
    ['create_page', { path: 'linked/new.md', content: '# New\n' }],
    ['replace_text', { path: 'link.md', old_text: 'Secret', new_text: 'Changed' }],
  ];
  for (const [name, args] of calls) {
    const r = await out(name, args);
    assert.ok(r.isError, `${name} ${args.path}`);
    assert.match(r.text, /symbolic link/, `${name} ${args.path}: ${r.text}`);
  }
  assert.deepEqual(fs.readdirSync(away), ['secret.md']);
  assert.equal(fs.readFileSync(path.join(away, 'secret.md'), 'utf8'), '# Secret\n');
  // A link to a file of the repo next to the docs can be read, but not changed
  const repo = dir({ '.git/HEAD': 'ref', 'NOTES.md': '# Notes\n\n```mermaid\nflowchart LR\n  A --> B\n```\n', 'docs/components/flow.plugin.yaml': fs.readFileSync('fixtures/handbuch/components/prozesse/flow.plugin.yaml', 'utf8') });
  fs.symlinkSync('../NOTES.md', path.join(repo, 'docs', 'notes.md'));
  const inRepo = new DocsTools({ ...opts, root: path.join(repo, 'docs') });
  const before = fs.readFileSync(path.join(repo, 'NOTES.md'), 'utf8');
  assert.ok(!(await inRepo.call('read_lines', { path: 'notes.md' })).isError);
  for (const [name, args] of [['replace_text', { old_text: 'Notes', new_text: 'Changed' }], ['convert_mermaid', {}]] as const) {
    const r = await inRepo.call(name, { path: 'notes.md', ...args });
    assert.ok(r.isError && /symbolic link/.test(JSON.stringify(r.content)), `${name}: ${JSON.stringify(r.content)}`);
  }
  assert.equal(fs.readFileSync(path.join(repo, 'NOTES.md'), 'utf8'), before);
  fs.rmSync(repo, { recursive: true, force: true });
  fs.unlinkSync(path.join(root, 'link.md'));
  fs.unlinkSync(path.join(root, 'linked'));
  fs.rmSync(away, { recursive: true, force: true });
}

for (const bad of ['../outside.md', '/etc/passwd', '.git/config', 'a/../../x.md']) {
  const r = await out('read_lines', { path: bad });
  assert.ok(r.isError, bad);
  assert.match(r.text, /outside the docs|not allowed/, bad);
}
{
  assert.match((await out('read_lines', { path: path.join(root, 'index.md') })).text, /index\.md, lines 1/, 'absolute path inside the docs');
  const r = await out('create_page', { path: 'script.js', content: 'x' });
  assert.ok(r.isError);
  assert.ok(!fs.existsSync(path.join(root, 'script.js')));
}

// --- writing, with check afterwards -------------------------------------------------------------

{
  const r = await out('replace_text', { path: 'Returns.md', old_text: 'Customer service.', new_text: 'Customer service, see [Refund](#refund).' });
  assert.ok(!r.isError, r.text);
  assert.match(r.text, /Check: no findings/);
  assert.match(fs.readFileSync(path.join(root, 'Returns.md'), 'utf8'), /see \[Refund\]\(#refund\)/);

  const broken = await out('insert_text', { path: 'Returns.md', section: 'Refund', text: 'Details in [Gutschrift](Returns/Gutschrift.md).' });
  assert.ok(!broken.isError, 'the write itself succeeded');
  assert.match(broken.text, /Check found 1 error/);
  assert.match(broken.text, /Returns\.md:\d+:\d+ {2}error/);

  const created = await out('create_page', { path: 'Returns/Refund.md', content: '# Refund\n\nBack to [Returns](../Returns.md).' });
  assert.match(created.text, /Returns\/Refund\.md created\. Check: no findings/);
  assert.equal(fs.readFileSync(path.join(root, 'Returns/Refund.md'), 'utf8').endsWith('\n'), true);
  assert.ok((await out('create_page', { path: 'Returns/Refund.md', content: '# X' })).isError, 'no overwriting');

  const ambiguous = await out('replace_text', { path: 'Returns.md', old_text: 'Re', new_text: 'x' });
  assert.ok(ambiguous.isError);
  assert.match(ambiguous.text, /occurs \d+ times/);

  const all = (await out('check_docs')).text;
  assert.match(all, /1 error\(s\)/);
  assert.match((await out('check_docs', { path: 'index.md' })).text, /No findings/);
}

// --- read-only and render arguments --------------------------------------------------------------

{
  const ro = new DocsTools({ ...opts, readOnly: true });
  const r = await ro.call('replace_text', { path: 'Returns.md', old_text: 'Intro.', new_text: 'x' });
  assert.ok(r.isError);
  assert.match(fs.readFileSync(path.join(root, 'Returns.md'), 'utf8'), /Intro\./);

  const noDist = await out('render', { path: 'Returns.md' });
  assert.ok(noDist.isError);
  assert.match(noDist.text, /Built frontend missing/);
  assert.match((await out('render', { path: 'theme.css' })).text, /needs a \.md or \.viz/);
}

// --- component reference -------------------------------------------------------------------------

{
  const docs = (await out('get_component_docs')).text;
  assert.match(docs, /dyadox:begin/);
}

// --- stdio: one line per message, notifications get no answer ------------------------------------

{
  const input = new PassThrough();
  const output = new PassThrough();
  let received = '';
  output.on('data', (d) => (received += d));
  const log = console.log;
  const done = startMcp(opts, input, output);
  input.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) + '\n');
  input.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  input.write('not json\n');
  input.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_outline', arguments: { path: 'index.md' } } }) + '\n');
  input.end();
  await done;
  console.log = log;
  const msgs = received.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(msgs.length, 3);
  assert.equal(msgs.find((m) => m.id === 1).result.protocolVersion, '2025-03-26');
  assert.equal(msgs.find((m) => m.error)?.error.code, -32700);
  assert.match(msgs.find((m) => m.id === 2).result.content[0].text, /# Start/);
}

fs.rmSync(root, { recursive: true, force: true });
console.log('mcp: ok');
