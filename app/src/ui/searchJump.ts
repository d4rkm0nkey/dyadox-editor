// From a search hit to the match: open the page, jump to the line, highlight the matches.
// Diagram hits open the graph editor of the block and highlight the element found.
// Also the state of the side panel "Find & Replace".
import { nextTick, reactive } from 'vue';
import { openFile, pushPlugin } from './nav';
import { ext } from '../core/paths';
import { findRanges, type FindOptions, type Hit, type HighlightSpec } from '../core/search';
import { setHighlight, setPendingJump, setPendingNode, type RangeFinder, type NodeTarget } from '../editors/searchMarks';

export function specFinder(spec: HighlightSpec): RangeFinder {
  return (text, offset) => findRanges(text, spec, offset);
}

export function regexFinder(re: RegExp): RangeFinder {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  return (text, offset) => {
    const out: [number, number][] = [];
    g.lastIndex = 0;
    for (let m = g.exec(text); m; m = g.exec(text)) {
      if (m[0] === '') { g.lastIndex++; continue; }
      out.push([offset + m.index, offset + m.index + m[0].length]);
    }
    return out;
  };
}

/** Opens a file and jumps to line `line`; matches of `find` stay highlighted until Esc is pressed. */
export async function openAt(file: string, line: number, find: RangeFinder | null) {
  if (ext(file) === '.md') {
    if (find) setHighlight(file, find);
    setPendingJump(file, line);
  }
  await openFile(file);
}

/** Opens a hit of the full-text search. */
export async function openHit(hit: Hit, find: RangeFinder) {
  const file = hit.path;
  const line = hit.match?.line ?? hit.line;
  const el = hit.element;
  if (hit.block && el) {
    const target: NodeTarget = el.kind === 'edge' ? { kind: 'edge', line: el.line } : { kind: el.kind, id: el.id };
    await openAt(file, line, find);
    await nextTick();
    await nextTick();
    // Esc from the diagram leads back to the same place on the page
    if (ext(file) === '.md') setPendingJump(file, line);
    setPendingNode(file, hit.block.start, target);
    await pushPlugin(file, hit.block.start);
    return;
  }
  await openAt(file, line, find);
}

// ---------------------------------------------------------------------------------------------
// Side panel "Find & Replace"

/** `options`: handed over with this opening only (find in the page), otherwise the panel keeps its own. */
export const replacePanel = reactive({ open: false, find: '', options: null as FindOptions | null, seq: 0 });

export function openReplacePanel(find = '', options: FindOptions | null = null) {
  replacePanel.open = true;
  if (find) replacePanel.find = find;
  replacePanel.options = options;
  replacePanel.seq++;   // focus into the search field, even if already open
}

export function closeReplacePanel() {
  replacePanel.open = false;
}
