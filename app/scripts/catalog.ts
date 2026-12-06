// Builds the catalog of the shipped diagram types (src/plugins/catalog): one entry per type with the hash of every
// version and variant, and the text of every version in history/. Run after changing an example:
//
//   npm run catalog            update catalog.json and history/ (new version for every changed type)
//   npm run catalog -- --check only report what would change (exit code 1), used by tests/catalog.test.ts
//
// A type whose source file is gone is marked as removed; add `replacedBy` to its entry by hand if it has a
// successor. `requires:` belongs into the description itself. Concept: docs/28-diagrammtypen-aktualisieren.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { specHash, specName, historyPath, VARIANTS, type Catalog, type CatalogEntry, type Variant } from '../src/core/catalog';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '..');

/** Source folder of each variant. */
export const SOURCES: Record<Variant, string> = {
  en: path.join(app, 'src/plugins/examples'),
  de: path.join(app, 'fixtures/handbuch/components'),
};
export const CATALOG_DIR = path.join(app, 'src/plugins/catalog');
const CATALOG_FILE = path.join(CATALOG_DIR, 'catalog.json');
export const HISTORY_DIR = path.join(CATALOG_DIR, 'history');

function specFiles(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...specFiles(dir, p));
    else if (e.name.endsWith('.plugin.yaml')) out.push(p);
  }
  return out.sort();
}

export interface BuildResult { catalog: Catalog; writes: Map<string, string>; changes: string[] }

/** Computes the new catalog and the history files to write, without writing anything. */
export function buildCatalog(old: Catalog, sources = SOURCES, historyDir = HISTORY_DIR): BuildResult {
  const catalog: Catalog = JSON.parse(JSON.stringify(old));
  const writes = new Map<string, string>();
  const changes: string[] = [];
  let revision = catalog.revision;
  const bump = () => { if (revision === catalog.revision) revision++; return revision; };

  // name → variant → { text, rel }
  const current = new Map<string, Partial<Record<Variant, { text: string; rel: string }>>>();
  for (const variant of VARIANTS) {
    for (const rel of specFiles(sources[variant])) {
      const text = fs.readFileSync(path.join(sources[variant], rel), 'utf8');
      const name = specName(text);
      if (!name) throw new Error(`${variant}/${rel}: no name`);
      const byVariant = current.get(name) ?? {};
      if (byVariant[variant]) throw new Error(`${variant}: type "${name}" defined twice (${byVariant[variant]!.rel}, ${rel})`);
      byVariant[variant] = { text, rel };
      current.set(name, byVariant);
    }
  }

  const history = (name: string, version: number, byVariant: Partial<Record<Variant, { text: string }>>) => {
    for (const [variant, v] of Object.entries(byVariant) as [Variant, { text: string }][]) {
      writes.set(historyPath(name, version, variant), v.text);
    }
  };

  for (const [name, byVariant] of [...current].sort(([a], [b]) => a.localeCompare(b))) {
    const hashes = Object.fromEntries(Object.entries(byVariant).map(([v, x]) => [v, specHash(x!.text)])) as Partial<Record<Variant, string>>;
    const files = Object.fromEntries(Object.entries(byVariant).map(([v, x]) => [v, x!.rel])) as Partial<Record<Variant, string>>;
    let e: CatalogEntry | undefined = catalog.types[name];
    if (!e || e.removed) {
      const since = e?.since ?? bump();
      const version = e ? e.version + 1 : 1;
      e = { since, version, files, versions: { ...(e?.versions ?? {}), [String(version)]: hashes } };
      catalog.types[name] = e;
      changes.push(`${name}: ${version === 1 ? 'new type' : 'back in the catalog'} (version ${version})`);
      if (version > 1) bump();
      history(name, version, byVariant);
      continue;
    }
    const latest = e.versions[String(e.version)] ?? {};
    const sameKeys = Object.keys(latest).sort().join() === Object.keys(hashes).sort().join();
    if (!sameKeys || Object.entries(hashes).some(([v, h]) => latest[v as Variant] !== h)) {
      e.version++;
      e.versions[String(e.version)] = hashes;
      history(name, e.version, byVariant);
      changes.push(`${name}: version ${e.version}`);
    }
    if (JSON.stringify(e.files) !== JSON.stringify(files)) { e.files = files; changes.push(`${name}: moved`); }
  }
  for (const [name, e] of Object.entries(catalog.types)) {
    if (current.has(name) || e.removed) continue;
    e.removed = bump();
    changes.push(`${name}: removed${e.replacedBy ? ` (replaced by ${e.replacedBy})` : ''}`);
  }
  // Every version needs its text in history/ (basis of the three-way merge)
  for (const [name, e] of Object.entries(catalog.types)) {
    for (const [version, hashes] of Object.entries(e.versions)) {
      for (const [variant, hash] of Object.entries(hashes) as [Variant, string][]) {
        const rel = historyPath(name, Number(version), variant);
        if (writes.has(rel)) continue;
        const file = path.join(historyDir, rel);
        if (!fs.existsSync(file)) throw new Error(`history/${rel} missing`);
        if (specHash(fs.readFileSync(file, 'utf8')) !== hash) throw new Error(`history/${rel} does not match its hash in catalog.json`);
      }
    }
  }
  catalog.revision = revision;
  catalog.types = Object.fromEntries(Object.entries(catalog.types).sort(([a], [b]) => a.localeCompare(b)));
  return { catalog, writes, changes };
}

export function readCatalog(): Catalog {
  return fs.existsSync(CATALOG_FILE) ? JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')) as Catalog : { revision: 0, types: {} };
}

export const catalogJson = (c: Catalog) => JSON.stringify(c, null, 2) + '\n';

function main() {
  const check = process.argv.includes('--check');
  const old = readCatalog();
  const r = buildCatalog(old);
  const json = catalogJson(r.catalog);
  const stale = r.changes.length > 0 || !fs.existsSync(CATALOG_FILE) || fs.readFileSync(CATALOG_FILE, 'utf8') !== json;
  if (check) {
    if (!stale) return void console.log('Catalog is current.');
    console.log(['Catalog is stale, run `npm run catalog`:', ...r.changes.map((c) => `  ${c}`)].join('\n'));
    process.exitCode = 1;
    return;
  }
  for (const [rel, text] of r.writes) {
    const file = path.join(HISTORY_DIR, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  fs.mkdirSync(CATALOG_DIR, { recursive: true });
  fs.writeFileSync(CATALOG_FILE, json);
  console.log(r.changes.length ? r.changes.join('\n') : 'Catalog is current.');
  console.log(`Revision ${r.catalog.revision}, ${Object.keys(r.catalog.types).length} types.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
