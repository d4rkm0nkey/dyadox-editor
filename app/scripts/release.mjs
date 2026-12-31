// The version number of a release. It stands in several files, and CHANGELOG.md describes it.
//
//   node scripts/release.mjs bump 0.2.0    writes the number into all files (then add its section to CHANGELOG.md)
//   node scripts/release.mjs check         fails if the files disagree or the section is missing
//   node scripts/release.mjs version       prints the number
//   node scripts/release.mjs notes         prints the section of CHANGELOG.md, the text of the release
//
// The rest happens in .github/workflows/ci.yml: a number on main that has no release yet gets one.
import fs from 'node:fs';
import path from 'node:path';

const app = path.dirname(import.meta.dirname);
const NUMBER = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`;
/** File → what stands before the number (each found exactly once per entry) */
const PLACES = [
  ['package.json', /^\{\n {2}"name": "dyadox",\n {2}"version": "/],
  ['package-lock.json', /^\{\n {2}"name": "dyadox",\n {2}"version": "/],
  ['package-lock.json', /\n {4}"": \{\n {6}"name": "dyadox",\n {6}"version": "/],
  ['src/core/version.ts', /export const APP_VERSION = '/],
  ['desktop/src-tauri/Cargo.toml', /^\[package\]\nname = "dyadox-desktop"\nversion = "/],
  ['desktop/src-tauri/Cargo.lock', /\nname = "dyadox-desktop"\nversion = "/],
];

const read = (file) => fs.readFileSync(path.join(app, file), 'utf8');
const place = (before) => new RegExp(`(${before.source})(${NUMBER})`);
const fail = (message) => { console.error(`release: ${message}`); process.exit(1); };

function versions() {
  return PLACES.map(([file, before]) => [file, place(before).exec(read(file))?.[2] ?? null]);
}

function notes(version) {
  const text = fs.readFileSync(path.join(app, '../CHANGELOG.md'), 'utf8');
  const section = text.split(/^## /m).slice(1).find((s) => s.split('\n')[0].trim() === version);
  return section?.split('\n').slice(1).join('\n').trim() || null;
}

const [command, wanted] = process.argv.slice(2);
if (command === 'bump') {
  if (!wanted || !new RegExp(`^${NUMBER}$`).test(wanted)) fail('which version? e.g. node scripts/release.mjs bump 0.2.0');
  for (const [file, before] of PLACES) {
    const text = read(file);
    if (!place(before).test(text)) fail(`no version found in ${file}`);
    fs.writeFileSync(path.join(app, file), text.replace(place(before), (_, start) => start + wanted));
  }
  console.log(`${wanted} written.${notes(wanted) ? '' : ` Now describe it in CHANGELOG.md under "## ${wanted}".`}`);
} else if (command === 'check' || command === 'version' || command === 'notes') {
  const found = versions();
  const version = found[0][1];
  const other = found.filter(([, v]) => v !== version);
  if (!version || other.length) fail(`the version differs: package.json ${version}, ${other.map(([f, v]) => `${f} ${v}`).join(', ')}. Run: node scripts/release.mjs bump <version>`);
  const text = notes(version);
  if (!text) fail(`CHANGELOG.md has no section "## ${version}"`);
  if (command === 'version') console.log(version);
  if (command === 'notes') console.log(text);
} else fail('bump <version>, check, version or notes?');
