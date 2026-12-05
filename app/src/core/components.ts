// Loads diagram types from the description files of the documentation (components/**/*.plugin.yaml).
// Subfolders are categories (core/typePaths.ts), the name of a type stays unique across all folders.
// There are no hard-wired types: the app only ships examples (src/plugins/examples),
// which can be copied into the documentation, changed or deleted. Changes take effect immediately.
// Board and columns have built-in behavior (code); they become available via "extends".
import { reactive } from 'vue';
import { state, getText, subscribe, subscribeAny, createFile, hasFile } from './store';
import { unregisterPlugin, registerPlugin, allPlugins, type PluginDef } from './registry';
import { parseSpec, buildGraphPlugin, registerGraphPlugin, unregisterGraphPlugin, SpecError, type GraphSpec } from '../plugins/graph/plugins';
import { parseBlockSpec, parseExtendSpec, buildBlockPlugin, extendPlugin, specKind, type BlockSpec, type ExtendSpec } from '../plugins/block/block';
import { t, getLocale } from './i18n';

import { STARTER, BLOCK_STARTER } from './components-starter';
export { STARTER, BLOCK_STARTER };

import { COMPONENTS_DIR, SPEC_EXT, isSpecFile, specFileName, specPath, typeFolder } from './typePaths';
export { COMPONENTS_DIR, SPEC_EXT, isSpecFile, specFileName };

// Examples are stored by category in subfolders (examples/architecture/erd.plugin.yaml …)
const EXAMPLES_DIR = '../plugins/examples/';
const exampleTexts = import.meta.glob('../plugins/examples/**/*.plugin.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export type TypeKind = 'graph' | 'block' | 'extends';
export interface TypeSource {
  name: string; file: string; text: string;
  kind: TypeKind; spec: GraphSpec | BlockSpec | ExtendSpec;
}

/** Built-in behavior (board, columns): basis for "extends". */
const behaviors = new Map<string, PluginDef>();
export const isBehavior = (name: string) => behaviors.has(name);

function parseAny(text: string): { kind: TypeKind; spec: TypeSource['spec'] } {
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

function apply(name: string) {
  const src = [...fromDocs.values()].find((t) => t.name === name);
  if (!src) {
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

const watched = new Set<string>();
const timers = new Map<string, number>();

async function syncDocFiles() {
  const files = state.files.filter((f) => f.type === 'file' && isSpecFile(f.path)).map((f) => f.path);
  for (const f of files) {
    if (watched.has(f)) continue;
    watched.add(f);
    subscribe(f, (t) => {
      clearTimeout(timers.get(f));
      timers.set(f, window.setTimeout(() => loadDocFile(f, t), 250));
    });
    loadDocFile(f, await getText(f));
  }
  for (const f of [...watched]) {
    if (files.includes(f)) continue;
    watched.delete(f);
    loadDocFile(f, undefined);
  }
}

export async function loadComponents() {
  // Code plugins are only behavior: only a description with "extends" makes them available
  for (const d of allPlugins()) {
    if (d.core) continue;   // fixed part of the format, e.g. <code-file>
    behaviors.set(d.alias, d);
    unregisterPlugin(d.name);
  }
  await syncDocFiles();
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

export const EXAMPLES: Example[] = Object.entries(exampleTexts).flatMap(([key, text]) => {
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

/** Examples still missing in the documentation (no type of the same name, in whatever folder). */
export function missingExamples(): Example[] {
  void types.version; void state.files;
  return EXAMPLES.filter((e) => !types.byName[e.name] && !hasFile(specPath(e.name, e.folder)));
}

export async function addExamples(names: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const n of names) {
    const ex = EXAMPLES.find((e) => e.name === n);
    if (!ex) continue;
    const file = specPath(n, ex.folder);   // same category as in the example
    if (hasFile(file)) continue;
    await createFile(file, ex.text);
    out.push(file);
  }
  return out;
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
