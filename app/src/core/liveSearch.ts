// Full-text index of the open documentation: built in the background (warmUp after loading), then updated
// per file. On every query it checks which files have changed (subscribeAny) or have been
// added or removed (file list); only those are indexed again.
// Diagram blocks are read by the graph model (element names and descriptions instead of raw text).
import { state, getCached, subscribeAny } from './store';
import { ext } from './paths';
import { pluginFor, isPluginTag } from './registry';
import { graphPlugins } from '../plugins/graph/plugins';
import { parseGraph } from '../plugins/graph/model';
import { SearchIndex, type DiagramElement, type IndexOptions } from './search';

const INDEXED = new Set(['.md', '.viz']);

/** Elements of a graph diagram: nodes (name, description, members, <part> text), groups, edge labels. */
export function readDiagram(tag: string, inner: string): DiagramElement[] | null {
  const def = pluginFor(tag);
  const g = def && graphPlugins.get(def.name);
  if (!g) return null;
  const m = parseGraph(inner, g.dialect);
  const out: DiagramElement[] = [];
  const strip = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  for (const n of m.nodes.values()) {
    const part = m.parts.find((p) => p.forName === n.id);
    const text = [n.desc, ...n.members, n.tags.join(' '), part ? strip(inner.slice(part.tag.innerStart, part.tag.innerEnd)) : ''].filter(Boolean).join(' · ');
    const line = n.declLine ?? m.edges.find((e) => e.from === n.id || e.to === n.id)?.line ?? 0;
    out.push({ kind: 'node', id: n.id, name: n.label, text, line });
  }
  for (const gr of m.groups.values()) out.push({ kind: 'group', id: gr.id, name: gr.id, text: gr.desc, line: gr.line });
  for (const e of m.edges) if (e.label) out.push({ kind: 'edge', id: '', name: e.label, text: `${m.nodes.get(e.from)?.label ?? e.from} → ${m.nodes.get(e.to)?.label ?? e.to}`, line: e.line });
  return out;
}

const OPTIONS: IndexOptions = { isPlugin: isPluginTag, readDiagram };

let index = new SearchIndex([], OPTIONS);
const dirty = new Set<string>();
let filesRef: unknown = null;
let known = new Set<string>();
let full = true;

subscribeAny((f) => { if (INDEXED.has(ext(f))) dirty.add(f); });
// New or changed diagram types change how blocks are read → reindex everything
let warm = false;
if (typeof window !== 'undefined') window.addEventListener('sd-plugins-changed', () => { full = true; if (warm) warmUp(); });

/** Syncs the file list: removes files that are gone, marks new and changed ones for indexing. */
function sweep() {
  if (full) {
    index = new SearchIndex([], OPTIONS);
    full = false;
    filesRef = null;
  }
  if (filesRef === state.files) return;
  // file list changed (create, rename, delete): sync
  known = new Set(state.files.filter((f) => f.type === 'file' && INDEXED.has(ext(f.path))).map((f) => f.path));
  for (const p of [...index.paths()]) if (!known.has(p)) index.remove(p);
  for (const p of known) if (index.textOf(p) !== getCached(p)) dirty.add(p);
  filesRef = state.files;
}

/** Indexes marked files (at most `max`). Returns whether any are left. */
function drain(max = Infinity): boolean {
  let n = 0;
  for (const p of dirty) {
    if (n >= max) return true;
    const t = getCached(p);
    if (t === undefined) continue;   // not loaded yet
    dirty.delete(p);
    if (known.has(p)) index.set(p, t);
    else index.remove(p);
    n++;
  }
  return false;
}

/** Current index; updates changed files. */
export function liveIndex(): SearchIndex {
  sweep();
  drain();
  return index;
}

/**
 * Builds the index in the background (after all texts are loaded), in small portions so that the UI
 * does not hang. That way the first search with Ctrl+K is available at once.
 */
let warmTimer = 0;
export function warmUp() {
  warm = true;
  clearTimeout(warmTimer);
  const step = () => { sweep(); if (drain(40)) warmTimer = window.setTimeout(step, 0); };
  warmTimer = window.setTimeout(step, 50);
}
