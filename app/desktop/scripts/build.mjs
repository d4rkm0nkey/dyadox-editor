// `npm run build:desktop`: builds the packages of this system and puts them into desktop/bundle/. Further arguments go to
// `tauri build`, e.g. `npm run build:desktop -- --bundles deb`.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { writeLicenses } from './licenses.mjs';

const desktop = path.dirname(import.meta.dirname);
const cli = path.join(desktop, '../node_modules/@tauri-apps/cli/tauri.js');
const env = { ...process.env };
// linuxdeploy is an AppImage itself; without FUSE (containers) it has to unpack itself first
if (process.platform === 'linux') env.APPIMAGE_EXTRACT_AND_RUN ??= '1';
const wanted = process.argv.includes('--target') ? process.argv[process.argv.indexOf('--target') + 1] : /^host: (.+)$/m.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))[1];
writeLicenses(path.join(desktop, 'src-tauri/Cargo.toml'), path.join(desktop, 'src-tauri/gen/licenses/THIRD-PARTY-LICENSES-RUST.txt'), wanted.startsWith('universal') ? undefined : wanted);
const built = spawnSync(process.execPath, [cli, 'build', ...process.argv.slice(2)], { cwd: desktop, stdio: 'inherit', env });
if (built.status !== 0) process.exit(built.status ?? 1);

// With --target the output lies in a folder of that name
const target = process.argv[process.argv.indexOf('--target') + 1];
const from = path.join(process.env.CARGO_TARGET_DIR ?? path.join(desktop, 'src-tauri/target'), process.argv.includes('--target') ? target : '', 'release/bundle');
const to = path.join(desktop, 'bundle');
fs.mkdirSync(to, { recursive: true });
for (const dir of fs.existsSync(from) ? fs.readdirSync(from) : []) {
  for (const name of fs.readdirSync(path.join(from, dir)).filter((n) => /\.(deb|AppImage|rpm|msi|exe|dmg)$/.test(n))) {
    fs.copyFileSync(path.join(from, dir, name), path.join(to, name));
    console.log(`desktop/bundle/${name}  ${(fs.statSync(path.join(to, name)).size / 1e6).toFixed(1)} MB`);
  }
}
