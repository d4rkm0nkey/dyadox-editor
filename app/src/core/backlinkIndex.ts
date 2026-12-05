// Backlinks ("Linked from"): which pages point to a page, with the heading under which the link
// stands. Purely functional (app: core/backlinks.ts, static build: renderMode.ts). Concept: docs/23-entscheidungen.md.
import { linksIn, headingAt } from './linkCheck';
import { ext } from './paths';
import { pageTitle } from './printDoc';
import { isTemplateFile } from './templates';
import { compareText } from './i18n/docLang';

export interface Backlink {
  /** Page with the link */
  from: string;
  /** Title of that page */
  title: string;
  /** Heading above the link (empty: before the first heading) */
  heading: string;
  /** Key in the front matter if the link stands there (e.g. supersedes) */
  key?: string;
}

/** Index target → backlinks, only once per source page and section. Templates do not count. */
export function buildBacklinks(texts: Iterable<[string, string]>): Map<string, Backlink[]> {
  const out = new Map<string, Backlink[]>();
  for (const [file, text] of texts) {
    if (ext(file) !== '.md' || isTemplateFile(file)) continue;
    const seen = new Set<string>();
    const title = pageTitle(file, text);
    for (const l of linksIn(file, text)) {
      if (l.target === file || ext(l.target) !== '.md' || l.kind === 'code-file') continue;
      const heading = l.kind === 'frontmatter' ? '' : headingAt(text, l.start)?.text ?? '';
      const id = `${l.target}\n${l.key ?? ''}\n${heading}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (!out.has(l.target)) out.set(l.target, []);
      out.get(l.target)!.push({ from: file, title, heading, key: l.kind === 'frontmatter' ? l.key : undefined });
    }
  }
  for (const list of out.values()) list.sort((a, b) => compareText(a.from, b.from) || compareText(a.heading, b.heading));
  return out;
}

/** Pages that supersede `file` with `supersedes:`. */
export function supersededBy(index: Map<string, Backlink[]>, file: string): Backlink[] {
  return (index.get(file) ?? []).filter((b) => b.key === 'supersedes');
}

/** Number of distinct pages that point to `file`. */
export function countPages(list: Backlink[] | undefined): number {
  return new Set((list ?? []).map((b) => b.from)).size;
}
