// Loads diagram types from the description files of the documentation (components/**/*.plugin.yaml).
// Subfolders are categories (core/typePaths.ts), the name of a type stays unique across all folders.
// There are no hard-wired types: the app only ships examples (src/plugins/examples),
// which can be copied into the documentation, changed or deleted. Changes take effect immediately.
// Board and columns have built-in behavior (code); they become available via "extends".
import { reactive } from 'vue';
import { state, getText, getCached, setText, subscribe, subscribeAny, createFile, hasFile } from './store';
import { readOnly } from './lock';
import { unregisterPlugin, registerPlugin, allPlugins, typeRestore, type PluginDef } from './registry';
import { parseSpec, buildGraphPlugin, registerGraphPlugin, unregisterGraphPlugin, SpecError, type GraphSpec } from '../plugins/graph/plugins';
import { parseBlockSpec, parseExtendSpec, buildBlockPlugin, extendPlugin, specKind, type BlockSpec, type ExtendSpec } from '../plugins/block/block';
import { single } from './single';
import { t, getLocale } from './i18n';
import { docLang } from './i18n/docLang';
import { getPref, setPref } from './prefs';
import { APP_VERSION } from './version';
import {
  classify, requiresNewer, specName, withOrigin, planUpdate, keepLocal, variantFor, historyPath, isUpdate,
  type Catalog, type CatalogTexts, type TypeStatus, type UpdatePlan, type Variant,
} from './catalog';
import catalogJson from '../plugins/catalog/catalog.json';

import { STARTER, BLOCK_STARTER } from './components-starter';
export { STARTER, BLOCK_STARTER };

import { COMPONENTS_DIR, SPEC_EXT, isSpecFile, specFileName, specPath, typeFolder } from './typePaths';
export { COMPONENTS_DIR, SPEC_EXT, isSpecFile, specFileName };

// Examples are stored by category in subfolders (examples/architecture/erd.plugin.yaml …)
const EXAMPLES_DIR = '../plugins/examples/';

export type TypeKind = 'graph' | 'block' | 'extends';
export interface TypeSource {
  name: string; file: string; text: string;
  kind: TypeKind; spec: GraphSpec | BlockSpec | ExtendSpec;
}

/** Built-in behavior (board, columns): basis for "extends". */
const behaviors = new Map<string, PluginDef>();
export const isBehavior = (name: string) => behaviors.has(name);

function parseAny(text: string): { kind: TypeKind; spec: TypeSource['spec'] } {
  // Needs a newer Dyadox: say so instead of failing on a field this version does not know
  const newer = requiresNewer(text, APP_VERSION);
  if (newer) throw new SpecError(t('core.typeRequiresNewer', { version: newer.required, current: APP_VERSION }), newer.line);
  const kind = specKind(text);
  if (kind === 'extends') return { kind, spec: parseExtendSpec(text, isBehavior) };
  if (kind === 'block') return { kind, spec: parseBlockSpec(text) };
  return { kind, spec: parseSpec(text) };
}

function register(src: TypeSource) {
  if (src.kind === 'graph') { registerGraphPlugin(buildGraphPlugin(src.spec as GraphSpec)); return; }
  unregisterGraphPlugin(`sd-${src.name}`);
  if (src.kind === 'block') registerPlugin(buildBlockPlugin(src.spec as BlockSpec));
  else { const s = src.spec as ExtendSpec; registerPlugin(extendPlugin(behaviors.get(s.extends)!, s)); }
}

/** State per description file (for the workshop and the tree). */
export const types = reactive({
  errors: {} as Record<string, { message: string; line?: number }>,
  byName: {} as Record<string, TypeSource>,
  version: 0,
});

const fromDocs = new Map<string, TypeSource>(); // file → type
/** Texts of all description files, also faulty ones (for the catalog state). */
const docTexts = reactive(new Map<string, string>());

/**
 * Shipped types that apply without a file: with a single file (core/single.ts, its folder is unknown) and, if the page
 * wants it (lib.ts, `shippedTypes`), in a folder without any type. Not in types.byName: nothing in the docs defines them.
 */
const shipped = new Map<string, TypeSource>();
let shippedWanted = false;
export function setShippedTypes(on: boolean): void { shippedWanted = on; }

async function syncShipped(hasOwn: boolean) {
  const on = !!single.value || (shippedWanted && !hasOwn);
  if (on === shipped.size > 0) return;
  const names = [...shipped.keys()];
  shipped.clear();
  if (on) for (const e of await loadExamples()) {
    shipped.set(e.name, { name: e.name, file: '', text: e.text, ...parseAny(e.text) });
    names.push(e.name);
  }
  names.forEach(apply);
}

function apply(name: string) {
  const src = [...fromDocs.values()].find((t) => t.name === name);
  const own = shipped.get(name);
  if (!src && own) {
    register(own);
    delete types.byName[name];
  } else if (!src) {
    unregisterGraphPlugin(`sd-${name}`);
    unregisterPlugin(`sd-${name}`);
    delete types.byName[name];
  } else {
    register(src);
    types.byName[name] = src;
  }
  types.version++;
}

function loadDocFile(file: string, text: string | undefined) {
  const before = fromDocs.get(file);
  if (text === undefined || !hasFile(file)) docTexts.delete(file);
  else docTexts.set(file, text);
  if (text === undefined || !hasFile(file)) {
    fromDocs.delete(file);
    delete types.errors[file];
    if (before) apply(before.name);
    return;
  }
  try {
    const { kind, spec } = parseAny(text);
    const clash = [...fromDocs.entries()].find(([f, t]) => f !== file && t.name === spec.name);
    if (clash) throw new SpecError(t('core.typeNameTaken', { name: spec.name, file: clash[0] }), 1);
    fromDocs.set(file, { name: spec.name, file, text, kind, spec });
    delete types.errors[file];
    if (before && before.name !== spec.name) apply(before.name);
    apply(spec.name);
  } catch (e) {
    const err = e instanceof SpecError ? e : new SpecError((e as Error).message);
    types.errors[file] = { message: err.message, line: err.line };
    // With an error the last working version stays active
    types.version++;
  }
}

/** Files with types that are followed, with the way to stop. */
const watched = new Map<string, () => void>();
const timers = new Map<string, number>();

async function syncDocFiles() {
  const files = state.files.filter((f) => f.type === 'file' && isSpecFile(f.path)).map((f) => f.path);
  await syncShipped(files.length > 0);
  for (const f of files) {
    if (watched.has(f)) continue;
    watched.set(f, subscribe(f, (t) => {
      clearTimeout(timers.get(f));
      timers.set(f, window.setTimeout(() => loadDocFile(f, t), 250));
    }));
    loadDocFile(f, await getText(f));
  }
  for (const f of [...watched.keys()]) if (!files.includes(f)) forget(f);
}

function forget(file: string) {
  watched.get(file)?.();
  watched.delete(file);
  clearTimeout(timers.get(file));
  loadDocFile(file, undefined);
}

/** Before other files are loaded: a type of the same name or in a file of the same path may look different there. */
function forgetTypes() {
  for (const f of [...watched.keys()]) forget(f);
  const names = [...shipped.keys()];
  shipped.clear();
  names.forEach(apply);
}

/** Code plugins are only behavior: only a description with "extends" makes them available. */
function takeBehaviors() {
  for (const d of allPlugins()) {
    if (d.core) continue;   // fixed part of the format, e.g. <code-file>
    behaviors.set(d.alias, d);
    unregisterPlugin(d.name);
  }
}

let checking = false;

/** Loads the types of the docs and follows changes; again after the files were replaced (another space, src/lib.ts). */
export async function loadComponents() {
  if (checking) forgetTypes();
  takeBehaviors();
  await syncDocFiles();
  if (checking) return;
  checking = true;
  // new/deleted files in components/
  let lastList = '';
  const check = () => {
    const list = state.files.filter((f) => isSpecFile(f.path)).map((f) => f.path).join('|');
    if (list !== lastList) { lastList = list; syncDocFiles(); }
  };
  subscribeAny(check);
  setInterval(check, 1000);
}

// ---------------------------------------------------------------------------------------------
// Examples, creating

export interface Example { name: string; title: string; icon: string; description: string; kind: TypeKind; text: string; folder: string }

/** The shipped examples, empty until loadExamples() has loaded them (reactive, so a dialog shows them once they are there). */
const examples = reactive({ list: [] as Example[] });
let examplesLoaded: Promise<Example[]> | undefined;

/** Loads the texts of the shipped examples once (core/exampleTexts.ts, a chunk of its own: not needed at start). */
export function loadExamples(): Promise<Example[]> {
  return examplesLoaded ??= import('./exampleTexts').then(({ exampleTexts }) => {
    examples.list = Object.entries(exampleTexts).flatMap(([key, text]) => {
      try {
        const kind = specKind(text);
        const spec = kind === 'extends' ? parseExtendSpec(text, () => true) : kind === 'block' ? parseBlockSpec(text) : parseSpec(text);
        const folder = typeFolder(key.slice(EXAMPLES_DIR.length));
        return [{ name: spec.name, title: spec.title ?? spec.name, icon: spec.icon ?? 'diamond', description: spec.description ?? '', kind, text, folder }];
      } catch (e) {
        console.error('Example diagram type is invalid:', e);
        return [];
      }
    }).sort((a, b) => a.title.localeCompare(b.title, getLocale()));
    return examples.list;
  });
}

/** Without a docs folder (embed bundle, src/embed.ts): the shipped examples are the types. */
export async function loadExampleTypes() {
  takeBehaviors();
  for (const e of await loadExamples()) register({ name: e.name, file: '', text: e.text, ...parseAny(e.text) });
}

/** Examples still missing in the documentation (no type of the same name, in whatever folder); empty until they are loaded. */
export function missingExamples(): Example[] {
  void loadExamples();
  void types.version; void state.files;
  return examples.list.filter((e) => !types.byName[e.name] && !hasFile(specPath(e.name, e.folder)));
}

export async function addExamples(names: string[]): Promise<string[]> {
  const out: string[] = [];
  const list = await loadExamples();
  for (const n of names) {
    const ex = list.find((e) => e.name === n);
    if (!ex) continue;
    const file = specPath(n, ex.folder);   // same category as in the example
    if (hasFile(file)) continue;
    // origin: the version the copy starts from, basis for later updates
    const entry = CATALOG.types[n];
    await createFile(file, entry ? withOrigin(ex.text, n, entry.version, 'en') : ex.text);
    out.push(file);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Catalog: updates of the shipped types (core/catalog.ts, docs/28-diagrammtypen-aktualisieren.md)

export const CATALOG = catalogJson as Catalog;

const historyTexts = import.meta.glob('../plugins/catalog/history/**/*.yaml', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

/** Text of a catalog type in a version and variant (loaded on demand). */
export const catalogText: CatalogTexts = async (name, version, variant) => {
  const load = historyTexts[`../plugins/catalog/history/${historyPath(name, version, variant)}`]
    ?? historyTexts[`../plugins/catalog/history/${historyPath(name, version, 'en')}`];
  return load ? load() : undefined;
};

/**
 * Catalog revision this person last looked at in these docs. The first time it is set to the current one, so
 * that only types of later updates count as new.
 */
function catalogSeen(): number {
  const v = getPref<number>('project', 'catalogSeen', -1);
  return v < 0 ? CATALOG.revision : v;
}

const seenState = reactive({ seen: -1 });

/** State of every catalog type in the docs (reactive). */
export function typeStatuses(): TypeStatus[] {
  void types.version;
  if (seenState.seen < 0) seenState.seen = catalogSeen();
  const locals = [...docTexts].map(([file, text]) => ({ file, text }));
  return classify(CATALOG, locals, { seen: seenState.seen, lang: docLang() });
}

/** Number of things to look at: updates and new types (dot at "+ Diagram type"). */
export function catalogBadge(): number {
  return typeStatuses().filter((s) => isUpdate(s) || s.state === 'new').length;
}

/** Remembers that the person has seen the catalog of this version (new types are no longer marked). */
export function markCatalogSeen() {
  if (getPref<number>('project', 'catalogSeen', -1) === CATALOG.revision && seenState.seen === CATALOG.revision) return;
  setPref('project', 'catalogSeen', CATALOG.revision);
  seenState.seen = CATALOG.revision;
}

/** State of the type defined in `file`, if it comes from the catalog. */
export function statusOfFile(file: string): TypeStatus | undefined {
  return typeStatuses().find((s) => s.file === file);
}

/** Computes the update of a copy (text after merging, conflicts). Writes nothing. */
export async function planTypeUpdate(s: TypeStatus): Promise<UpdatePlan> {
  return planUpdate(s, getCached(s.file!) ?? await getText(s.file!), catalogText);
}

/** Writes an update (or the result of a resolved merge). */
export function applyTypeText(file: string, text: string) {
  setText(file, text);
}

/** "Keep mine": the update counts as seen, the text stays. */
export function keepTypeVersion(s: TypeStatus) {
  const text = getCached(s.file!);
  if (text !== undefined) setText(s.file!, keepLocal(s, text));
}

/** Updates all unchanged copies at once. Returns the files written. */
export async function updateUnchanged(list = typeStatuses().filter((s) => s.state === 'outdated')): Promise<string[]> {
  const out: string[] = [];
  for (const s of list) {
    if (s.state !== 'outdated' || !s.file) continue;
    const plan = await planTypeUpdate(s);
    setText(s.file, plan.text);
    out.push(s.file);
  }
  return out;
}

/** Adds a catalog type (new or deleted) in the variant that fits the document language. Returns the file. */
export async function addCatalogType(name: string): Promise<string> {
  const e = CATALOG.types[name];
  if (!e || e.removed) throw new Error(t('core.typeNotInCatalog', { name }));
  if (types.byName[name]) throw new Error(t('core.typeExists', { name }));
  const variant: Variant = variantFor(e, docLang());
  const text = await catalogText(name, e.version, variant);
  const rel = e.files[variant] ?? e.files.en!;
  const file = `${COMPONENTS_DIR}/${rel}`;
  if (hasFile(file) || text === undefined) throw new Error(t('core.typeExists', { name }));
  await createFile(file, withOrigin(text, name, e.version, variant));
  return file;
}

/**
 * Adds every shipped type the docs do not have yet, in the variant `dyadox init` copies for the document language
 * (German starter types for German, otherwise the examples). For docs opened without `dyadox init`. Returns the files.
 */
export async function addShippedTypes(): Promise<string[]> {
  const variant: Variant = docLang() === 'de' ? 'de' : 'en';
  const out: string[] = [];
  for (const [name, e] of Object.entries(CATALOG.types)) {
    const rel = e.files[variant];
    if (e.removed || !rel || types.byName[name]) continue;
    const file = `${COMPONENTS_DIR}/${rel}`;
    const text = await catalogText(name, e.version, variant);
    if (text === undefined || hasFile(file)) continue;
    await createFile(file, withOrigin(text, name, e.version, variant));
    out.push(file);
  }
  // All of them are known now: none counts as "new in this update"
  markCatalogSeen();
  return out;
}

/** Can a missing type be restored from the catalog? */
export const inCatalog = (name: string) => !!CATALOG.types[name] && !CATALOG.types[name].removed;

// Only when no file defines the type (a file with an error in it shows that error instead)
typeRestore.can = (name) => readOnly.value === null && inCatalog(name) && !types.byName[name] && !shipped.has(name) && ![...docTexts.values()].some((text) => specName(text) === name);
typeRestore.run = async (name) => {
  try {
    const file = await addCatalogType(name);
    state.notice = t('core.typeRestored', { name, file });
  } catch (e) { state.error = (e as Error).message; }
};

/**
 * Builds a type from a description without registering it, e.g. to check the usages against a new version.
 * Throws on errors in the description.
 */
export function buildTypeDef(text: string): PluginDef {
  const newer = requiresNewer(text, APP_VERSION);
  if (newer) throw new SpecError(t('core.typeRequiresNewer', { version: newer.required, current: APP_VERSION }), newer.line);
  const { kind, spec } = parseAny(text);
  if (kind === 'graph') return buildGraphPlugin(spec as GraphSpec);
  if (kind === 'block') return buildBlockPlugin(spec as BlockSpec);
  const s = spec as ExtendSpec;
  return extendPlugin(behaviors.get(s.extends)!, s);
}

/** File a type is defined in. */
export function fileOf(name: string): string | undefined {
  return types.byName[name]?.file;
}

export async function createType(name: string, title: string, kind: 'graph' | 'block' = 'graph', folder = ''): Promise<string> {
  const file = specPath(name, folder);
  if (hasFile(file) || types.byName[name]) throw new Error(t('core.typeExists', { name }));
  await createFile(file, kind === 'block' ? BLOCK_STARTER(name, title) : STARTER(name, title));
  return file;
}

// Module with state (registrations, custom elements): reload the whole page on changes,
// otherwise an open tab shows types as "unknown".
if (import.meta.hot) import.meta.hot.accept(() => location.reload());
