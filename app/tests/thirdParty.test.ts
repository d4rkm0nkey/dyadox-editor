// Copyright notices and license texts of the bundled packages (scripts/thirdParty.ts). The check of the built folders is
// skipped for folders that do not exist (npm run build).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LICENSE_FILE, licensesText, packageDir } from '../scripts/thirdParty';

// Package of a module: scoped, nested, virtual with a query; our own code has none
assert.equal(packageDir('/a/node_modules/vue/dist/vue.js'), '/a/node_modules/vue');
assert.equal(packageDir('/a/node_modules/@lezer/lr/dist/index.js'), '/a/node_modules/@lezer/lr');
assert.equal(packageDir('/a/node_modules/x/node_modules/y/i.js'), '/a/node_modules/x/node_modules/y');
assert.equal(packageDir('\0/a/node_modules/vue/index.js?commonjs-proxy'), '/a/node_modules/vue');
assert.equal(packageDir('node_modules/yaml/dist/index.js'), 'node_modules/yaml');
assert.equal(packageDir('/a/src/main.ts'), null);

// A package without a license file stops the build instead of being left out
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-licenses-'));
try {
  const dir = path.join(tmp, 'node_modules', 'bare');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"bare","version":"1.0.0","license":"MIT"}');
  assert.throws(() => licensesText([path.join(dir, 'index.js')]), /bare@1\.0\.0 .*no license file/);
  fs.writeFileSync(path.join(dir, 'LICENSE'), 'Copyright Someone\r\n');
  assert.match(licensesText([path.join(dir, 'index.js'), path.join(dir, 'other.js')]), /={80}\nbare 1\.0\.0 \(MIT\)\n\nCopyright Someone\n$/);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const frontend = ['vue', 'markdown-it', 'elkjs', '@codemirror/view'];
const fonts = ['@fontsource/barlow', '@fontsource-variable/jetbrains-mono'];
const builds: Record<string, string[]> = {
  dist: [...frontend, ...fonts],
  'dist-lib': [...frontend, ...fonts],
  'dist-embed': ['vue', 'markdown-it', 'elkjs'],
  'dist-cli': ['yaml', 'chokidar'],
};
for (const [folder, names] of Object.entries(builds)) {
  if (!fs.existsSync(folder)) { console.log(`${folder} skipped (not built)`); continue; }
  const text = fs.readFileSync(path.join(folder, LICENSE_FILE), 'utf8');
  for (const name of names) assert.ok(text.includes(`\n${name} `), `${folder}: ${name} is missing`);
}
console.log('thirdParty ok');
