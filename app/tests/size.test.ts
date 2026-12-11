// Start size: how much JavaScript and CSS the browser has to load before the first page appears.
// Reads dist/.vite/manifest.json (npm run build) and follows the static imports from index.html and the entry
// of the respective mode. Dynamically loaded chunks (languages, editors, layout worker) do not count towards the start.
// Output: npx tsx tests/size.test.ts. Limits below; if the start grows beyond them, the test fails.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST = 'dist';
const MANIFEST = path.join(DIST, '.vite/manifest.json');

/**
 * Limits in kB (gzip). About 10 % headroom above the state of 2026-12-03 (app 664, render 408).
 * History: 2026-12-02 app 588, render 332; before that 1023 and 766, before ELK moved into the worker.
 * 2026-12-03 +~70 kB: English and German message catalogs (src/core/i18n). Both are needed at start because
 * diagrams show labels in the document language, which may differ from the UI language. Further languages
 * must be loaded dynamically.
 * 2026-12-08 app 731, render 451 after the second wave (table editing, node shapes, symbols, tooltips, empty states):
 * limits raised by 20 kB; the next growth should be answered with dynamic loading, not with a higher limit.
 * 2026-12-08 app 754, render 473 after the third wave; back to 736 and 454 because the CLI messages
 * (src/core/i18n/messages/cli.ts) no longer go into the browser build (package.json "imports").
 */
const LIMITS: Record<string, number> = { app: 750, render: 470 };

if (!fs.existsSync(MANIFEST)) {
  console.log('size: skipped (no build, npm run build)');
  process.exit(0);
}

interface Chunk { file: string; name?: string; imports?: string[]; dynamicImports?: string[]; css?: string[]; isEntry?: boolean }
const manifest: Record<string, Chunk> = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

/** All files loaded from these entries without a dynamic import. */
function closure(entries: string[]): Set<string> {
  const files = new Set<string>();
  const seen = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const c = manifest[key];
    if (!c) return;
    files.add(c.file);
    c.css?.forEach((f) => files.add(f));
    c.imports?.forEach(visit);
  };
  entries.forEach(visit);
  return files;
}

const size = (files: Iterable<string>) => {
  let raw = 0, gz = 0;
  for (const f of files) {
    const b = fs.readFileSync(path.join(DIST, f));
    raw += b.length;
    gz += zlib.gzipSync(b, { level: 9 }).length;
  }
  return { raw: Math.round(raw / 1024), gz: Math.round(gz / 1024) };
};

/**
 * Chunk of a mode that main.ts loads with import('./boot') or import('./renderMode'). Its key is usually the source
 * path; when Rollup shares the chunk with a later dynamic import it is `_boot-….js`, so it is found by its name.
 */
function modeKey(name: string): string {
  const key = manifest['index.html']?.dynamicImports?.find((k) => manifest[k]?.name === name);
  assert.ok(key, `size: no chunk "${name}" among the dynamic imports of index.html`);
  return key;
}

const modes = {
  app: closure(['index.html', modeKey('boot')]),
  render: closure(['index.html', modeKey('renderMode')]),
};
const all = new Set(Object.values(manifest).map((c) => c.file));
const rows = Object.entries(modes).map(([name, files]) => ({ name, files: files.size, ...size(files) }));
rows.push({ name: 'alles', files: all.size, ...size(all) });
console.log('size: start in kB (raw / gzip)');
for (const r of rows) console.log(`  ${r.name.padEnd(7)} ${String(r.raw).padStart(6)} / ${String(r.gz).padStart(5)}   ${r.files} files`);

// Largest chunks of the app start, so one sees where it grows
const biggest = [...modes.app].map((f) => ({ f, n: fs.statSync(path.join(DIST, f)).size })).sort((a, b) => b.n - a.n).slice(0, 5);
console.log('  largest chunks at start: ' + biggest.map((b) => `${b.f.replace(/^assets\//, '')} ${Math.round(b.n / 1024)} kB`).join(', '));

for (const r of rows) {
  const limit = LIMITS[r.name];
  if (limit) assert.ok(r.gz <= limit, `start "${r.name}" is ${r.gz} kB (gzip), allowed are ${limit} kB. Better load new code dynamically (import()).`);
}
console.log('size: ok');
