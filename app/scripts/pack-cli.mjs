// Packs the command line alone as dist-cli/dyadox-cli.tgz: package.json, bin/ and the bundled dist-cli/dyadox.mjs,
// without the app, the examples or any dependency. A Dyadox Hub serves this file under /ci/dyadox-cli.tgz, so a
// pipeline without internet can run `npm install -g <hub>/ci/dyadox-cli.tgz` and then `dyadox check` or `dyadox publish`.
// Opening the editor (`dyadox [folder]`) needs the full package and does not work from this one.
//
//   npm run build:cli && node scripts/pack-cli.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const bundle = path.join(appDir, 'dist-cli', 'dyadox.mjs');
if (!fs.existsSync(bundle)) {
  console.error('dist-cli/dyadox.mjs is missing: run npm run build:cli first.');
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-cli-'));
try {
  fs.mkdirSync(path.join(stage, 'bin'));
  fs.mkdirSync(path.join(stage, 'dist-cli'));
  fs.copyFileSync(path.join(appDir, 'bin', 'dyadox.mjs'), path.join(stage, 'bin', 'dyadox.mjs'));
  fs.copyFileSync(bundle, path.join(stage, 'dist-cli', 'dyadox.mjs'));
  fs.copyFileSync(path.join(appDir, 'dist-cli', 'THIRD-PARTY-LICENSES.txt'), path.join(stage, 'dist-cli', 'THIRD-PARTY-LICENSES.txt'));
  for (const f of ['LICENSE', 'NOTICE']) fs.copyFileSync(path.join(appDir, f), path.join(stage, f));
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    description: 'Dyadox command line for pipelines: check and publish docs',
    type: 'module',
    bin: pkg.bin,
    license: pkg.license,
    engines: pkg.engines,
    files: ['bin/', 'dist-cli/', 'NOTICE'],
  }, null, 2) + '\n');
  const name = execFileSync('npm', ['pack', '--silent', '--pack-destination', stage], { cwd: stage, encoding: 'utf8' }).trim().split('\n').at(-1);
  const out = path.join(appDir, 'dist-cli', 'dyadox-cli.tgz');
  fs.copyFileSync(path.join(stage, name), out);
  console.log(`${path.relative(process.cwd(), out)} (${pkg.version}, ${Math.round(fs.statSync(out).size / 1024)} kB)`);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
