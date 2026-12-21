// dyadox publish (server/publish.ts): files, dyadox.yml, source from CI or Git, the package, the upload and its output.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { collectFiles, formatPublish, readConfig, reportedFindings, runPublish, sourceInfo, tarGz, type Git, MAX_FINDINGS } from '../server/publish';
import { setLocale } from '../src/core/i18n/index';

setLocale('en');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-publish-'));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

// --- The package: tar readable by GNU tar, long and non-ASCII paths, the same files give the same bytes

{
  const long = `${'Sehr-langer-Ordnername/'.repeat(5)}Seite.md`;
  const files = [
    { path: 'README.md', content: Buffer.from('# Start\n') },
    { path: 'Abläufe/Veröffentlichen.md', content: Buffer.from('# Veröffentlichen\n') },
    { path: long, content: Buffer.from('lang') },
    { path: 'bild.png', content: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
  ];
  const pkg = tarGz(files);
  assert.deepEqual(pkg, tarGz(files), 'mtime 0: the same files give the same package');
  const file = path.join(tmp, 'p.tar.gz');
  fs.writeFileSync(file, pkg);
  const names = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(names, ['README.md', 'Abläufe/Veröffentlichen.md', long, 'bild.png']);
  assert.equal(execFileSync('tar', ['-xOzf', file, 'Abläufe/Veröffentlichen.md'], { encoding: 'utf8' }), '# Veröffentlichen\n');
}

// --- dyadox.yml: the same rules as the hub

{
  const ok = readConfig('space: retoure-api\nname: Retoure API\naccess:\n  read: [team-loans]\n  edit: team-loans\nvisibility: restricted\n');
  assert.equal(ok.space, 'retoure-api');
  assert.deepEqual(ok.errors, []);
  const bad = readConfig('space: retoure-api\nvisibility: public\naccess:\n  manage: [team-loans]\n  read: [""]\ntheme: dark\n');
  assert.deepEqual(bad.errors.map((e) => e.key), ['publishYmlVisibility', 'publishYmlRole', 'publishYmlGroups']);
  assert.deepEqual(bad.warnings.map((w) => w.params.field), ['theme']);
  assert.equal(readConfig('space: [retoure\n').errors[0].key, 'publishYmlInvalid');
  assert.deepEqual(readConfig('').errors, []);
  // ai: false keeps the space away from AI tools in the hub
  assert.deepEqual(readConfig('space: personal\nai: false\n').errors, []);
  assert.deepEqual(readConfig('space: personal\nai: nein\n').errors.map((e) => e.key), ['publishYmlAi']);

  // Catalog details: the hub's rules, but as warnings, so the pipeline still publishes
  const catalog = readConfig([
    'space: bestell-api', 'type: service', 'team: Shop', 'status: production', 'description: Nimmt Bestellungen an',
    'contact: team-shop@firma.de', 'links:', '  - title: Grafana', '    url: https://grafana.firma.de/d/x', '  - title: Runbook', '    url: Betrieb/Runbook.md#notfall', '',
  ].join('\n'));
  assert.deepEqual([...catalog.errors, ...catalog.warnings], []);
  const wrong = readConfig([
    'space: bestell-api', 'type: website', 'status: live', 'team: [a, b]', 'contact: javascript:alert(1)', 'links:',
    '  - title: Böse', '    url: javascript:alert(1)', '  - title: Hinauf', '    url: ../x.md', '  - title: Passwort', '    url: https://u:p@x.de', '',
  ].join('\n'));
  assert.deepEqual(wrong.errors, []);
  assert.deepEqual(wrong.warnings.map((w) => w.key),
    ['publishYmlDetailValue', 'publishYmlDetailValue', 'publishYmlDetailSingle', 'publishYmlContact', 'publishYmlLink', 'publishYmlLink', 'publishYmlLink']);
  assert.deepEqual(wrong.warnings.filter((w) => w.key === 'publishYmlLink').map((w) => w.params.index), ['1', '2', '3']);
}

// --- Source: GitLab, GitHub or plain Git

{
  const answers: Record<string, string> = {
    'rev-parse --show-toplevel': '/repo',
    'rev-parse HEAD': 'abc123',
    'log -1 --format=%cI': '2026-12-16T09:00:00+01:00',
    'rev-parse --abbrev-ref HEAD': 'feature/x',
    'remote get-url origin': 'https://ci-token:secret@git.example.com/team/repo.git',
  };
  const fake: Git = (args) => answers[args.join(' ')] ?? null;
  const gitlab = sourceInfo('/repo/docs', {
    GITLAB_CI: 'true', CI_PROJECT_URL: 'https://git.example.com/team/repo', CI_COMMIT_SHA: 'def456', CI_COMMIT_BRANCH: 'main',
    CI_COMMIT_TIMESTAMP: '2026-12-16T10:00:00+01:00',
  }, fake)!;
  assert.deepEqual(gitlab, {
    repoUrl: 'https://git.example.com/team/repo', commit: 'def456', branch: 'main', docsPath: 'docs',
    editUrlTemplate: 'https://git.example.com/team/repo/-/edit/main/docs/{path}', mergeRequest: undefined, committedAt: '2026-12-16T10:00:00+01:00',
  });
  const mr = sourceInfo('/repo/docs', {
    GITLAB_CI: 'true', CI_PROJECT_URL: 'https://git.example.com/team/repo', CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'feature/x', CI_MERGE_REQUEST_IID: '42',
  }, fake)!;
  assert.equal(mr.branch, 'feature/x');
  assert.equal(mr.mergeRequest, '42');
  assert.equal(mr.commit, 'abc123');
  const github = sourceInfo('/repo', { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'team/repo', GITHUB_SHA: 'fff', GITHUB_REF_NAME: 'main' }, fake)!;
  assert.equal(github.editUrlTemplate, 'https://github.com/team/repo/edit/main/{path}');
  const plain = sourceInfo('/repo/docs', {}, fake)!;
  // No credentials from the remote reach the hub, and without a CI there is no edit address
  assert.equal(plain.repoUrl, 'https://git.example.com/team/repo');
  assert.equal(plain.editUrlTemplate, undefined);
  assert.equal(sourceInfo('/repo', {}, () => null), null);
  // A CI image without git: the runner's variables stand in
  const noGit = sourceInfo('/builds/team/repo/docs', { GITLAB_CI: 'true', CI_PROJECT_DIR: '/builds/team/repo', CI_PROJECT_URL: 'https://git.example.com/team/repo', CI_COMMIT_SHA: 'def456', CI_COMMIT_BRANCH: 'main' }, () => null)!;
  assert.equal(noGit.docsPath, 'docs');
  assert.equal(noGit.commit, 'def456');
}

// --- A docs folder in a Git repository

const repo = path.join(tmp, 'repo');
const docs = path.join(repo, 'docs');
const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(docs, rel)), { recursive: true });
  fs.writeFileSync(path.join(docs, rel), text);
};
fs.mkdirSync(repo);
git(repo, 'init', '-q', '-b', 'main');
write('README.md', '# Retoure API\n\nSiehe [Prozess](Ablauf/Prozess.md).\n');
write('Ablauf/Prozess.md', '# Prozess\n');
write('dyadox.yml', 'space: retoure-api\naccess:\n  edit: [team-loans]\n');
write('tool.exe', 'MZ');
write('.gitignore', 'build/\n');
write('build/out.md', '# generated\n');
write('.dyadox/cache.json', '{}');
fs.symlinkSync('/etc/hostname', path.join(docs, 'link.md'));
git(repo, 'add', '-A');
git(repo, 'commit', '-q', '-m', 'docs');

{
  const { files, skipped } = collectFiles(docs);
  // .gitignore counts, hidden files stay out silently, other types and links are named
  assert.deepEqual(files.map((f) => f.path), ['Ablauf/Prozess.md', 'README.md', 'dyadox.yml']);
  assert.deepEqual(skipped, ['link.md', 'tool.exe']);
}

// --- Findings for the hub: warnings and notes, not errors and not what the hub finds itself
{
  const issue = (code: string, severity: 'error' | 'warning' | 'info') => ({ file: 'a.md', line: 3, column: 1, severity, code, message: code });
  const sent = reportedFindings({ root: docs, files: 1, issues: [
    issue('hard-wrap', 'warning'), issue('link-missing', 'error'), issue('anchor-missing', 'warning'), issue('type-update', 'info'), issue('syntax', 'error'),
  ] });
  assert.deepEqual(sent, [
    { file: 'a.md', line: 3, code: 'hard-wrap', severity: 'warning', message: 'hard-wrap' },
    { file: 'a.md', line: 3, code: 'type-update', severity: 'info', message: 'type-update' },
  ]);
  const many = reportedFindings({ root: docs, files: 1, issues: Array.from({ length: MAX_FINDINGS + 5 }, () => issue('hard-wrap', 'warning')) });
  assert.equal(many.length, MAX_FINDINGS);
}

// --- Upload against a stand-in for the hub

type Seen = { auth?: string; manifest?: Record<string, unknown>; packageSha?: string };
async function withHub(status: number, answer: unknown, run: (url: string, seen: Seen) => Promise<void>) {
  const seen: Seen = {};
  const server = http.createServer(async (req, res) => {
    seen.auth = req.headers.authorization;
    const body = Buffer.concat(await req.toArray() as Buffer[]);
    const request = new Request('http://hub/api/v1/publish', { method: 'POST', headers: { 'content-type': req.headers['content-type']! }, body });
    const form = await request.formData();
    seen.manifest = JSON.parse(await (form.get('manifest') as Blob).text()) as Record<string, unknown>;
    seen.packageSha = createHash('sha256').update(Buffer.from(await (form.get('package') as Blob).arrayBuffer())).digest('hex');
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    await run(`http://127.0.0.1:${(server.address() as { port: number }).port}/`, seen);
  } finally {
    server.close();
  }
}

const published = { status: 'Published', space: 'retoure-api', changed: { added: 3, changed: 0, removed: 0 }, warnings: ["The group 'team-loans' from dyadox.yml does not exist."], errors: [], url: 'https://hub/s/retoure-api' };

await withHub(200, published, async (url, seen) => {
  const result = await runPublish({ root: docs, hub: url, token: 'sdp_test', version: '0.1.0', env: {} });
  assert.equal(result.kind, 'answer');
  assert.equal(seen.auth, 'Bearer sdp_test');
  assert.equal(seen.manifest!.space, 'retoure-api');
  assert.equal(seen.manifest!.files, 3);
  assert.equal(seen.manifest!.sha256, seen.packageSha, 'the manifest carries the checksum of the package as sent');
  assert.equal((seen.manifest!.source as { docsPath: string }).docsPath, 'docs');
  assert.ok(Array.isArray(seen.manifest!.findings), 'warnings and notes of the check go along as findings');
  const { lines, ok } = formatPublish(result);
  assert.ok(ok);
  assert.deepEqual(lines.filter((l) => !l.startsWith('✔ Package')), [
    '✔ Check without errors',
    '⚠ Not in the package (type not allowed or a link): link.md, tool.exe',
    '✔ retoure-api published: 3 new, 0 changed, 0 removed',
    "⚠ The group 'team-loans' from dyadox.yml does not exist.",
    '→ https://hub/s/retoure-api',
  ]);
});

await withHub(400, { ...published, status: 'Rejected', errors: ['tool.md: larger than 2097152 bytes.'] }, async (url) => {
  const { lines, ok } = formatPublish(await runPublish({ root: docs, hub: url, token: 'sdp_test', version: '0.1.0', env: {} }));
  assert.equal(ok, false);
  assert.deepEqual(lines.slice(-2), ['✖ The hub rejected the package:', '  tool.md: larger than 2097152 bytes.']);
});

await withHub(409, { type: 'https://dyadox.dev/problems/outdated', title: 'A newer commit of this branch is published already.' }, async (url) => {
  const { lines, ok } = formatPublish(await runPublish({ root: docs, hub: url, token: 'sdp_test', version: '0.1.0', env: {} }));
  assert.equal(ok, false);
  assert.equal(lines.at(-1), '✖ The hub answered 409: A newer commit of this branch is published already.');
});

// --- What stops before the upload

{
  const missing = await runPublish({ root: docs, hub: 'http://127.0.0.1:9', version: '0.1.0', env: {} });
  assert.deepEqual(missing, { kind: 'missing', what: 'token' });
  const dry = await runPublish({ root: docs, dryRun: true, version: '0.1.0', env: {} });
  assert.equal(dry.kind, 'built');
  assert.equal(formatPublish(dry).ok, true);

  write('README.md', '# Retoure API\n\nSiehe [Prozess](Ablauf/Fehlt.md).\n');
  const broken = await runPublish({ root: docs, hub: 'http://127.0.0.1:9', token: 'sdp_test', version: '0.1.0', env: {} });
  assert.equal(broken.kind, 'check', 'a broken link stops the pipeline before anything is sent');
  assert.equal(formatPublish(broken).ok, false);

  write('README.md', '# Retoure API\n');
  write('dyadox.yml', 'space: retoure-api\nvisibility: public\n');
  const config = await runPublish({ root: docs, hub: 'http://127.0.0.1:9', token: 'sdp_test', version: '0.1.0', env: {} });
  assert.deepEqual(formatPublish(config).lines, ['✖ dyadox.yml: visibility is internal or restricted, not public.']);

  write('dyadox.yml', 'name: Ohne Space\n');
  assert.deepEqual(await runPublish({ root: docs, hub: 'http://127.0.0.1:9', token: 'sdp_test', version: '0.1.0', env: {} }), { kind: 'missing', what: 'space' });
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('publish: ok');
