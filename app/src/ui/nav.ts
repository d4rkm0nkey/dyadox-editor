// Editor stack: page → diagram → plugin → part … (breadcrumb navigation)
import { reactive } from 'vue';
import { state, trackRange, untrackRange, getText, getCached, hasFile, type RangeRef } from '../core/store';
import { readElement, readOpenTag, segment } from '../core/scan';
import { pluginFor, isPluginTag } from '../core/registry';
import { ext, stem } from '../core/paths';
import { isStart, START_TITLE } from '../core/start';
import { pageName } from '../core/properties';
import { isTemplateFile } from '../core/templates';
import { noteRecentFile } from '../core/commands';

export type Entry =
  | { id: number; kind: 'page'; file: string }
  | { id: number; kind: 'viz'; file: string }
  | { id: number; kind: 'file'; file: string }
  | { id: number; kind: 'plugin'; ref: RangeRef; tag: string }
  | { id: number; kind: 'fragment'; ref: RangeRef; label: string };

let nextId = 1;

export const nav = reactive({
  stack: [] as Entry[],
  dialog: null as null | { kind: string; [k: string]: unknown },
  /** File shown as "does not exist" instead of an editor (App.vue); `deleted`: it was open and was deleted outside the app. */
  missing: null as null | { file: string; deleted: boolean },
});

export function top(): Entry | undefined {
  return nav.stack[nav.stack.length - 1];
}

function release(e: Entry) {
  if (e.kind === 'plugin' || e.kind === 'fragment') untrackRange(e.ref);
}

/** Address of a file in the location bar. */
export const hashOf = (file: string) => `#/${encodeURI(file)}`;

export async function openFile(file: string) {
  nav.stack.forEach(release);
  await getText(file);
  const kind = ext(file) === '.md' ? 'page' : ext(file) === '.viz' ? 'viz' : 'file';
  nav.stack = [{ id: nextId++, kind, file } as Entry];
  nav.missing = null;
  noteRecentFile(file);
  const h = hashOf(file);
  if (location.hash !== h) history.pushState(null, '', h);
}

export async function pushViz(file: string) {
  const text = await getText(file);
  const entries: Entry[] = [{ id: nextId++, kind: 'viz', file }];
  // If the diagram consists of a single component only, open its editor right away (the HTML editor stays in the breadcrumbs)
  const segs = segment(text, isPluginTag).filter((s) => s.kind !== 'style' && text.slice(s.start, s.end).trim());
  if (segs.length === 1 && segs[0].kind === 'plugin') {
    const e = pluginEntry(file, text, segs[0].tag.outerStart);
    if (e) entries.push(e);
  }
  nav.stack.push(...entries);
}

function pluginEntry(file: string, text: string, start: number): Entry | null {
  const el = readElement(text, start);
  if (!el || !pluginFor(el.name)) return null;
  return { id: nextId++, kind: 'plugin', ref: trackRange(file, el.outerStart, el.outerEnd), tag: el.name };
}

export async function pushPlugin(file: string, start: number) {
  const e = pluginEntry(file, await getText(file), start);
  if (e) nav.stack.push(e);
}

export function pushFragment(file: string, start: number, end: number, label: string) {
  nav.stack.push({ id: nextId++, kind: 'fragment', ref: trackRange(file, start, end), label });
}

/** Replaces the top entry (e.g. after moving it out into a viz file). */
export async function replaceTopWithPlugin(file: string, start: number) {
  const e = nav.stack.pop();
  if (e) release(e);
  await pushPlugin(file, start);
}

export function popTo(index: number) {
  while (nav.stack.length > index + 1) release(nav.stack.pop()!);
}

export function pop() {
  if (nav.stack.length > 1) release(nav.stack.pop()!);
}

/** Removes entries whose file or element no longer exists (e.g. after undo). */
export function validateStack() {
  for (let i = 1; i < nav.stack.length; i++) {
    const e = nav.stack[i];
    const file = entryFile(e);
    const text = getCached(file);
    let ok = hasFile(file) && text !== undefined;
    if (ok && e.kind === 'plugin') ok = !!readElement(text!, e.ref.start) && pluginFor(readElement(text!, e.ref.start)!.name) !== undefined;
    if (ok && (e.kind === 'plugin' || e.kind === 'fragment')) ok = e.ref.valid && e.ref.end <= text!.length;
    if (!ok) { popTo(i - 1); return; }
  }
}

export function entryFile(e: Entry): string {
  return 'file' in e ? e.file : e.ref.file;
}

export function entryLabel(e: Entry): string {
  switch (e.kind) {
    case 'page': return pageNameOf(e.file).label;
    case 'viz': return `${stem(e.file)}.viz`;
    case 'file': return e.file.split('/').pop()!;
    case 'plugin': {
      const def = pluginFor(e.tag);
      const text = getCached(e.ref.file) ?? '';
      const id = readOpenTag(text, e.ref.start)?.attrs.find((a) => a.name === 'id')?.value;
      return `${def?.title ?? e.tag}${id ? ` (${id})` : ''}`;
    }
    case 'fragment': return e.label;
  }
}

const names = new Map<string, { text: string; name: ReturnType<typeof pageName> }>();

/** Name of a page for tree, breadcrumbs and quick open (core/properties.ts), computed once per text.
 *  The home page is "Start", templates keep their file name (their title is a placeholder).
 *  Reactive via state.version. */
export function pageNameOf(file: string): ReturnType<typeof pageName> {
  void state.version;
  const text = getCached(file);
  if (isStart(file) || text === undefined || isTemplateFile(file)) return { label: isStart(file) ? START_TITLE : stem(file) };
  let c = names.get(file);
  if (c?.text !== text) names.set(file, c = { text, name: pageName(file, text) });
  return c.name;
}

/** The page (bottom entry) everything belongs to. */
export function pageFile(): string | undefined {
  const b = nav.stack[0];
  return b && b.kind === 'page' ? b.file : undefined;
}
