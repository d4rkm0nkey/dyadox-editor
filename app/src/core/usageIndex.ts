// Usages of all diagram types across the loaded pages and views. Recomputed on every
// text change (state.version), but only once per state.
import { state, getCached } from './store';
import { ext } from './paths';
import { pluginFor } from './registry';
import { findUsages, type Usage } from './usages';
import { compareText } from './i18n/docLang';

let cacheVersion = -1;
const cache = new Map<string, Usage[]>();

/** Names under which a type can stand in the text (<erd> and <sd-erd>). */
function tagNames(name: string): string[] {
  const def = pluginFor(name);
  return [...new Set([name, def?.alias, def?.name].filter((x): x is string => !!x))];
}

/** All usages of a type, sorted by file and line. Reactive via state.version. */
export function usagesOf(name: string): Usage[] {
  const v = state.version;
  if (v !== cacheVersion) { cache.clear(); cacheVersion = v; }
  const hit = cache.get(name);
  if (hit) return hit;
  const names = tagNames(name);
  const out: Usage[] = [];
  for (const f of state.files) {
    if (f.type !== 'file' || (ext(f.path) !== '.md' && ext(f.path) !== '.viz')) continue;
    const text = getCached(f.path);
    if (text) out.push(...findUsages(f.path, text, names));
  }
  out.sort((a, b) => compareText(a.file, b.file) || a.start - b.start);
  cache.set(name, out);
  return out;
}
