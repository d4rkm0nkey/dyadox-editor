// Text contrast in the diagrams of the handbook and the example docs, light and dark: every text against what is
// really painted under it (the check of dyadox render, src/renderMode.ts). Skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openRenderer } from '../server/render';
import { findRenderBrowser } from '../server/browser';
import { setLocale } from '../src/core/i18n/index';

setLocale('en');
const dist = path.resolve('dist');
const DOCS: [string, string][] = [
  ['fixtures/handbuch', 'Darstellungen'], ['fixtures/handbook-en', 'Visuals'],
  ['../examples/de/beispiel-doku', ''], ['../examples/en/example-docs', ''],
];

if (!findRenderBrowser() || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.log('contrast: skipped (no Chromium or frontend not built)');
} else {
  const renderer = await openRenderer(dist);
  try {
    // Pages only: a .viz is drawn in the page that embeds it
    const jobs = DOCS.flatMap(([root, dir]) => fs.readdirSync(path.join(root, dir), { recursive: true }).map(String)
      .filter((f) => f.endsWith('.md') && !/(^|\/)(AGENTS|CLAUDE)\.md$/.test(f))
      .flatMap((f) => (['light', 'dark'] as const).map((theme) => ({ root, file: path.join(dir, f), theme }))));
    const found: string[] = [];
    const check = async ({ root, file, theme }: (typeof jobs)[number]) => {
      const r = await renderer.render(root, { file, theme, export: true });
      for (const f of r.findings) if (f.kind === 'contrast') found.push(`${root}/${file} (${theme}), block ${f.block}: ${f.message}`);
    };
    // The first page of each folder alone (it starts the folder's server), then a few pages at a time, each in its own tab
    const first = DOCS.map(([root]) => jobs.find((j) => j.root === root)!);
    for (const j of first) await check(j);
    const rest = jobs.filter((j) => !first.includes(j));
    for (let i = 0; i < rest.length; i += 6) await Promise.all(rest.slice(i, i + 6).map(check));
    assert.deepEqual(found, []);

    // The check sees through layers: muted labels just readable on the page, but not under the tint of a group
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-contrast-'));
    fs.mkdirSync(path.join(tmp, 'components'));
    fs.copyFileSync('src/plugins/examples/processes/flow.plugin.yaml', path.join(tmp, 'components/flow.plugin.yaml'));
    fs.writeFileSync(path.join(tmp, 'theme.css'), ':root { --doc-primary: #000; --doc-muted: #8b8b8b; }');
    fs.writeFileSync(path.join(tmp, 'A.md'), '# A\n\n<flow>\n  Start -> End: label\n</flow>\n');
    fs.writeFileSync(path.join(tmp, 'B.md'), '# B\n\n<flow>\n  G:\n    Start -> End: label\n</flow>\n');
    const label = async (file: string) => (await renderer.render(tmp, { file, export: true })).findings.filter((f) => f.kind === 'contrast' && f.block === 1);
    assert.deepEqual(await label('A.md'), []);
    assert.equal((await label('B.md')).length, 1);
    fs.rmSync(tmp, { recursive: true, force: true });
  } finally { renderer.close(); }
  console.log('contrast: ok');
}
