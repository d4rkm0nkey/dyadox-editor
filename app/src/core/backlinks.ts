// Backlinks in the app: index over all loaded pages, computed once per text state (state.version).
import { isPage } from './paths';
import { state, getCached } from './store';
import { buildBacklinks, countPages, type Backlink } from './backlinkIndex';

let version = -1;
let index = new Map<string, Backlink[]>();

function current(): Map<string, Backlink[]> {
  if (state.version !== version) {
    version = state.version;
    const texts: [string, string][] = [];
    for (const f of state.files) {
      if (f.type !== 'file' || !isPage(f.path)) continue;
      const t = getCached(f.path);
      if (t !== undefined) texts.push([f.path, t]);
    }
    index = buildBacklinks(texts);
  }
  return index;
}

/** Backlinks to a page. Reactive via state.version. */
export function backlinksOf(file: string): Backlink[] {
  return current().get(file) ?? [];
}

/** Number of pages that link to `file`. */
export function backlinkCount(file: string): number {
  return countPages(current().get(file));
}

/** The whole index (properties bar: "superseded by"). */
export function backlinkIndex(): Map<string, Backlink[]> {
  return current();
}
