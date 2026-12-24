// Print and PDF (docs/20-wiki-luecken.md, section 4): pure functions without DOM and store, so that they
// can be tested one by one. Assembling and printing is in ui/print.ts.
//
// A document made of several pages needs unique anchors: every page gets an anchor from its
// path ("page-retoure-gutschrift"), its headings get the page anchor as a prefix
// ("page-retoure-gutschrift--ablauf"). Links between included pages then point to these anchors
// and are clickable in the PDF; links to other pages remain as text with the path.
import { withoutPageExt } from './paths';
import { readFrontmatter, asText } from './frontmatter';

/** Entry in the page tree, as far as printing needs it (subset of TreeNode from core/tree.ts). */
export interface PrintTreeNode {
  name: string;
  kind: string;          // 'page' | 'folder' | 'viz' | 'file'
  file?: string;
  children: PrintTreeNode[];
}

/** A section of the print document: a page (with file) or a folder without a page (title only). */
export interface PrintEntry {
  title: string;
  file?: string;
  /** Depth below the starting point (0 = the selected page itself) */
  depth: number;
}

/**
 * Pages of a subtree in tree order (as in the file tree): first the page, then its subpages
 * in order, each with their subpages. Folders without a page appear as intermediate titles, but only
 * if there are pages below them. Views and files are not included.
 */
export function subtreePages(node: PrintTreeNode, withChildren = true): PrintEntry[] {
  if (!withChildren) return node.kind === 'page' && node.file ? [{ title: node.name, file: node.file, depth: 0 }] : [];
  const out: PrintEntry[] = [];
  /** true if a page lies below `n` (or `n` itself is one) */
  const visit = (n: PrintTreeNode, depth: number): boolean => {
    if (n.kind !== 'page' && n.kind !== 'folder') return false;
    const at = out.length;
    out.push({ title: n.name, file: n.kind === 'page' ? n.file : undefined, depth });
    let any = n.kind === 'page' && !!n.file;
    for (const c of n.children) if (visit(c, depth + 1)) any = true;
    if (!any) out.splice(at);
    return any;
  };
  visit(node, 0);
  return out;
}

/** Does the entry have subpages (for the choice "only this page / with subpages")? */
export function hasSubpages(node: PrintTreeNode): boolean {
  return subtreePages(node, true).length > 1;
}

// ---------------------------------------------------------------------------------------------
// Text of the page

const FRONTMATTER = /^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/;

/** Front matter (`order: […]` etc.) does not belong in the print. */
export function stripFrontmatter(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(FRONTMATTER, '');
}

/** Title of a page: `title:` in the front matter, else the H1 at the very start (without Markdown characters), else the file name. */
export function pageTitle(path: string, text: string): string {
  const own = asText(readFrontmatter(text).data.title).trim();
  if (own) return own;
  const body = stripFrontmatter(text).replace(/^\s*(<!--[\s\S]*?-->\s*)*/, '');
  const m = /^#[ \t]+(.+?)[ \t#]*(?:\n|$)/.exec(body);
  if (m) return m[1].replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_~]/g, '').trim();
  const base = path.slice(path.lastIndexOf('/') + 1);
  return withoutPageExt(base);
}

// ---------------------------------------------------------------------------------------------
// Anchors

/** Anchor part from a path: lower case, umlauts stay, everything else becomes "-". */
export function pathSlug(path: string): string {
  return withoutPageExt(path).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'start';
}

/** Unique anchor per page; equal parts (e.g. "A b.md" and "A-b.md") get -2, -3 … */
export function pageAnchors(paths: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const p of paths) {
    const base = `page-${pathSlug(p)}`;
    let a = base;
    for (let n = 2; used.has(a); n++) a = `${base}-${n}`;
    used.add(a);
    out.set(p, a);
  }
  return out;
}

/** Anchor of a heading (id from render.ts) in the whole document. */
export function headingAnchor(pageAnchor: string, id: string): string {
  return `${pageAnchor}--${id}`;
}

export type Xref =
  | { kind: 'jump'; href: string }
  | { kind: 'text'; path: string };

/**
 * Where does a link point in print? To an included page (with section, if it exists) it becomes a
 * jump within the document, otherwise only the text with the path remains.
 * `pages`: included pages → page anchor and existing heading ids.
 */
export function resolveXref(target: string, anchor: string | undefined, pages: Map<string, { anchor: string; ids: Set<string> }>): Xref {
  const p = pages.get(target);
  if (!p) return { kind: 'text', path: anchor ? `${target}#${anchor}` : target };
  if (anchor && p.ids.has(anchor)) return { kind: 'jump', href: `#${headingAnchor(p.anchor, anchor)}` };
  return { kind: 'jump', href: `#${p.anchor}` };
}

/** Anchor from a link target ("Page.md#section" → "section"), decoded. */
export function anchorOfHref(href: string): string | undefined {
  const i = href.indexOf('#');
  if (i < 0 || i === href.length - 1) return undefined;
  const a = href.slice(i + 1);
  try { return decodeURIComponent(a); } catch { return a; }
}

// ---------------------------------------------------------------------------------------------
// Headings

/**
 * Levels of the headings of a page below its page title (H1): the highest level becomes H2, the
 * others move down accordingly (at most H6). Pages that already start with H2 stay unchanged.
 */
export function shiftLevels(levels: number[]): number[] {
  if (!levels.length) return [];
  const shift = Math.max(0, 2 - Math.min(...levels));
  return levels.map((l) => Math.min(6, l + shift));
}

/** Removes dark variants (`@media (prefers-color-scheme: dark) { … }`) from CSS: print is light. */
export function stripDarkMedia(css: string): string {
  let out = '';
  let i = 0;
  const re = /@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    out += css.slice(i, m.index);
    let depth = 1;
    let j = m.index + m[0].length;
    while (j < css.length && depth) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    i = j;
    re.lastIndex = j;
  }
  return out + css.slice(i);
}

// ---------------------------------------------------------------------------------------------
// Page numbers for the table of contents

/** A block in the flow of a page, measured at print width (pixels from the start of the section). */
export interface FlowBlock {
  top: number;
  bottom: number;
  /** must not be split across a page break (diagram, image) */
  avoid?: boolean;
  /** own page(s) in landscape */
  landscape?: boolean;
  /** Heading: stays with what follows */
  keepWithNext?: boolean;
}

/**
 * How many printed sheets does a section need? This mimics what the browser does when printing:
 * blocks flow across pages, unsplittable blocks move to the next page if they fit there,
 * landscape blocks get their own pages. An estimate (orphan lines etc. are missing) that
 * is good enough for the table of contents; when in doubt the entry still jumps to the right place.
 */
export function countSheets(blocks: FlowBlock[], pageH: number, landscapeH: number): number {
  let sheets = 1;
  let used = 0;          // height used on the current sheet
  let empty = true;      // current sheet still empty?
  let lastBottom = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const h = Math.max(0, b.bottom - b.top);
    if (b.landscape) {
      if (!empty) sheets++;
      sheets += Math.max(1, Math.ceil(h / landscapeH)) - 1;
      // afterwards it continues on a new portrait sheet (only if something follows)
      if (i < blocks.length - 1) sheets++;
      used = 0;
      empty = true;
      lastBottom = b.bottom;
      continue;
    }
    let top = empty ? 0 : used + Math.max(0, b.top - lastBottom);
    const next = blocks[i + 1];
    const need = b.keepWithNext && next && !next.landscape ? h + Math.min(48, next.bottom - next.top) : h;
    if ((b.avoid || b.keepWithNext) && !empty && top + need > pageH && need <= pageH) {
      sheets++;
      top = 0;
    }
    let end = top + h;
    while (end > pageH) {
      sheets++;
      end -= pageH;
    }
    used = end;
    empty = false;
    lastBottom = b.bottom;
  }
  return sheets;
}

/** First paragraph after the heading, as a short text (for llms.txt and the previews of recently opened pages). */
export function summaryOf(text: string): string {
  const body = stripFrontmatter(text).replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '');
  for (const para of body.split(/\n\s*\n/)) {
    // only the text lines up to the first tag, image, list item …
    const kept: string[] = [];
    for (const line of para.trim().split('\n')) {
      if (/^\s*(#|<|!\[|\||>|[-*+] |\d+\. |---)/.test(line)) break;
      kept.push(line);
    }
    const t = kept.join(' ').trim();
    if (!t) continue;
    const plain = t.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_~]/g, '').replace(/\s+/g, ' ').trim();
    return plain.length > 200 ? `${plain.slice(0, 197).replace(/\s+\S*$/, '')} …` : plain;
  }
  return '';
}
