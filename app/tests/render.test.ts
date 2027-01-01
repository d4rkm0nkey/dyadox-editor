// dyadox render (server/render.ts, src/renderMode.ts). The part without a browser always runs; the real
// run only if a Chromium is found and the frontend is built (npm run build), otherwise skipped.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultPng, formatRender, renderPage, openRenderer, type RenderResult } from '../server/render';
import { findRenderBrowser } from '../server/browser';
import { setLocale } from '../src/core/i18n/index';

// The expected messages below are German
setLocale('de');

// Default path for the image
assert.equal(defaultPng('/d', { file: 'A/b.viz' }), path.join('/d', '.dyadox', 'render', 'A/b.viz.png'));
assert.equal(defaultPng('/d', { file: 'A.md', block: 2, theme: 'dark' }), path.join('/d', '.dyadox', 'render', 'A.md-block2-dark.png'));

// Text output
const base: RenderResult = { file: 'A.md', png: '/d/.dyadox/render/A.md.png', width: 948, height: 400, blocks: 1, findings: [], errors: [], pending: [], broken: [], blockedScripts: 0 };
assert.match(formatRender(base, '/d'), /^\.dyadox\/render\/A\.md\.png {2}\(948 × 400 px, 1 Darstellung\)\n {2}keine Befunde\n$/);
const bad = formatRender({ ...base, blocks: 2, errors: ['Unbekannt'], findings: [{ kind: 'overlap', block: 1, message: '„A“ und „B“ überlappen sich um 20 px' }] }, '/d');
assert.match(bad, /2 Darstellungen/);
assert.match(bad, /Fehler {8}Unbekannt/);
assert.match(bad, /Überlappung {3}Block 1: „A“ und „B“/);
assert.match(formatRender({ ...base, findings: [{ kind: 'contrast', block: 0, message: 'zu schwach' }] }, '/d'), /\n {2}Kontrast {6}zu schwach\n$/);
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
  // Very wide diagram (with a shortcut over the whole length: other long flows wrap into rows)
  put('B.viz', `<flow direction="lr">\n${Array.from({ length: 11 }, (_, i) => `  Schritt Nummer ${i + 1} -> Schritt Nummer ${i + 2}`).join('\n')}\n  Schritt Nummer 1 -> Schritt Nummer 12\n</flow>\n`);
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

  // A file tree keeps every row on one line: a long row with a note is not cut off by the default max-width of nodes
  put('components/file-tree.plugin.yaml', fs.readFileSync('fixtures/handbuch/components/architektur/file-tree.plugin.yaml', 'utf8'));
  put('T.md', '# T\n\n<file-tree>\n  docs/\n    Entscheidungen.md: Übersicht mit page-list\n    Entscheidungen/: datiert, eine Seite pro Entscheidung\n      0001-retouren-im-bestelldienst.md\n</file-tree>\n');
  const tree = await renderPage(root, dist, { file: 'T.md' });
  assert.deepEqual([tree.findings, tree.errors], [[], []]);

  // Theme pairs --x-fill / --x-ink: the default theme (C.md above) and the example themes reach 4.5 : 1 in both
  // schemes; a bad pair is reported once per run, with both names and the scheme
  const renderer = await openRenderer(dist);
  try {
    const withTheme = async (name: string, css: string) => {
      const r = path.join(root, name);
      fs.mkdirSync(r);
      fs.writeFileSync(path.join(r, 'theme.css'), css);
      fs.writeFileSync(path.join(r, 'A.md'), '# A\n');
      return (await renderer.render(r, { file: 'A.md' })).findings;
    };
    for (const theme of ['handbuch', 'handbook-en', 'beispiel-doku']) {
      assert.deepEqual(await withTheme(theme, fs.readFileSync(`fixtures/${theme}/theme.css`, 'utf8')), [], theme);
    }
    const broken = await withTheme('broken', '@media (prefers-color-scheme: dark) { :root { --doc-system-ink: #cccccc; } }');
    assert.equal(broken.length, 1, JSON.stringify(broken));
    assert.equal(broken[0].block, 0);
    assert.match(broken[0].message, /^Kontrast \d,\d : 1 zwischen --doc-system-fill und --doc-system-ink \(dunkel\), mindestens 4,5 : 1$/);
  } finally { renderer.close(); }

  // Pages of a new folder drawn at the same time share one read server, and close() frees it
  const listening = async () => { await new Promise((r) => setTimeout(r, 0)); return process.getActiveResourcesInfo().filter((r) => r === 'TCPServerWrap').length; };
  const before = await listening();
  const shared = await openRenderer(dist);
  try {
    const r = path.join(root, 'shared');
    fs.mkdirSync(r);
    fs.writeFileSync(path.join(r, 'A.md'), '# A\n');
    await Promise.all([1, 2, 3, 4].map(() => shared.render(r, { file: 'A.md', export: true })));
    assert.equal(await listening(), before + 1);
  } finally { shared.close(); }
  assert.equal(await listening(), before);
  fs.rmSync(root, { recursive: true, force: true });
}


// Reading colors and contrast (src/core/contrast.ts)
{
  const { parseColor, contrastRatio, readableOn } = await import('../src/core/contrast');
  assert.deepEqual(parseColor('rgb(255, 0, 10)'), [255, 0, 10, 1]);
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0.5)'), [0, 0, 0, 0.5]);
  assert.deepEqual(parseColor('color(srgb 1 0.5 0 / 0.25)'), [255, 127.5, 0, 0.25]);
  assert.deepEqual(parseColor('oklch(0.478 0.2148 270)')!.map(Math.round), [52, 70, 211, 1]);   // ≈ #3346d3
  assert.deepEqual(parseColor('oklab(1 0 0 / 0.25)')!.map(Math.round), [255, 255, 255, 0]);
  assert.equal(parseColor('lab(50 0 0)'), null);
  assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(readableOn([240, 112, 48]), '#16181d');   // orange: dark text
  assert.equal(readableOn([30, 60, 140]), '#fff');       // dark blue: white text

}
console.log('render: ok');
