// What is at a position in the page text that one can "enter" (Ctrl+Enter)?
//   embedded component  <c4-context> … </c4-context>   → its editor
//   Mermaid block       ```mermaid … ```                → its editor
//   embedded view       ![Title](page/file.viz)         → the view
//   link                [Text](target.md)               → the target
import { segment } from '../core/scan';
import { resolveLink, ext } from '../core/paths';
import { findFences } from '../core/codeInfo';
import { isMermaidFence } from '../core/mermaidBlocks';

export type EnterTarget =
  | { kind: 'plugin'; start: number }
  | { kind: 'mermaid'; start: number }
  | { kind: 'viz'; file: string }
  | { kind: 'link'; href: string };

/** Line with a .viz embed (alone on the line). Also used by the live preview. */
export const VIZ_LINE = /^\s*!\[[^\]]*\]\(\s*<?([^)\s>]+\.viz)>?(?:\s+"[^"]*")?\s*\)\s*$/;

const LINK = /!?\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;

export function targetAt(text: string, pos: number, file: string, isPluginTag: (name: string) => boolean): EnterTarget | null {
  for (const s of segment(text, isPluginTag)) {
    if (pos < s.start || pos > s.end) continue;
    if (s.kind === 'plugin') return { kind: 'plugin', start: s.tag.outerStart };
    const fence = s.kind === 'md' ? findFences(text.slice(s.start, s.end), s.start).find((f) => pos >= f.from && pos <= f.to) : undefined;
    if (fence && isMermaidFence(text, fence)) return { kind: 'mermaid', start: fence.from };
  }
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const nl = text.indexOf('\n', pos);
  const line = text.slice(lineStart, nl < 0 ? text.length : nl);
  const col = pos - lineStart;

  const viz = VIZ_LINE.exec(line);
  if (viz) {
    const target = resolveLink(file, viz[1]);
    if (target && ext(target) === '.viz') return { kind: 'viz', file: target };
  }
  for (const m of line.matchAll(LINK)) {
    const from = m.index!, to = from + m[0].length;
    if (col >= from && col <= to) return { kind: 'link', href: m[2] };
  }
  return null;
}
