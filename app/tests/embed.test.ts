// Embed bundle (src/embed.ts): a foreign static page loads dist-embed/dyadox-embed.js and shows a .viz file with its
// layout.json and shorthand from the page; the step player plays, a link to a docs page leads to its built page.
// Runs in a headless Chromium; skipped without Chromium or dist-embed/ (npm run build:embed).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { findRenderBrowser } from '../server/browser';

const bundle = path.resolve('dist-embed');
const exe = findRenderBrowser();
if (!exe || !fs.existsSync(path.join(bundle, 'dyadox-embed.js'))) {
  console.log(`embed: skipped (${exe ? 'embed bundle not built (npm run build:embed)' : 'no Chromium found'})`);
  process.exit(0);
}

// The portal: its own page, the bundle under /dyadox/, the .viz file with layout.json under /docs/
const site = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-embed-'));
fs.cpSync(bundle, path.join(site, 'dyadox'), { recursive: true });
fs.mkdirSync(path.join(site, 'docs/order'), { recursive: true });
fs.writeFileSync(path.join(site, 'docs/order.viz'), '<sequence>\n  Shop -> Stock: reserve\n  Stock --> Shop: ok\n</sequence>\n\n<flow>\n  Start [start] -> [Done](Guide.md#setup)\n</flow>\n');
fs.writeFileSync(path.join(site, 'docs/order/layout.json'), JSON.stringify({ 'flow#0': { Done: { x: 400, y: 0 } } }));
// Target of the link in the flow: a missing page would end on Chrome's own error page, with another URL
fs.writeFileSync(path.join(site, 'docs/Guide.html'), '<!doctype html><title>Guide</title><h1 id="setup">Setup</h1>');
fs.writeFileSync(path.join(site, 'index.html'), `<!doctype html><html lang="en"><body>
<dyadox-diagram src="docs/order.viz"></dyadox-diagram>
<dyadox-diagram id="inline"><script type="text/plain"><flow>
  A -> B
</flow></script></dyadox-diagram>
<script type="module" src="dyadox/dyadox-embed.js"></script>
</body></html>`);
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const file = path.join(site, decodeURIComponent(new URL(req.url!, 'http://x').pathname));
  if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'text/plain' }).end(fs.readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${origin}/index.html`);
  const viz = page.locator('dyadox-diagram').first();
  await viz.locator('sd-flow .sd-node[data-id="Done"]').first().waitFor();
  await page.locator('#inline sd-flow .sd-node[data-id="B"]').first().waitFor();
  await page.waitForTimeout(500);

  // positions from layout.json next to the .viz file
  const x = (id: string) => viz.locator(`sd-flow .sd-node[data-id="${id}"]`).evaluate((e) => e.getBoundingClientRect().x);
  assert.ok(await x('Done') - await x('Start') > 300, 'layout.json is used');
  assert.equal(await page.locator('.sd-broken, .sd-unknown').count(), 0, 'no "missing" marks without a docs folder');

  const bar = viz.locator('sd-sequence').getByRole('toolbar', { name: 'Steps' });
  await bar.getByRole('button', { name: 'Step by step' }).click();
  await bar.getByRole('button', { name: 'Next step (→)' }).click();
  assert.equal(await bar.locator('.sd-play-at').innerText(), '2 / 2', 'the step player plays');

  await viz.locator('sd-flow a.sd-link', { hasText: 'Done' }).click();
  await page.waitForURL(`${origin}/docs/Guide.html#setup`);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
console.log('embed: ok');
