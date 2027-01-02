// `dyadox types`: state and updates of the diagram types that came from the catalog.
//
//   dyadox types [status] [folder] [--json]           state of every catalog type in the docs
//   dyadox types update [name…] [--merge|--theirs]     update unchanged copies; changed ones only with --merge/--theirs
//   dyadox types keep <name…>                          keep the own version, the update counts as seen
//   dyadox types add <name…>                           add a catalog type (new or deleted)
//
// Same logic as the app (src/core/catalog.ts); the catalog texts come from src/plugins/catalog/history/.
import fs from 'node:fs';
import path from 'node:path';
import { pathToWrite } from './storage/inside';
import {
  classify, planUpdate, keepLocal, withOrigin, variantFor, historyPath, isUpdate,
  type Catalog, type CatalogTexts, type TypeStatus, type UpdatePlan,
} from '../src/core/catalog';
import { findUsages, compareUsages, type UsageComparison } from '../src/core/usages';
import { hasConflictMarkers } from '../src/core/merge';
import { COMPONENTS_DIR } from '../src/core/typePaths';
import { walk, specFiles } from './check';
import { loadTypes } from './checkComponents';
import { prefsFile } from './prefs';
import catalogJson from '../src/plugins/catalog/catalog.json';

export const CATALOG = catalogJson as Catalog;

/** Catalog texts from the history folder of the package. */
export function fileTexts(historyDir: string): CatalogTexts {
  return async (name, version, variant) => {
    for (const v of [variant, 'en' as const]) {
      const file = path.join(historyDir, historyPath(name, version, v));
      if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
    }
    return undefined;
  };
}

/** Catalog revision the person last looked at in the app (project settings), if known. */
export function seenRevision(root: string): number | undefined {
  try {
    const v = (JSON.parse(fs.readFileSync(prefsFile('project', root), 'utf8')) as Record<string, unknown>).catalogSeen;
    return typeof v === 'number' ? v : undefined;
  } catch { return undefined; }
}

export function typeStatuses(root: string, lang: string | undefined, seen = seenRevision(root)): TypeStatus[] {
  const specs = specFiles(root, walk(root));
  return classify(CATALOG, [...specs].map(([file, text]) => ({ file, text })), { seen, lang });
}

/** Usages of a type in all pages and views of the docs. */
function usagesIn(root: string, names: string[]) {
  const out: { usage: ReturnType<typeof findUsages>[number]; text: string }[] = [];
  for (const p of walk(root).filter((f) => /\.(md|viz)$/.test(f))) {
    const text = fs.readFileSync(path.join(root, p), 'utf8');
    for (const usage of findUsages(p, text, names)) out.push({ usage, text });
  }
  return out;
}

/** Checks all usages of the type in `file` against a new text of that file. */
export function checkUpdate(root: string, file: string, newText: string): UsageComparison & { specError?: string } {
  const specs = specFiles(root, walk(root));
  const before = loadTypes(new Map([[file, specs.get(file) ?? '']]));
  const after = loadTypes(new Map([[file, newText]]));
  const specError = after.issues.find((i) => i.severity === 'error')?.message;
  const pick = (table: typeof before) => [...table.types.values()].find((x) => x.file === file);
  const oldDef = pick(before), newDef = pick(after);
  const alias = newDef?.alias ?? oldDef?.alias;
  if (!alias) return { total: 0, broken: [], specError };
  const usages = usagesIn(root, [alias, `sd-${alias}`]);
  return { ...compareUsages(usages, oldDef, newDef), specError };
}

export interface UpdateOutcome { status: TypeStatus; plan?: UpdatePlan; written: boolean; reason?: 'changed' | 'conflicts' | 'markers' | 'breaks' | 'spec'; check?: ReturnType<typeof checkUpdate> }

/**
 * Updates copies. Unchanged ones always; changed ones only with `mode` merge (conflicts as markers, exit code 1)
 * or theirs (take the new version). With `force` also when usages would break.
 */
export async function updateTypes(root: string, statuses: TypeStatus[], texts: CatalogTexts, opts: { mode?: 'merge' | 'theirs'; force?: boolean } = {}): Promise<UpdateOutcome[]> {
  const out: UpdateOutcome[] = [];
  for (const s of statuses.filter(isUpdate)) {
    if (s.state === 'diverged' && !opts.mode) { out.push({ status: s, written: false, reason: 'changed' }); continue; }
    const abs = path.join(root, s.file!);
    const local = fs.readFileSync(abs, 'utf8');
    // Markers of an earlier merge: resolve them first (or take the new version)
    if (opts.mode === 'merge' && hasConflictMarkers(local)) { out.push({ status: s, written: false, reason: 'markers' }); continue; }
    const plan = await planUpdate(s, local, texts);
    const text = s.state === 'diverged' && opts.mode === 'theirs' ? plan.theirs : plan.text;
    const conflicts = text === plan.text ? plan.conflicts : 0;
    if (conflicts) {
      // markers in the file: resolve by hand, then `dyadox check`
      fs.writeFileSync(abs, text);
      out.push({ status: s, plan, written: true, reason: 'conflicts' });
      continue;
    }
    const check = checkUpdate(root, s.file!, text);
    if (check.specError && !opts.force) { out.push({ status: s, plan, written: false, reason: 'spec', check }); continue; }
    if (check.broken.length && !opts.force) { out.push({ status: s, plan, written: false, reason: 'breaks', check }); continue; }
    fs.writeFileSync(abs, text);
    out.push({ status: s, plan, written: true, check });
  }
  return out;
}

export function keepTypes(root: string, statuses: TypeStatus[]): TypeStatus[] {
  const done: TypeStatus[] = [];
  for (const s of statuses.filter(isUpdate)) {
    const abs = path.join(root, s.file!);
    fs.writeFileSync(abs, keepLocal(s, fs.readFileSync(abs, 'utf8')));
    done.push(s);
  }
  return done;
}

/** Adds a catalog type in the variant of the document language. Returns the file, or null if it exists. */
export async function addType(root: string, name: string, lang: string | undefined, texts: CatalogTexts): Promise<string | null> {
  const e = CATALOG.types[name];
  if (!e || e.removed) throw new Error(name);
  const variant = variantFor(e, lang);
  const rel = `${COMPONENTS_DIR}/${e.files[variant] ?? e.files.en}`;
  const abs = pathToWrite(root, rel);
  if (fs.existsSync(abs)) return null;
  const text = await texts(name, e.version, variant);
  if (text === undefined) throw new Error(name);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, withOrigin(text, name, e.version, variant));
  return rel;
}
