// dyadox diff (server/diff.ts): comparison without a browser, run with Git; images only if a Chromium is available.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadTypes, diagramsIn } from '../server/checkComponents';
import { compareDocs, lineDiff, runDiff, formatDiffMarkdown } from '../server/diff';
import { openRenderer } from '../server/render';
import { findRenderBrowser } from '../server/browser';
import { setLocale } from '../src/core/i18n/index';

// The expected messages below are German
setLocale('de');

const flowSpec = fs.readFileSync('fixtures/handbuch/components/prozesse/flow.plugin.yaml', 'utf8');
const table = loadTypes(new Map([['components/flow.plugin.yaml', flowSpec]]));

// Find diagrams: keys as in layout.json, code examples do not count, front matter shifts nothing
{
  const text = '---\ntitel: x\n---\n# A\n\n```html\n<flow>\n  X -> Y\n</flow>\n```\n\n<flow>\n  A -> B\n</flow>\n\n<flow id="zwei">\n  C -> D\n</flow>\n';
  const ds = diagramsIn(text, table);
  assert.deepEqual(ds.map((d) => d.key), ['flow#0', 'zwei']);
  assert.equal(ds[0].line, 12);
  assert.equal(text.slice(ds[0].at, ds[0].at + 6), '<flow>');
  assert.equal(ds[0].raw.trim(), 'A -> B');
}

// Line comparison as a multiset
assert.deepEqual(lineDiff('a\nb\nb', 'b\nc\nb'), { added: ['c'], removed: ['a'] });

// Elements, connections, groups, attributes, positions
{
  const before: Record<string, string> = {
    'A.md': '# A\n\n<flow>\n  Start -> Prüfen\n  Prüfen -> Ende: ok\n  Alt -> Ende\n</flow>\n',
    'B.viz': '<flow id="b">\n  X -> Y\n</flow>\n',
    'B/layout.json': JSON.stringify({ b: { X: { x: 0, y: 0 } } }),
    'Weg.md': '<flow>\n  P -> Q\n</flow>\n',
  };
  const after: Record<string, string> = {
    'A.md': '# A\n\n<flow direction="lr">\n  Start -> Prüfen\n  Prüfen -> Ende: passt\n  Prüfen -> Neu\n</flow>\n',
    'B.viz': before['B.viz'],
    'B/layout.json': JSON.stringify({ b: { X: { x: 40, y: 0 } } }),
  };
  const read = (m: Record<string, string>) => (p: string) => m[p] ?? null;
  const changes = compareDocs(['A.md', 'B/layout.json', 'Weg.md'], { before: read(before), after: read(after) }, { before: table, after: table });
  const a = changes.find((c) => c.file === 'A.md')!;
  assert.equal(a.status, 'changed');
  assert.deepEqual(a.nodes.added, ['Neu']);
  assert.deepEqual(a.nodes.removed, ['Alt']);
  assert.deepEqual(a.edges.added, ['Prüfen -> Neu']);
  assert.deepEqual(a.edges.removed, ['Alt -> Ende']);
  assert.deepEqual(a.edges.changed, ['Prüfen -> Ende: passt']);
  assert.deepEqual(a.attributes, ['direction: – → lr']);
  assert.deepEqual(a.mark.after.added, ['Neu']);
  assert.deepEqual(a.mark.before.edgesRemoved, [['Alt', 'Ende']]);
  assert.equal(after['A.md'].slice(a.at.after!, a.at.after! + 5), '<flow');
  // Only positions changed: found via layout.json, element marked yellow
  const b = changes.find((c) => c.file === 'B.viz')!;
  assert.deepEqual(b.nodes.moved, ['X']);
  assert.deepEqual(b.mark.after.changed, ['X']);
  // The layout.json in the folder of a page belongs to the page
  const page = { 'S.md': '<flow id="s">\n  X -> Y\n</flow>\n' };
  const moved = compareDocs(['S/layout.json'], {
    before: read({ ...page, 'S/layout.json': JSON.stringify({ s: { X: { x: 0, y: 0 } } }) }), after: read(page),
  }, { before: table, after: table });
  assert.deepEqual([moved[0].file, moved[0].nodes.moved], ['S.md', ['X']]);
  // New and removed groups are marked like elements
  const grp = compareDocs(['G.md'], { before: () => '<flow>\n  Alt:\n    P\n  P -> Q\n</flow>\n', after: () => '<flow>\n  Neu:\n    P\n  P -> Q\n</flow>\n' }, { before: table, after: table })[0];
  assert.deepEqual(grp.groups, { added: ['Neu'], removed: ['Alt'] });
  assert.deepEqual([grp.mark.after.added, grp.mark.before.removed], [['Neu'], ['Alt']]);
  // Whole file removed
  const w = changes.find((c) => c.file === 'Weg.md')!;
  assert.equal(w.status, 'removed');
  assert.deepEqual(w.nodes.removed, ['P', 'Q']);
  // Only whitespace changed: no entry
  const same = compareDocs(['A.md'], { before: read(before), after: () => before['A.md'].replace('  Alt', '    Alt') }, { before: table, after: table });
  assert.equal(same.length, 1);   // the shorthand differs as text …
  assert.deepEqual([same[0].nodes, same[0].edges].map((x) => Object.values(x).flat()), [[], []]);   // … but not in content
  assert.match(formatDiffMarkdown({ base: 'main', commit: 'abcdef123', changes: same, files: 1, skipped: [], blockedScripts: [] }, '/o'), /Nur Schreibweise geändert/);
  setLocale('en');
  assert.match(formatDiffMarkdown({ base: 'main', commit: 'abcdef123', changes: [a], files: 1, skipped: [], blockedScripts: [] }, '/o'), /^# Diagram changes\n[\s\S]*## A\.md: flow \(changed\)[\s\S]*- New elements: “Neu”/);
  setLocale('de');
}

// Whole run in a Git repo
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-diff-'));
  const g = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), t); };
  g('init', '-q', '-b', 'main');
  put('docs/components/flow.plugin.yaml', flowSpec);
  put('docs/A.md', '# A\n\n<flow>\n  Start -> Ende\n</flow>\n');
  put('docs/M.md', '# M\n\n```mermaid\nflowchart LR\n  A --> B\n```\n');
  put('src/x.cs', '// Code ändert sich auch\n');
  g('add', '-A');
  g('-c', 'user.email=t@x', '-c', 'user.name=t', 'commit', '-qm', 'base');
  const commit = g('rev-parse', 'HEAD').trim();
  put('docs/A.md', '# A\n\n<flow>\n  Start -> Prüfen\n  Prüfen -> Ende\n</flow>\n');
  put('docs/Neu.md', '# Neu\n\n<flow>\n  X -> Y\n</flow>\n');
  put('docs/M.md', '# M\n\n```mermaid\nflowchart LR\n  A --> B\n  B --> C\n```\n');
  put('src/x.cs', '// anders\n');
  const out = path.join(repo, 'docs', '.dyadox', 'diff');
  const exe = findRenderBrowser();
  const images = !!exe && fs.existsSync('dist/index.html');
  const r = await runDiff(path.join(repo, 'docs'), { commit, base: 'main', out, images, renderer: () => openRenderer(path.resolve('dist')) });
  assert.deepEqual(r.changes.map((c) => `${c.file} ${c.status}`), ['A.md changed', 'M.md changed', 'Neu.md added']);
  assert.deepEqual(r.changes[0].nodes.added, ['Prüfen']);
  const report = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
  assert.match(report, /## A\.md: flow \(geändert\)/);
  assert.match(report, /Neue Elemente: „Prüfen“/);
  assert.match(report, /## M\.md: mermaid \(geändert\)[\s\S]*„B --> C“/);
  if (images) {
    assert.deepEqual(r.skipped, []);
    assert.ok(r.changes[0].png?.before && fs.statSync(r.changes[0].png.before).size > 500, 'image before');
    assert.ok(r.changes[0].png?.after && fs.existsSync(r.changes[0].png.after), 'image after');
    assert.ok(r.changes[1].png?.before && r.changes[1].png.after, 'images of a Mermaid block');
    assert.equal(r.changes[2].png?.before, undefined);   // new page: no before
    assert.match(report, /\| !\[\]\(01-A-flow_0-before\.png\) \| !\[\]\(01-A-flow_0-after\.png\) \|/);
  } else console.log('diff: images skipped (no Chromium or frontend not built)');
  fs.rmSync(repo, { recursive: true, force: true });
}

console.log('diff: ok');
