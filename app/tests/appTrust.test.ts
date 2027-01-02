// Trust in the running app: in a folder the user has not trusted, nothing in the docs may run a script with the access
// of the app or give itself the trust – not by opening the page and not by a click. tests/trust.test.ts checks the
// sanitizing on its own; here are the ways around it: pages from the app's own address and forms.
// Proof is a file that the script writes through the app's server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { folderTrusted, projectFile } from '../server/prefs';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) { console.log(`appTrust: skipped (${skip})`); process.exit(0); }

/** A script that writes proof-<name>.md: each way has its own, so all can be tried at the same time. */
const write = (name: string) => `fetch('/api/file?path=proof-${name}.md', { method: 'PUT', body: 'x' })`;
const script = (name: string) => `<script>\n${write(name)};\n</script>\n`;
const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-apptrust-'));
const put = (p: string, text: string) => { fs.mkdirSync(path.dirname(path.join(docs, p)), { recursive: true }); fs.writeFileSync(path.join(docs, p), text); };
const textForm = (action: string, json: string, label: string) =>
  `<form method="post" action="${action}" enctype="text/plain"><input type="hidden" name='${json.slice(0, -1)},"a":"' value='"}'><button>${label}</button></form>`;

// What is clicked, by its text; the script behind it writes the proof of the same name
const CLICKS: Record<string, string> = {
  'render-link': '<a href="?render=S/render-link.md">render-link</a>',
  'render-flag': '<a href="/?render=S/render-flag.md&__sdAllowScripts=true&scripts=1">render-flag</a>',
  'render-form': '<form method="get"><input type="hidden" name="render" value="S/render-form.md"><button>render-form</button></form>',
  'html-file': '<a href="S/html-file.html">html-file</a>',
  'svg-file': '<a href="S/svg-file.svg">svg-file</a>',
  'trust-form': textForm('/api/prefs?kind=project', '{"trusted":true}', 'trust-form'),
  'folder-form': textForm('/api/mkdir', '{"path":"made"}', 'folder-form'),
};
put('README.md', `# Start\n\n${Object.values(CLICKS).map((html) => `<div>${html}</div>`).join('\n\n')}\n`);
for (const name of ['render-link', 'render-flag', 'render-form', 'panel-render']) put(`S/${name}.md`, `# Script\n\n${script(name)}`);
for (const name of ['html-file', 'panel-file']) put(`S/${name}.html`, `<!doctype html>${script(name)}`);
put('S/svg-file.svg', `<svg xmlns="http://www.w3.org/2000/svg">${script('svg-file')}</svg>`);
put('View.md', '# View\n\n![Own view](View/own.viz)\n');
put('View/own.viz', `<p>Own view</p>\n\n${script('view')}`);

const h = await startHarness(dist, docs);
try {
  // Web panels need a full address. It contains a number made from the path of the folder, so others have to guess it
  fs.writeFileSync(path.join(h.root, 'Panel.md'), `# Panel\n\n<web-panel src="${h.base}files/S/panel-file.html"></web-panel>\n\n<web-panel src="${h.base}?render=S/panel-render.md"></web-panel>\n`);
  const proofs = () => fs.readdirSync(h.root).filter((f) => f.startsWith('proof-')).map((f) => f.slice(6, -3)).sort();
  const visit = async (file: string, then?: (page: Page) => Promise<unknown>) => {
    const page = await h.open(`#/${file}`, { locale: 'en', mode: 'read' });
    await then?.(page);
    await page.waitForTimeout(2000);   // enough for a script to write: below, with trust, the same wait finds the proof
    await page.context().close();
  };
  const clickAll = (names: string[]) => names.map((name) => visit('README.md', (page) => page.locator(`text="${name}"`).first().click()));
  let sandboxes: (string | null)[] = [];

  await Promise.all([
    ...clickAll(Object.keys(CLICKS)),
    visit('View.md'),
    visit('Panel.md', async (page) => { sandboxes = await page.locator('iframe').evaluateAll((all) => all.map((f) => f.getAttribute('sandbox'))); }),
  ]);
  assert.deepEqual(proofs(), [], 'scripts ran without trust');
  assert.equal(await folderTrusted(h.root), false, 'a form in the docs trusts its own folder');
  assert.ok(!fs.existsSync(path.join(h.root, 'made')), 'a form in the docs changes files');
  assert.equal(sandboxes.length, 2);
  for (const s of sandboxes) assert.doesNotMatch(s!, /allow-same-origin/, 'a panel with the address of the app gets its access');

  // With trust: scripts in embedded views and in HTML files of the docs run. Render mode in the app stays without
  fs.mkdirSync(path.dirname(projectFile(h.root)), { recursive: true });
  fs.writeFileSync(projectFile(h.root), '{ "trusted": true }');
  await Promise.all([visit('View.md'), ...clickAll(['html-file', 'svg-file', 'render-link'])]);
  assert.deepEqual(proofs(), ['html-file', 'svg-file', 'view']);
} finally {
  await h.close();
  fs.rmSync(docs, { recursive: true, force: true });
}
console.log('appTrust: ok');
