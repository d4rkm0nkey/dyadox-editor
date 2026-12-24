// File operations with link adjustment: rename, move, delete, extract.
import {
  state, hasFile, hasDir, getText, getCached, replaceRange, loadAllTexts, moveWithTexts, removePath, removePaths,
  createFile, flushAll, saveNow, clearHistory, ensureLayoutLoaded, readLayout, writeLayout,
} from './store';
import { mover, planRelinks, isLinkSource, type Move } from './linkCheck';
import { dirname, stem, join, relativeFrom, encodeLinkPath, basename, suffix, pageOfDir } from './paths';
import { pageDir } from './start';
import { readElement, readOpenTag, buildOpenTag, dedent, type Attr } from './scan';
import { pluginFor } from './registry';
import { t, translate } from './i18n';
import { docLang } from './i18n/docLang';

/** Renames/moves and adjusts all links in Markdown and viz files (rewriting: linkCheck.ts). */
export async function relocate(moves: Move[]) {
  for (const m of moves) {
    if (hasFile(m.to) || (hasDir(m.to) && m.to !== '')) throw new Error(t('core.opsExists', { path: m.to }));
  }
  await flushAll();
  await loadAllTexts();
  const map = mover(moves);
  const entries = state.files.filter((f) => f.type === 'file' && isLinkSource(f.path))
    .map((f) => ({ at: f.path, now: map(f.path), text: getCached(f.path) ?? '' }));
  const updates = planRelinks(entries, moves); // new path → new text
  const baseOf = new Map(entries.map((e) => [e.now, e.at]));

  await moveWithTexts(moves, [...updates].map(([path, text]) => ({ path, base: baseOf.get(path) ?? path, text })));
  clearHistory();
}

/** Moves for a tree node: file + folder of the same name. */
export function movesFor(file: string | undefined, dir: string | undefined, newDir: string, newStem: string): Move[] {
  const moves: Move[] = [];
  if (file) moves.push({ from: file, to: join(newDir, newStem + suffix(file)) });
  if (dir) moves.push({ from: dir, to: join(newDir, newStem) });
  return moves.filter((m) => m.from !== m.to);
}

export async function deleteWithCompanion(file: string | undefined, dir: string | undefined, mode: 'all' | 'lift') {
  await flushAll();
  if (dir && mode === 'lift') {
    const parent = dirname(dir);
    const children = state.files.filter((f) => dirname(f.path) === dir);
    const moves = children.map((c) => ({ from: c.path, to: join(parent, basename(c.path)) }));
    const clash = moves.find((m) => hasFile(m.to) || hasDir(m.to));
    if (clash) throw new Error(t('core.opsExistsLift', { path: clash.to }));
    if (moves.length) await relocate(moves);
  }
  if (file) await removePath(file);
  if (dir) await removePath(dir);
  await cleanupEmpty(dirname(file ?? dir ?? ''));
  clearHistory();
}

/** Deletes several entries of the tree with everything in them (none of them lies inside another). */
export async function deleteEntries(entries: { file?: string; dir?: string }[]) {
  await removePaths(entries.flatMap((e) => [e.file, e.dir].filter((p): p is string => !!p)));
  for (const parent of new Set(entries.map((e) => dirname(e.file ?? e.dir ?? '')))) await cleanupEmpty(parent);
  clearHistory();
}

/** Removes empty folders of a page/view (the page stays). */
export async function cleanupEmpty(dir: string) {
  let d = dir;
  while (d) {
    const hasOwner = !!pageOfDir(d, hasFile) || hasFile(d + '.viz');
    const empty = !state.files.some((f) => dirname(f.path) === d);
    if (!(hasOwner && empty)) break;
    await removePath(d);
    d = dirname(d);
  }
}

export function uniquePath(dir: string, base: string, extension: string): string {
  const clean = base.trim().replace(/[\\/:*?"<>|]/g, '-') || translate(docLang(), 'core.opsDefaultName');
  let p = join(dir, clean + extension);
  let i = 2;
  while (hasFile(p) || hasDir(p.slice(0, -extension.length || undefined))) p = join(dir, `${clean} ${i++}${extension}`);
  return p;
}

// ---------------------------------------------------------------------------------------------
// Plugin tag helpers

export function readPluginAt(file: string, start: number) {
  const text = getCached(file) ?? '';
  const el = readElement(text, start);
  if (!el) return null;
  const def = pluginFor(el.name);
  if (!def) return null;
  return { el, def, raw: text.slice(el.innerStart, el.innerEnd) };
}

export function setOpenTagAttrs(file: string, start: number, attrs: Attr[]) {
  const text = getCached(file) ?? '';
  const open = readOpenTag(text, start);
  if (!open) return;
  replaceRange(file, start, open.end, buildOpenTag(open.name, attrs), 'attrs');
}

/** Makes sure a plugin tag has an id attribute (for layout.json). */
export function ensureId(file: string, start: number, prefix: string): string {
  const text = getCached(file) ?? '';
  const open = readOpenTag(text, start)!;
  const existing = open.attrs.find((a) => a.name === 'id')?.value;
  if (existing) return existing;
  let n = 1;
  while (new RegExp(`id="${prefix}-${n}"`).test(text)) n++;
  const id = `${prefix}-${n}`;
  setOpenTagAttrs(file, start, [{ name: 'id', value: id }, ...open.attrs]);
  return id;
}

/** Moves an inline diagram from a .md file into a .viz file of its own. */
export async function extractToViz(mdFile: string, start: number): Promise<string> {
  const text = getCached(mdFile) ?? (await getText(mdFile));
  const el = readElement(text, start);
  if (!el) throw new Error(t('core.opsElementNotFound'));
  const def = pluginFor(el.name);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const block = text.slice(lineStart, el.outerEnd);
  const id = el.attrs.find((a) => a.name === 'id')?.value;
  const dir = pageDir(mdFile);
  const vizPath = uniquePath(dir, id ?? (def?.alias ?? translate(docLang(), 'core.opsVizFileName')), '.viz');
  await createFile(vizPath, dedent(block).trim() + '\n');
  // Positions go along from the layout.json of the page (key: the id)
  await ensureLayoutLoaded(mdFile);
  const pos = id ? readLayout(mdFile)[id] : undefined;
  if (pos) { writeLayout(vizPath, id!, pos); writeLayout(mdFile, id!, null); }
  const title = def?.title ?? translate(docLang(), 'core.opsVizTitle');
  replaceRange(mdFile, lineStart, el.outerEnd, `![${title}](${encodeLinkPath(relativeFrom(mdFile, vizPath))})`, 'extract');
  await saveNow(mdFile);
  return vizPath;
}

/** Creates a new view under a page/folder. */
export async function createViz(dir: string, name: string, content: string): Promise<string> {
  const p = uniquePath(dir, name, '.viz');
  await createFile(p, content.endsWith('\n') ? content : content + '\n');
  return p;
}

export async function createPage(dir: string, name: string): Promise<string> {
  const p = uniquePath(dir, name, '.md');
  await createFile(p, `# ${stem(p)}\n\n`);
  return p;
}

export function embedLine(fromMd: string, vizPath: string, title: string) {
  return `![${title}](${encodeLinkPath(relativeFrom(fromMd, vizPath))})`;
}
