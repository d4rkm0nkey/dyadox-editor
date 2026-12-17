// dyadox drift (server/drift.ts): mapping code → page, line ranges, run with Git
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { globRe, mapRange, parseHunks, driftRefs, runDrift, formatDrift } from '../server/drift';
import { runCheck } from '../server/check';
import { namedPaths, coversLine } from '../server/coversHint';
import { setLocale } from '../src/core/i18n/index';

// The expected messages below are German
setLocale('de');

// Patterns as in .gitignore
assert.ok(globRe('src/Retoure/**').test('src/Retoure/a/b.cs'));
assert.ok(globRe('src/Retoure').test('src/Retoure/x.cs'));
assert.ok(!globRe('src/Retoure/**').test('src/RetoureX/a.cs'));
assert.ok(globRe('db/*.sql').test('db/0042.sql'));
assert.ok(!globRe('db/*.sql').test('db/alt/0042.sql'));
assert.ok(globRe('**/*.proto').test('api/v1/order.proto'));

// Line ranges: shifted, changed, unchanged
const h = (oldStart: number, oldLines: number, newStart: number, newLines: number) => ({ oldStart, oldLines, newStart, newLines });
assert.deepEqual(mapRange({ from: 10, to: 20 }, [h(2, 0, 3, 3)]), { status: 'shifted', from: 13, to: 23 });   // 3 lines inserted before
assert.deepEqual(mapRange({ from: 10, to: 20 }, [h(3, 2, 2, 0)]), { status: 'shifted', from: 8, to: 18 });    // 2 lines deleted before
assert.equal(mapRange({ from: 10, to: 20 }, [h(15, 1, 15, 1)]).status, 'changed');
assert.equal(mapRange({ from: 10, to: 20 }, [h(19, 0, 20, 2)]).status, 'changed');    // insertion after line 19: inside the range
assert.equal(mapRange({ from: 10, to: 20 }, [h(20, 0, 21, 2)]).status, 'same');       // after line 20: behind it
assert.equal(mapRange({ from: 10, to: 20 }, [h(30, 1, 30, 4)]).status, 'same');
assert.deepEqual(mapRange({ from: 10, to: Infinity }, [h(1, 0, 2, 1)]), { status: 'shifted', from: 11, to: Infinity });

// Read git diff -U0, also deleted files
const hunks = parseHunks('diff --git a/x b/x\n--- a/src/x.cs\n+++ b/src/x.cs\n@@ -0,0 +1,2 @@\n+a\n+b\n@@ -9 +11 @@\n-x\n+y\n--- a/src/weg.cs\n+++ /dev/null\n@@ -1,3 +0,0 @@\n');
assert.deepEqual(hunks.get('src/x.cs'), [h(0, 0, 1, 2), h(9, 1, 11, 1)]);
assert.deepEqual(hunks.get('src/weg.cs'), [h(1, 3, 0, 0)]);

// References of a page: code-file, links out of the docs, covers; nothing from code blocks
{
  const text = '---\ncovers:\n  - src/a/**\n  - db/*.sql\n---\n# P\n\n<code-file src="../src/x.cs" lines="4-6"></code-file>\n\nSiehe [x](../src/y.cs) und [Seite](Q.md).\n\n```\n[nein](../src/z.cs)\n```\n';
  const refs = driftRefs('P.md', text, (p) => path.posix.normalize(`docs/${p}`), (p) => p === 'Q.md');
  assert.deepEqual(refs.map((r) => `${r.kind} ${r.code ?? r.pattern}`), ['code-file src/x.cs', 'link src/y.cs', 'covers src/a/**', 'covers db/*.sql']);
  const lines = refs[0].lines!;
  assert.equal(text.slice(lines.at, lines.at + lines.raw.length), '4-6');
}

// Whole run
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-drift-'));
  const g = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), t); };
  const lines = (n: number, tag = 'Zeile') => Array.from({ length: n }, (_, i) => `${tag} ${i + 1}`).join('\n') + '\n';
  g('init', '-q', '-b', 'main');
  put('src/A.cs', lines(12));
  put('src/B.cs', lines(3, 'B'));
  put('src/weg.cs', 'weg\n');
  put('docs/P.md', '# P\n\n<code-file src="../src/A.cs" lines="4-6"></code-file>\n');   // gets shifted
  put('docs/S.md', '# S\n\n<code-file src="../src/A.cs" lines="8-9"></code-file>\n');   // gets changed
  put('docs/Q.md', '# Q\n\nSiehe [B](../src/B.cs).\n');
  put('docs/U.md', '# U\n\nAuch [B](../src/B.cs).\n');                                    // adjusted in the MR
  put('docs/R.md', '---\ncovers: src/neu/**\n---\n# R\n');
  put('docs/T.md', '# T\n\n<code-file src="../src/weg.cs"></code-file>\n');
  put('src/M.cs', lines(10, 'M'));
  put('src/N.cs', lines(10, 'N'));
  put('docs/M.md', '# M\n\n<code-file src="../src/M.cs" lines="2-3"></code-file>\n\n[N](../src/N.cs#L2)\n');   // both files get moved
  put('docs/Z.md', '# Z\n\n<code-file src="../src/A.cs" lines="11-12"></code-file>\n');  // shifted, but already adjusted in the MR
  g('add', '-A');
  g('-c', 'user.email=t@x', '-c', 'user.name=t', 'commit', '-qm', 'base');
  const commit = g('rev-parse', 'HEAD').trim();
  // In the MR: two lines on top of A.cs, old line 9 changed, B.cs changed, new file under covers, weg.cs deleted
  const a = lines(12).split('\n'); a[8] = 'Zeile 9 neu';
  put('src/A.cs', 'neu 1\nneu 2\n' + a.join('\n'));
  put('src/B.cs', lines(4, 'B'));
  put('src/neu/x.cs', 'x\n');
  fs.rmSync(path.join(repo, 'src/weg.cs'));
  put('docs/U.md', '# U\n\nAuch [B](../src/B.cs), jetzt mit vier Zeilen.\n');
  put('docs/Z.md', '# Z\n\n<code-file src="../src/A.cs" lines="13-14"></code-file>\n');
  // M.cs moved and one line on top, N.cs only moved
  fs.mkdirSync(path.join(repo, 'src/lib'));
  g('mv', 'src/M.cs', 'src/lib/M.cs');
  g('mv', 'src/N.cs', 'src/lib/N.cs');
  put('src/lib/M.cs', 'neu\n' + lines(10, 'M'));

  const root = path.join(repo, 'docs');
  const r = runDrift(root, { commit, base: 'main' });
  const got = r.issues.map((i) => `${i.file} ${i.code}`);
  assert.deepEqual(got, ['M.md drift-moved', 'M.md drift-lines-shifted', 'M.md drift-moved', 'P.md drift-lines-shifted', 'Q.md drift-file-changed', 'R.md drift-new-file', 'S.md drift-code-changed', 'T.md drift-deleted'], got.join('\n'));
  assert.deepEqual(r.issues.slice(0, 4).map((i) => i.suggestion), ['../src/lib/M.cs', 'lines="3-4"', '../src/lib/N.cs#L2', 'lines="6-8"']);
  assert.match(r.issues[0].message, /src\/M\.cs wurde im MR nach src\/lib\/M\.cs umbenannt/);
  assert.equal(r.issues.find((i) => i.file === 'T.md')!.severity, 'error');
  assert.deepEqual([...new Set(r.adjusted.map((x) => x.page))], ['U.md']);
  assert.match(formatDrift(r), /Im MR mit angepasst: U\.md/);
  assert.match(formatDrift(r), /^ {5}3 {2}Fehler {3}src\/weg\.cs wurde im MR gelöscht/m);
  setLocale('en');
  assert.match(formatDrift(r), /Adjusted in the MR as well: U\.md\n\nCheck 8 places \(compared with main\)\.\n$/);
  setLocale('de');

  // --fix writes the new range and no longer reports it
  const f = runDrift(root, { commit, base: 'main', fix: true });
  assert.deepEqual(f.fixed, ['M.md', 'P.md']);
  assert.equal(fs.readFileSync(path.join(root, 'M.md'), 'utf8'), '# M\n\n<code-file src="../src/lib/M.cs" lines="3-4"></code-file>\n\n[N](../src/lib/N.cs#L2)\n');
  assert.match(fs.readFileSync(path.join(root, 'P.md'), 'utf8'), /lines="6-8"/);
  assert.ok(!f.issues.some((i) => i.code === 'drift-lines-shifted' || i.code === 'drift-moved'));
  fs.rmSync(repo, { recursive: true, force: true });
}

// --all: every page against its own last change; also a page with an umlaut in its name
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-drift-all-'));
  const g = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), t); };
  const commit = (msg: string) => { g('add', '-A'); g('-c', 'user.email=t@x', '-c', 'user.name=t', 'commit', '-qm', msg); };
  const page = (t: string) => `# ${t}\n\nSiehe [A](../src/A.cs).\n`;
  g('init', '-q', '-b', 'main');
  put('src/A.cs', 'a\n');
  put('docs/Alt.md', page('Alt'));
  put('docs/Prüfung.md', page('Prüfung'));
  put('docs/Ohne.md', '# Ohne\n');
  put('docs/Muster.md', '---\ncovers: src/neu/**\n---\n# Muster\n');
  put('docs/Zug.md', page('Zug'));
  commit('1');
  const first = g('rev-parse', 'HEAD').trim();
  put('src/A.cs', 'b\n');
  put('docs/Prüfung.md', page('Prüfung neu'));   // adjusted together with the code
  for (let i = 0; i < 7; i++) put(`src/neu/${i}.cs`, 'x\n');
  commit('2');
  g('mv', 'docs/Zug.md', 'docs/Umzug.md');         // only moved: still describes the old code
  commit('3');

  const root = path.join(repo, 'docs');
  // Compared with the last commit nothing is left to report; --all still knows
  assert.equal(runDrift(root, { commit: 'HEAD', base: 'HEAD' }).issues.length, 0);
  const r = runDrift(root, { commit: 'HEAD', base: 'HEAD', all: true });
  assert.deepEqual(r.issues.map((i) => `${i.file} ${i.code}`), ['Alt.md drift-file-changed', 'Muster.md drift-file-changed', 'Umzug.md drift-file-changed']);
  assert.equal(r.all!.since['Alt.md'].commit, first);
  assert.equal(r.all!.since['Umzug.md'].commit, first);
  assert.match(r.issues[1].message, /^7 Dateien .*src\/neu\/4\.cs, …\)/);
  assert.match(formatDrift(r), /^Alt\.md {2}\(zuletzt geändert \d{4}-\d\d-\d\d, [0-9a-f]{8}\)$/m);
  assert.match(formatDrift(r), /4 von 5 Seiten/);

  // A page that is being edited counts as adjusted
  put('docs/Alt.md', page('Alt neu'));
  assert.ok(!runDrift(root, { commit: 'HEAD', base: 'HEAD', all: true }).issues.some((i) => i.file === 'Alt.md'));
  // Umlauts also in the comparison with a base
  const m = runDrift(root, { commit: first, base: first });
  assert.ok(!m.issues.some((i) => i.file === 'Prüfung.md'));
  assert.ok(m.adjusted.some((a) => a.page === 'Prüfung.md'));
  fs.rmSync(repo, { recursive: true, force: true });
}

// Hint covers-missing of dyadox check: pages that name code only as text
assert.deepEqual([...namedPaths('`src/A.cs`, `../src/B.cs:12`, `C.cs`, `a/b`, `npm run x/y.js`\n\n```\n`src/D.cs`\n```\n').keys()], ['src/A.cs', 'src/B.cs']);
assert.equal(coversLine(['s/a.ts', 's/b.ts', 's/c.ts'], () => 4), 'covers: s/**');
assert.equal(coversLine(['s/a.ts', 's/b.ts', 's/c.ts'], () => 40), 'covers: [s/a.ts, s/b.ts, s/c.ts]');
assert.equal(coversLine(['s/a, b.ts', 't/c.ts'], () => 1), 'covers: ["s/a, b.ts", t/c.ts]');
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-covers-'));
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), t); };
  const hints = () => runCheck(path.join(repo, 'docs')).issues.filter((i) => i.code === 'covers-missing');
  for (const f of ['src/Lager/A.cs', 'src/Lager/B.cs', 'src/Prüfung/C.cs', 'x/i/index.ts', 'y/i/index.ts']) put(f, 'x\n');
  const names = 'Siehe `Lager/A.cs` und `Prüfung/C.cs`.\n';
  put('docs/Nennt.md', `# N\n\n${names}`);
  put('docs/Eine.md', '# E\n\nSiehe `Lager/A.cs`.\n');
  put('docs/Mehrdeutig.md', '# M\n\nSiehe `Lager/A.cs`, `i/index.ts` und `Lager/Fehlt.cs`.\n');
  put('docs/Nur.md', `---\ncovers: []\n---\n# U\n\n${names}`);
  put('docs/Link.md', `# L\n\n${names}\n[B](../src/Lager/B.cs)\n`);
  put('docs/Alt.md', `---\nstatus: abgelöst\n---\n# A\n\n${names}`);
  assert.equal(hints().length, 0);   // outside a Git repo
  execFileSync('git', ['init', '-q'], { cwd: repo });
  assert.deepEqual(hints().map((i) => [i.file, i.line, i.severity, i.suggestion]), [['Nennt.md', 3, 'info', 'covers: [src/Lager/A.cs, src/Prüfung/C.cs]']]);
  // Taking over the suggestion settles it, and drift follows the files
  put('docs/Nennt.md', `---\n${hints()[0].suggestion}\n---\n# N\n\n${names}`);
  assert.equal(hints().length, 0);
  fs.rmSync(repo, { recursive: true, force: true });
}

console.log('drift: ok');
