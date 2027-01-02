// A repo from someone else can contain symbolic links. None of the commands follows one out of the docs
// (server/storage/inside.ts). The local server is in storage.test.ts, the MCP tools are in mcp.test.ts.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readTypes } from '../server/check';
import { readTemplatesIn, writeAgents } from '../server/agentDocs';
import { initDocs } from '../server/init';
import { planAdrImport, writeAdrImport } from '../server/newPage';
import { runDiff } from '../server/diff';
import { addType } from '../server/types';
import { openRenderer, renderPage } from '../server/render';
import { findRenderBrowser } from '../server/browser';
import { setLocale } from '../src/core/i18n/index';

setLocale('en');
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-doclinks-'));
const away = path.join(top, 'away'), repo = path.join(top, 'repo'), docs = path.join(repo, 'docs');
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo, stdio: ['ignore', 'pipe', 'ignore'] });
const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
/** A link in the docs to a file (or nothing) in `away`. */
const link = (rel: string, target: string) => { fs.mkdirSync(path.dirname(path.join(docs, rel)), { recursive: true }); fs.symlinkSync(path.join(away, target), path.join(docs, rel)); };
const refused = /symbolic link/;
const flow = '<flow>\n  Secret -> Vault\n</flow>\n';
const outside: Record<string, string> = {
  'rc': 'export A=1\n',
  'secret.viz': flow,
  'tpl.md': '---\ntemplate:\n  name: Outside\n---\n# Secret\n',
  '0001-x.md': '# 1. X\n\nDate: 2026-01-01\n\n## Status\n\nAccepted\n',
  'picture.txt': 'important\n',
};
try {
  for (const [f, text] of Object.entries(outside)) write(path.join(away, f), text);
  write(path.join(docs, 'README.md'), '# Start\n\nText.\n');
  write(path.join(docs, 'components/flow.plugin.yaml'), fs.readFileSync('fixtures/handbuch/components/prozesse/flow.plugin.yaml', 'utf8'));
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'docs');
  const untouched = (what: string) => {
    assert.deepEqual(fs.readdirSync(away).sort(), Object.keys(outside).sort(), `${what}: no new files outside`);
    for (const [f, text] of Object.entries(outside)) assert.equal(fs.readFileSync(path.join(away, f), 'utf8'), text, `${what}: ${f} is unchanged`);
  };

  // docs, init: generated files
  link('AGENTS.md', 'rc');
  assert.throws(() => writeAgents(docs, readTypes), refused);
  fs.unlinkSync(path.join(docs, 'AGENTS.md'));
  link('CLAUDE.md', 'new.md');
  assert.throws(() => writeAgents(docs, readTypes), refused);
  fs.unlinkSync(path.join(docs, 'CLAUDE.md'));
  untouched('docs');
  link('theme.css', 'new.css');
  assert.throws(() => initDocs(docs, 'fixtures/none'), refused);
  fs.unlinkSync(path.join(docs, 'theme.css'));
  untouched('init');

  // Page templates, ADR import, new diagram types
  link('templates/tpl.md', 'tpl.md');
  assert.deepEqual(readTemplatesIn(docs), []);
  link('adr/0001-x.md', '0001-x.md');
  assert.throws(() => planAdrImport(docs, 'adr'), refused);
  assert.throws(() => writeAdrImport(docs, [{ file: 'adr/0001-x.md', before: '', after: 'x', notes: [] }]), refused);
  fs.renameSync(path.join(docs, 'components'), path.join(docs, 'types'));
  fs.symlinkSync(away, path.join(docs, 'components'));
  await assert.rejects(addType(docs, 'flow', 'en', async () => 'x'), refused);
  fs.unlinkSync(path.join(docs, 'components'));
  fs.renameSync(path.join(docs, 'types'), path.join(docs, 'components'));
  untouched('templates, adr, types');

  // diff: a diagram that is a link is not read
  link('secret.viz', 'secret.viz');
  write(path.join(docs, 'own.viz'), flow.replace('Secret', 'Own'));
  const out = path.join(top, 'diff');
  const head = git('rev-parse', 'HEAD').toString().trim();
  await runDiff(docs, { commit: head, base: 'main', out, images: false });
  const report = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
  assert.ok(report.includes('Own') && !report.includes('Secret'), report);

  // render: the default place of the picture is in the docs
  if (findRenderBrowser() && fs.existsSync('dist/index.html')) {
    link('.dyadox/render/README.md.png', 'picture.txt');
    await assert.rejects(renderPage(docs, path.resolve('dist'), { file: 'README.md' }), refused);
    untouched('render');
    fs.rmSync(path.join(docs, '.dyadox'), { recursive: true });
    // … and a path the user gives is the user's
    const r = await openRenderer(path.resolve('dist'));
    try { await r.render(docs, { file: 'README.md', out: path.join(top, 'own.png') }); } finally { r.close(); }
    assert.ok(fs.statSync(path.join(top, 'own.png')).size > 1000);
  } else console.log('docLinks: render skipped (no Chromium or dist/)');

  // The docs folder itself is a link out of the repo: no command takes it, and the message names the target
  fs.renameSync(docs, path.join(top, 'moved'));
  fs.symlinkSync(away, docs);
  const env = { ...process.env, LANG: 'en_US.UTF-8', XDG_CONFIG_HOME: path.join(top, 'config'), XDG_STATE_HOME: path.join(top, 'state') };
  for (const args of [['check'], ['check', 'docs'], ['build', '--no-html']]) {
    const r = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), path.resolve('server/cli.ts'), ...args], { cwd: repo, env, encoding: 'utf8' });
    assert.equal(r.status, 1, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.ok(r.stderr.includes(fs.realpathSync(away)), r.stderr);
  }
  // … also if the repo is the home folder, as in some pipelines
  const home = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), path.resolve('server/cli.ts'), 'check'], { cwd: repo, env: { ...env, HOME: repo }, encoding: 'utf8' });
  assert.equal(home.status, 1, home.stdout);
  untouched('docs folder as a link');
} finally {
  fs.rmSync(top, { recursive: true, force: true });
}
console.log('docLinks: ok');
