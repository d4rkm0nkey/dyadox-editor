// Version number and changelog (scripts/release.mjs): the same number in all files, and a section in CHANGELOG.md that
// becomes the text of the release. Fails in the pull request, not only when the release is made.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const script = path.resolve('scripts/release.mjs');
const run = (file: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8' });
  return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr.trim() };
};

const checked = run(script, 'check');
assert.ok(checked.ok, checked.err);

// In a copy: a new number reaches every file, and is refused until the changelog describes it
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-release-'));
try {
  const files = ['package.json', 'package-lock.json', 'src/core/version.ts', 'desktop/src-tauri/Cargo.toml', 'desktop/src-tauri/Cargo.lock', 'scripts/release.mjs'];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(tmp, 'app', file)), { recursive: true });
    fs.copyFileSync(file, path.join(tmp, 'app', file));
  }
  const changelog = path.join(tmp, 'CHANGELOG.md');
  fs.copyFileSync('../CHANGELOG.md', changelog);
  const copy = path.join(tmp, 'app/scripts/release.mjs');
  assert.ok(run(copy, 'bump', '9.8.7').ok);
  assert.match(run(copy, 'check').err, /no section "## 9\.8\.7"/);
  fs.appendFileSync(changelog, '\n## 9.8.7\n\nText of the release.\n\n### Fixed\n\n- One thing.\n');
  assert.deepEqual([run(copy, 'version').out, run(copy, 'notes').out], ['9.8.7', 'Text of the release.\n\n### Fixed\n\n- One thing.']);
  for (const file of files.slice(0, 5)) assert.ok(fs.readFileSync(path.join(tmp, 'app', file), 'utf8').includes('9.8.7'), file);
  // Other packages keep their numbers: only our own lines changed
  const lines = (file: string) => fs.readFileSync(file, 'utf8').split('\n');
  const changed = (file: string) => lines(file).filter((l, i) => l !== lines(path.join(tmp, 'app', file))[i]).length;
  assert.deepEqual(files.slice(0, 5).map(changed), [1, 2, 1, 1, 1]);

  const version = path.join(tmp, 'app/src/core/version.ts');
  fs.writeFileSync(version, fs.readFileSync(version, 'utf8').replace('9.8.7', '9.8.6'));
  assert.match(run(copy, 'check').err, /src\/core\/version\.ts 9\.8\.6/);
  assert.equal(run(copy, 'bump', 'next').ok, false, 'only a version number');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('release: ok');
