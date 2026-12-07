// dyadox render (server/render.ts, src/renderMode.ts). The part without a browser always runs; the real
// run only if a Chromium is found and the frontend is built (npm run build), otherwise skipped.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultPng, formatRender, renderPage, type RenderResult } from '../server/render';
import { findRenderBrowser } from '../server/browser';
import { setLocale } from '../src/core/i18n/index';

// The expected messages below are German
setLocale('de');

// Default path for the image
assert.equal(defaultPng('/d', { file: 'A/b.viz' }), path.join('/d', '.dyadox', 'render', 'A/b.viz.png'));
assert.equal(defaultPng('/d', { file: 'A.md', block: 2, theme: 'dark' }), path.join('/d', '.dyadox', 'render', 'A.md-block2-dark.png'));

// Text output
const base: RenderResult = { file: 'A.md', png: '/d/.dyadox/render/A.md.png', width: 948, height: 400, blocks: 1, findings: [], errors: [], pending: [], broken: [] };
assert.match(formatRender(base, '/d'), /^\.dyadox\/render\/A\.md\.png {2}\(948 × 400 px, 1 Darstellung\)\n {2}keine Befunde\n$/);
const bad = formatRender({ ...base, blocks: 2, errors: ['Unbekannt'], findings: [{ kind: 'overlap', block: 1, message: '„A“ und „B“ überlappen sich um 20 px' }] }, '/d');
assert.match(bad, /2 Darstellungen/);
assert.match(bad, /Fehler {8}Unbekannt/);
assert.match(bad, /Überlappung {3}Block 1: „A“ und „B“/);
setLocale('en');
assert.match(formatRender(base, '/d'), /\(948 × 400 px, 1 diagram\)\n {2}no findings\n$/);
assert.match(formatRender({ ...base, blocks: 2, errors: ['Unknown'] }, '/d'), /2 diagrams\)\n {2}Error {9}Unknown/);
setLocale('de');
// A far away path is shown absolute
assert.ok(formatRender(base, '/x/y/z').startsWith('/d/.dyadox/render/A.md.png'));

const dist = path.resolve('dist');
const exe = findRenderBrowser();
if (!exe || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.log(`render: run in the browser skipped (${exe ? 'frontend not built' : 'no Chromium found'})`);
} else {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-render-'));
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); };
  const flow = fs.readFileSync('fixtures/handbuch/components/prozesse/flow.plugin.yaml', 'utf8');
  put('components/flow.plugin.yaml', flow);
  // Two elements placed on top of each other (positions only exist in .viz files), plus a missing image
  put('A.md', '# A\n\n![Ablauf](A/d.viz)\n\n![Fehlt](fehlt.png)\n');
  put('A/d.viz', '<flow id="f">\n  Erster Schritt -> Zweiter Schritt\n</flow>\n');
  put('A/d/layout.json', JSON.stringify({ f: { 'Erster Schritt': { x: 40, y: 40 }, 'Zweiter Schritt': { x: 60, y: 50 } } }));
  // Very wide diagram (in a group: long flows without groups wrap into rows)
  put('B.viz', `<flow direction="lr">\n  Ablauf:\n${Array.from({ length: 11 }, (_, i) => `    Schritt Nummer ${i + 1} -> Schritt Nummer ${i + 2}`).join('\n')}\n</flow>\n`);
  put('C.md', '# C\n\n<flow>\n  Start -> Ende\n</flow>\n');

  const a = await renderPage(root, dist, { file: 'A.md' });
  assert.ok(fs.statSync(a.png).size > 1000, 'PNG written');
  assert.ok(a.findings.some((f) => f.kind === 'overlap' && /Erster Schritt/.test(f.message) && /Zweiter Schritt/.test(f.message)), JSON.stringify(a.findings));
  assert.ok(a.errors.length > 0 || a.broken.length > 0, 'missing image reported');

  const b = await renderPage(root, dist, { file: 'B.viz', out: path.join(root, 'b.png') });
  assert.ok(b.findings.some((f) => f.kind === 'too-wide'), JSON.stringify(b.findings));
  assert.ok(b.width > 948, `image shows the whole diagram (${b.width} px)`);

  const c = await renderPage(root, dist, { file: 'C.md', block: 1, theme: 'dark' });
  assert.deepEqual([c.findings, c.errors, c.pending, c.broken], [[], [], [], []]);
  assert.ok(c.png.endsWith('C.md-block1-dark.png'));
  await assert.rejects(renderPage(root, dist, { file: 'C.md', block: 5 }), /Block 5 gibt es nicht/);
  fs.rmSync(root, { recursive: true, force: true });
}


// Reading colors and contrast (src/core/contrast.ts)
{
  const { parseColor, contrastRatio, readableOn } = await import('../src/core/contrast');
  assert.deepEqual(parseColor('rgb(255, 0, 10)'), [255, 0, 10, 1]);
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0.5)'), [0, 0, 0, 0.5]);
  assert.deepEqual(parseColor('color(srgb 1 0.5 0 / 0.25)'), [255, 127.5, 0, 0.25]);
  assert.equal(parseColor('oklch(0.5 0.1 200)'), null);
  assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(readableOn([240, 112, 48]), '#16181d');   // orange: dark text
  assert.equal(readableOn([30, 60, 140]), '#fff');       // dark blue: white text
}
console.log('render: ok');
