// PDF / Print (docs/20-wiki-luecken.md, section 4).
//
// Flow:
// 1. The pages (one or a subtree) are rendered as in reading mode, into an invisible area
//    of the app with print width. Only here do the diagram elements exist (custom elements of the app).
// 2. Wait until everything is drawn (core/ready.ts: ELK layout, embeds, <code-file>, images).
// 3. Rebuild for print: page title as H1 and the headings below it shifted down, anchors unique across
//    all pages, links to included pages as jumps within the document, otherwise text with path. Shrink wide
//    diagrams, very wide ones go on their own page in landscape format.
// 4. Output the drawn tree as standalone HTML: shadow roots as declarative shadow DOM
//    with their styles. Diagrams stay SVG, i.e. vectors in the PDF. Controls are dropped, PDF embeds
//    become a card.
// 5. Load it in a hidden iframe with a print stylesheet (always light, @page with header and footer),
//    measure page numbers for the table of contents in advance and call print(). Chrome offers
//    "Save as PDF" there.
//
// Languages: controls and notices follow the UI language (t()). The printed document itself (lang attribute,
// date, page numbers, cover, table of contents) follows the document language (docLang()).
import { themeCss as folderTheme } from '../core/external';
import { t, translate } from '../core/i18n';
import { docLang, formatDate } from '../core/i18n/docLang';
import { propertiesHtml, statusBandHtml } from '../core/properties';
import { supersededBy } from '../core/backlinkIndex';
import { backlinkIndex } from '../core/backlinks';
import { state, getText, getCached, hasFile } from '../core/store';
import { buildTree, type TreeNode } from '../core/tree';
import { mount, docSheet, openAllDetails } from '../core/render';
import { whenRendered, type RenderReport } from '../core/ready';
import { findFences, parseInfo } from '../core/codeInfo';
import { ensureLanguage, languageFor } from '../core/codeHighlight';
import { fileUrl } from '../core/mediaRender';
import { basename, stem } from '../core/paths';
import { isStart, START_FILE, START_TITLE } from '../core/start';
import { contentBox } from './exportImage';
import { openPicker, showNotice } from '../core/commands';
import { findNode } from './treeActions';
import {
  subtreePages, stripFrontmatter, pageTitle, pageAnchors, headingAnchor, resolveXref, shiftLevels, stripDarkMedia,
  countSheets, type PrintEntry, type PrintTreeNode, type FlowBlock,
} from '../core/printDoc';
import themeCss from '../theme/theme-default.css?inline';

// ---------------------------------------------------------------------------------------------
// Dimensions (A4, margins in mm; CSS calculates with 96 px per inch)

const MM = 96 / 25.4;
const MARGIN = { top: 20, side: 16, bottom: 18 };
const CONTENT_W = Math.floor((210 - 2 * MARGIN.side) * MM);
const CONTENT_H = Math.floor((297 - MARGIN.top - MARGIN.bottom) * MM);
const LANDSCAPE_W = Math.floor((297 - 2 * MARGIN.side) * MM);
const LANDSCAPE_H = Math.floor((210 - MARGIN.top - MARGIN.bottom) * MM);
/** Up to this excess width the diagram is shrunk, beyond it goes on a landscape page. */
const SHRINK_LIMIT = 1.4;

export interface PrintTarget {
  /** Page (X.md), or nothing for a folder without a page */
  file?: string;
  /** Folder (for folders without a page) */
  dir?: string;
  name: string;
}

export interface PrintResult {
  frame: HTMLIFrameElement;
  report: RenderReport;
  pages: number;
}

// ---------------------------------------------------------------------------------------------
// Which pages?

function treeNodeFor(t: PrintTarget): TreeNode | undefined {
  const tree = buildTree();
  if (t.file) return findNode(tree, t.file);
  const find = (ns: TreeNode[]): TreeNode | undefined => {
    for (const n of ns) {
      if (n.kind === 'folder' && n.dir === t.dir) return n;
      const hit = find(n.children);
      if (hit) return hit;
    }
    return undefined;
  };
  return find(tree);
}

/** Pages in tree order. README.md (start page) has the top level as subpages. */
export function entriesFor(t: PrintTarget, withChildren: boolean): PrintEntry[] {
  if (isStart(t.file)) {
    const out: PrintEntry[] = [{ title: START_TITLE, file: START_FILE, depth: 0 }];
    if (withChildren) for (const n of buildTree().filter((x) => !x.special)) out.push(...subtreePages(n as PrintTreeNode).map((e) => ({ ...e, depth: e.depth + 1 })));
    return out;
  }
  const node = treeNodeFor(t);
  if (!node) return t.file ? [{ title: stem(t.file), file: t.file, depth: 0 }] : [];
  return subtreePages(node as PrintTreeNode, withChildren);
}

/** Does the target have subpages? */
export function printHasSubpages(t: PrintTarget): boolean {
  return entriesFor(t, true).filter((e) => e.file).length > 1;
}

// ---------------------------------------------------------------------------------------------
// Styles

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Text for CSS `content: "…"` */
const cssStr = (t: string) => `"${t.replace(/[\\"]/g, '\\$&').replace(/[\n\r]+/g, ' ')}"`;

const sheetCache = new WeakMap<CSSStyleSheet, string>();
function sheetText(s: CSSStyleSheet): string {
  let t = sheetCache.get(s);
  if (t === undefined) {
    try { t = stripDarkMedia(Array.from(s.cssRules, (r) => r.cssText).join('\n')); } catch { t = ''; }
    sheetCache.set(s, t);
  }
  return t;
}

/** @font-face rules of the app (Barlow, JetBrains Mono) with absolute addresses, so the iframe can load them. */
function fontFaces(): string {
  const out: string[] = [];
  for (const s of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = s.cssRules; } catch { continue; }
    const base = s.href ?? location.href;
    for (const r of Array.from(rules)) {
      if (!(r instanceof CSSFontFaceRule)) continue;
      out.push(r.cssText.replace(/url\((["']?)([^"')]+)\1\)/g, (_m, _q, u: string) => {
        try { return `url("${new URL(u, base).href}")`; } catch { return `url("${u}")`; }
      }));
    }
  }
  return out.join('\n');
}

/** In every shadow root and in the document: drop controls, clip nothing, print colors. */
const PRINT_CHROME = `
:host { overflow: visible !important; max-height: none !important; }
button, .sd-edit-btn, .sd-connect, .sd-rubber, .cf-tools, [data-act] { display: none !important; }
pre, .cf pre.sd-code { max-height: none !important; overflow: visible !important; white-space: pre-wrap !important; overflow-wrap: anywhere; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
/* Chrome would insert shadows as images in the PDF: omit them so everything stays vector */
* { box-shadow: none !important; text-shadow: none !important; }
.sd-print-note { position: absolute; top: 3px; right: 5px; font: 600 9px/1 var(--doc-font); color: var(--doc-muted); }
`;

/** Type area of the print document (also applies to the measuring in the iframe, hence not only @media print). */
function documentCss(sections: { page: string; title: string; path: string }[], header: { title: string; path: string }, date: string): string {
  const box = (s: string) => `font: 400 8pt "Barlow", system-ui, sans-serif; color: #6b7080; ${s}`;
  const margins = (title: string, path: string) => `
  @top-left { content: ${cssStr(title)}; ${box('text-align: left; vertical-align: bottom; padding-bottom: 3mm;')} }
  @top-right { content: ${cssStr(path)}; ${box('text-align: right; vertical-align: bottom; padding-bottom: 3mm;')} }`;
  const named = sections.map((s) => `
@page ${s.page} {${margins(s.title, s.path)} }
@page ${s.page}-wide { size: A4 landscape;${margins(s.title, s.path)} }`).join('');
  return `
@page {
  size: A4;
  margin: ${MARGIN.top}mm ${MARGIN.side}mm ${MARGIN.bottom}mm;${margins(header.title, header.path)}
  @bottom-left { content: ${cssStr(date)}; ${box('text-align: left; vertical-align: top; padding-top: 3mm;')} }
  @bottom-right { content: ${pageOfContent()}; ${box('text-align: right; vertical-align: top; padding-top: 3mm;')} }
}
@page wide { size: A4 landscape; }
@page cover { @top-left { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-right { content: none; } }
${named}
html, body { margin: 0; padding: 0; background: #fff; }
body { width: ${CONTENT_W}px; }
@media print { body { width: auto; } }
.sd-print-doc { color: var(--doc-text); font-family: var(--doc-font); font-size: 10.5pt; line-height: 1.55; }
.sd-print-doc > :first-child { margin-top: 0; }
.sd-print-page + .sd-print-page { break-before: page; }
.sd-print-page > .sd-print-body > :first-child { margin-top: 0; }
.sd-print-head { margin: 0 0 1.4em; }
.sd-print-head h1 { margin: 0; }
.sd-print-crumb { color: var(--doc-muted); font-size: .85em; margin-top: .3em; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
.sd-print-fig, img, svg, .sd-file-card, .sd-print-pdf { break-inside: avoid; }
.sd-print-fig { margin: .8em 0; }
.sd-print-fig > * { margin-top: 0; margin-bottom: 0; }
.sd-print-wide { break-before: page; break-after: page; }
tr, .sd-cl { break-inside: avoid; }
thead { display: table-header-group; }
table { max-width: 100%; }
/* Words stay whole: "anywhere" squeezes a short column to a few letters. Too wide tables are already shrunk (planFigures) */
td, th { overflow-wrap: break-word; }
.sd-img { cursor: default; max-height: ${CONTENT_H - 40}px; object-fit: contain; }
a { text-decoration: none; }
.sd-team > .sd-print-note { position: static; margin-left: 3px; vertical-align: super; }
.sd-print-notes { margin: .4em 0 1em; padding-left: 1.8em; font-size: .85em; color: var(--doc-muted); }
.sd-print-xref .sd-print-path { color: var(--doc-muted); font-size: .85em; }
/* Cover */
.sd-print-cover { page: cover; height: ${CONTENT_H - 4}px; display: flex; flex-direction: column; justify-content: center; break-after: page; }
.sd-print-cover .space { color: var(--doc-primary); font-weight: 600; letter-spacing: .02em; text-transform: uppercase; font-size: .85em; }
.sd-print-cover h1 { font-size: 2.6em; margin: .3em 0 .2em; }
.sd-print-cover .meta { color: var(--doc-muted); }
.sd-print-cover .meta div { margin: .15em 0; }
/* Table of contents */
.sd-print-toc { break-after: page; }
.sd-print-toc h2 { margin-top: 0; }
.sd-print-toc ol { list-style: none; margin: 0; padding: 0; }
.sd-print-toc li { margin: 0; }
.sd-print-toc a, .sd-print-toc .group { display: flex; align-items: baseline; gap: 6px; color: var(--doc-text); padding: 3px 0; }
.sd-print-toc .d0 { font-weight: 650; }
.sd-print-toc .group { color: var(--doc-muted); font-style: italic; }
.sd-print-toc .dots { flex: 1; border-bottom: 1px dotted var(--doc-border); transform: translateY(-4px); min-width: 20px; }
.sd-print-toc .n { min-width: 2.5ch; text-align: right; color: var(--doc-muted); font-variant-numeric: tabular-nums; }
${PRINT_CHROME}
`;
}

// ---------------------------------------------------------------------------------------------
// Render and rebuild for print

interface Section { entry: PrintEntry; el: HTMLElement; body: HTMLElement; anchor: string; page: string; title: string }

/** Preload languages for highlighting: rendering is synchronous, without a parser only monochrome. */
async function preloadLanguages(texts: string[]) {
  const descs = new Set<ReturnType<typeof languageFor>>();
  for (const t of texts) for (const f of findFences(t)) descs.add(languageFor(parseInfo(f.info)));
  await Promise.all([...descs].map((d) => ensureLanguage(d)));
}

const HEADING = /^H[1-6]$/;

/** Shift headings below the page title (the page's H1 becomes H2 etc.). */
function shiftHeadings(body: HTMLElement) {
  const hs = Array.from(body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'));
  const next = shiftLevels(hs.map((h) => Number(h.tagName[1])));
  hs.forEach((h, i) => {
    if (Number(h.tagName[1]) === next[i]) return;
    const n = document.createElement(`h${next[i]}`);
    for (const a of Array.from(h.attributes)) n.setAttribute(a.name, a.value);
    n.append(...Array.from(h.childNodes));
    h.replaceWith(n);
  });
}

/** All links, also in shadow roots (parts of diagrams, cards …). */
function deepLinks(root: ParentNode): HTMLAnchorElement[] {
  const out: HTMLAnchorElement[] = [];
  const visit = (r: ParentNode) => {
    for (const el of Array.from(r.querySelectorAll('*'))) {
      if (el instanceof HTMLAnchorElement) out.push(el);
      if (el.shadowRoot) visit(el.shadowRoot);
    }
  };
  visit(root);
  return out;
}

function rewriteLinks(sec: Section, pages: Map<string, { anchor: string; ids: Set<string> }>) {
  const filesPrefix = fileUrl('');
  for (const a of deepLinks(sec.el)) {
    const href = a.getAttribute('href') ?? '';
    const target = a.getAttribute('data-sd-link');
    let xref: ReturnType<typeof resolveXref> | null = null;
    if (target) xref = resolveXref(target, a.getAttribute('data-sd-anchor') ?? undefined, pages);
    else if (href.startsWith('#') && !href.startsWith('#/') && href.length > 1) {
      let anchor = href.slice(1);
      try { anchor = decodeURIComponent(anchor); } catch { /* stays */ }
      xref = sec.entry.file ? resolveXref(sec.entry.file, anchor, pages) : null;
    } else if (href.startsWith(filesPrefix)) {
      let p = href.slice(filesPrefix.length);
      try { p = decodeURI(p); } catch { /* stays */ }
      xref = { kind: 'text', path: p };
    }
    a.removeAttribute('target');
    a.removeAttribute('data-sd-link');
    a.removeAttribute('data-sd-anchor');
    if (!xref) continue;
    if (xref.kind === 'jump') {
      a.setAttribute('href', xref.href);
      a.classList.remove('sd-broken');
      a.removeAttribute('title');
      continue;
    }
    // Target is not in the document: text with path (a clickable one would only be a dead reference)
    const span = document.createElement('span');
    span.className = 'sd-print-xref';
    span.append(...Array.from(a.childNodes));
    const label = span.textContent?.trim() ?? '';
    // A linked diagram element has its target in the notes under the diagram (noteLinks)
    if (label !== xref.path && !a.classList.contains('sd-link')) {
      const p = document.createElement('span');
      p.className = 'sd-print-path';
      p.textContent = ` (${xref.path})`;
      span.append(p);
    }
    a.replaceWith(span);
  }
}

/**
 * Linked diagram elements and groups: a number at the element, and under the diagram the numbered list of
 * what hovering shows (page and section title, path, address), as D2 does in its image export.
 */
function noteLinks(body: HTMLElement) {
  const all = Array.from(body.querySelectorAll<HTMLElement>('sd-viz, [data-sd-file]'));
  for (const el of all.filter((el) => !all.some((o) => o !== el && o.contains(el)))) {
    const links = deepLinks(el.shadowRoot ?? el).filter((a) => a.classList.contains('sd-link') && a.title);
    if (!links.length) continue;
    const ol = document.createElement('ol');
    ol.className = 'sd-print-notes';
    // the same page several times (the team of several elements): one number
    const targets = [...new Set(links.map((a) => a.title))];
    links.forEach((a, i) => {
      const no = targets.indexOf(a.title) + 1;
      const mark = document.createElement('span');
      mark.className = 'sd-print-note';
      mark.textContent = String(no);
      (a.closest('.sd-team, .sd-node, .sd-group') ?? a).append(mark);
      if (links.findIndex((b) => b.title === a.title) !== i) return;
      const target = a.getAttribute('data-sd-link');
      const li = document.createElement('li');
      li.textContent = target && !a.title.includes(target) ? `${a.title} (${target})` : a.title;
      ol.append(li);
    });
    // An embed (![…](x.viz)) stands in a paragraph, which cannot hold a list
    (el.parentElement?.localName === 'p' ? el.parentElement : el).after(ol);
  }
}

interface FigureCase { zoom: number; landscape: boolean; page: string }

/** Width and height a diagram actually draws (including what sticks out over the edge). */
function naturalSize(el: HTMLElement): { w: number; h: number } {
  if (el instanceof HTMLTableElement) return { w: el.scrollWidth, h: el.offsetHeight };
  const b = contentBox(el, 1);
  const w = Math.max(el.scrollWidth, b.x1 - Math.min(0, b.x0));
  const h = Math.max(el.offsetHeight, b.y1 - Math.min(0, b.y0));
  return { w: Math.ceil(w), h: Math.ceil(h) };
}

/**
 * Diagrams and tables that do not fit on the page: shrink up to 40 % too wide, wider ones go on their own
 * landscape page (shrunk there as well if needed). Too tall ones are brought to page height.
 */
function planFigures(sec: Section, out: Map<Element, FigureCase>) {
  const all = Array.from(sec.body.querySelectorAll<HTMLElement>('sd-viz, [data-sd-file], table'));
  const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  for (const el of top) {
    const { w, h } = naturalSize(el);
    if (!w || !h) continue;
    let zoom = 1;
    let landscape = false;
    if (w > CONTENT_W + 1) {
      if (w <= CONTENT_W * SHRINK_LIMIT) zoom = CONTENT_W / w;
      else { landscape = true; zoom = Math.min(1, LANDSCAPE_W / w); }
    }
    const maxH = landscape ? LANDSCAPE_H : CONTENT_H;
    if (!(el instanceof HTMLTableElement) && h * zoom > maxH) zoom = maxH / h;
    // Paragraph that consists only of the embed (![…](x.viz)): the paragraph becomes the wrapper
    const p = el.parentElement;
    const block = p && p.tagName === 'P' && p.parentElement && Array.from(p.childNodes).every((n) => n === el || (n.nodeType === Node.TEXT_NODE && !n.textContent?.trim())) ? p : el;
    if (el instanceof HTMLTableElement && zoom === 1) continue;
    if (el instanceof HTMLTableElement && landscape && w > LANDSCAPE_W * 1.6) { landscape = false; zoom = CONTENT_W / w; }
    out.set(block, { zoom: Math.round(zoom * 1000) / 1000, landscape, page: sec.page });
  }
}

// ---------------------------------------------------------------------------------------------
// Output as standalone HTML (shadow roots as declarative shadow DOM)

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const SVG_NS = 'http://www.w3.org/2000/svg';
const escText = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const escAttr = (t: string) => t.replace(/[&"]/g, (c) => (c === '&' ? '&amp;' : '&quot;'));

function attrs(el: Element, skip: (name: string) => boolean = () => false): string {
  let s = '';
  for (const a of Array.from(el.attributes)) if (!skip(a.name)) s += ` ${a.name}="${escAttr(a.value)}"`;
  return s;
}

/** PDF embed as a card: in print an iframe shows nothing. */
function pdfCard(el: Element): string {
  const name = el.querySelector('.sd-pdf-name')?.textContent ?? 'PDF';
  const src = el.querySelector('iframe')?.getAttribute('src') ?? '';
  let path = src.replace(/^.*?\/files\//, '');
  try { path = decodeURI(path); } catch { /* stays */ }
  return `<div class="sd-file-card sd-print-pdf"><span class="sd-file-ext">PDF</span><span class="sd-file-info">`
    + `<span class="sd-file-name">${escText(name)}</span><span class="sd-file-meta">${escText(path)} · ${escText(translate(docLang(), 'tools.printDocPdfNote'))}</span></span></div>`;
}

/** Video and audio cannot be printed: card with name and path. */
function playerCard(el: Element): string {
  const video = el.localName === 'video';
  const name = el.getAttribute('aria-label') || (video ? 'Video' : 'Audio');
  let path = (el.getAttribute('src') ?? '').replace(/^.*?\/files\//, '');
  try { path = decodeURI(path); } catch { /* stays */ }
  return `<div class="sd-file-card sd-print-pdf"><span class="sd-file-ext">${video ? 'VIDEO' : 'AUDIO'}</span><span class="sd-file-info">`
    + `<span class="sd-file-name">${escText(name)}</span><span class="sd-file-meta">${escText(path)} · ${escText(translate(docLang(), 'tools.printDocMediaNote'))}</span></span></div>`;
}

function serialize(node: Node, figs: Map<Element, FigureCase>): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const p = node.parentNode as Element | null;
    return p && (p.localName === 'style') ? (node.textContent ?? '') : escText(node.textContent ?? '');
  }
  if (!(node instanceof Element)) {
    if (node instanceof ShadowRoot || node instanceof DocumentFragment) return Array.from(node.childNodes, (c) => serialize(c, figs)).join('');
    return '';
  }
  const el = node;
  const tag = el.localName;
  if (tag === 'script' || tag === 'template' || tag === 'iframe' || tag === 'noscript') return '';
  if (el.classList.contains('sd-pdf')) return pdfCard(el);
  if (tag === 'video' || tag === 'audio') return playerCard(el);
  if (el instanceof HTMLCanvasElement) {
    try { return `<img src="${el.toDataURL()}" style="width:${el.clientWidth}px;height:${el.clientHeight}px">`; } catch { return ''; }
  }
  const fig = figs.get(el);
  let inner = '';
  if (el.shadowRoot) {
    const css = (el.shadowRoot.adoptedStyleSheets ?? []).map(sheetText).join('\n');
    inner += `<template shadowrootmode="open" shadowrootserializable><style>${css}\n${PRINT_CHROME}</style>${serialize(el.shadowRoot, figs)}</template>`;
  }
  inner += Array.from(el.childNodes, (c) => serialize(c, figs)).join('');
  const isSvg = el.namespaceURI === SVG_NS;
  let out: string;
  if (fig && tag === 'p') out = inner;  // the paragraph becomes the wrapper
  else if (!isSvg && VOID.has(tag)) out = `<${tag}${attrs(el, (n) => n === 'loading')}>`;
  else out = `<${tag}${attrs(el)}>${inner}</${tag}>`;
  if (!fig) return out;
  const style = fig.zoom !== 1 ? ` style="zoom:${fig.zoom}"` : '';
  const page = fig.landscape ? ` data-page="${fig.page}-wide"` : '';
  return `<div class="sd-print-fig${fig.landscape ? ' sd-print-wide' : ''}"${style}${page}>${out}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Page numbers for the table of contents (measured in advance; Chrome cannot do target-counter())

function flowBlocks(container: Element, origin: number): FlowBlock[] {
  const out: FlowBlock[] = [];
  const add = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (!r.height) return;
    const cls = el.classList;
    if (cls.contains('sd-print-head') || cls.contains('sd-print-body')) { Array.from(el.children).forEach(add); return; }
    out.push({
      top: r.top - origin, bottom: r.bottom - origin,
      avoid: cls.contains('sd-print-fig') || el.localName === 'img' || cls.contains('sd-file-card'),
      landscape: cls.contains('sd-print-wide'),
      keepWithNext: HEADING.test(el.tagName),
    });
  };
  Array.from(container.children).forEach(add);
  return out;
}

/** Enters the page numbers into the table of contents; returns the estimated total. */
function numberToc(doc: Document): number {
  const cover = doc.querySelector('.sd-print-cover') ? 1 : 0;
  const toc = doc.querySelector('.sd-print-toc');
  let page = 1 + cover;
  if (toc) {
    const o = toc.getBoundingClientRect().top;
    page += countSheets(Array.from(toc.querySelectorAll('h2, li')).map((li) => {
      const r = li.getBoundingClientRect();
      return { top: r.top - o, bottom: r.bottom - o };
    }), CONTENT_H, LANDSCAPE_H);
  }
  for (const sec of Array.from(doc.querySelectorAll<HTMLElement>('.sd-print-page'))) {
    for (const n of Array.from(doc.querySelectorAll(`.sd-print-toc [data-toc="${sec.id}"]`))) n.textContent = String(page);
    page += countSheets(flowBlocks(sec, sec.getBoundingClientRect().top), CONTENT_H, LANDSCAPE_H);
  }
  return page - 1;
}

// ---------------------------------------------------------------------------------------------
// Assembling

const dateText = () => formatDate(new Date(), { day: '2-digit', month: '2-digit', year: 'numeric' });
/** Text in the printed document: in the document language, not the UI language. */
const docText = (key: Parameters<typeof t>[0], params?: Parameters<typeof t>[1]) => translate(docLang(), key, params);

/** CSS `content` for "Page {page} of {pages}" in the document language, with the page counters in place of the placeholders. */
function pageOfContent(): string {
  return docText('tools.printDocPageOf').split(/(\{pages?\})/).filter(Boolean)
    .map((part) => (part === '{page}' ? 'counter(page)' : part === '{pages}' ? 'counter(pages)' : cssStr(part))).join(' ');
}

let lastFrame: HTMLIFrameElement | null = null;

/**
 * Builds the print view in the hidden iframe and waits until it is completely drawn (without printing).
 * With `withChildren` all subpages are added, with a cover and a table of contents.
 */
export async function preparePrint(target: PrintTarget, withChildren: boolean): Promise<PrintResult> {
  const entries = entriesFor(target, withChildren);
  const pagesOnly = entries.filter((e) => e.file);
  if (!pagesOnly.length) throw new Error(t('tools.printNoPage'));
  const multi = withChildren && pagesOnly.length > 1;
  const texts = new Map<string, string>();
  // Properties bar (status, date …) from the front matter before the content of every page
  const index = backlinkIndex();
  const titleOf = (p: string) => { const t = getCached(p); return t === undefined ? undefined : pageTitle(p, t); };
  await Promise.all(pagesOnly.map(async (e) => {
    const full = await getText(e.file!);
    const opts = { titleOf, supersededBy: supersededBy(index, e.file!) };
    const props = statusBandHtml(e.file!, full, opts) + propertiesHtml(e.file!, full, opts);
    texts.set(e.file!, (props ? props + '\n\n' : '') + stripFrontmatter(full));
  }));
  await preloadLanguages([...texts.values()]);
  const anchors = pageAnchors(pagesOnly.map((e) => e.file!));

  // 1. Render with print width, invisible in the app
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${CONTENT_W}px;pointer-events:none;`;
  document.body.appendChild(host);
  const sr = host.attachShadow({ mode: 'open' });
  const layout = new CSSStyleSheet();
  layout.replaceSync(`:host { display: block; font-size: 10.5pt; line-height: 1.55; } ${PRINT_CHROME}`);
  sr.adoptedStyleSheets = [docSheet, layout];
  const sections: Section[] = [];
  try {
    pagesOnly.forEach((e, i) => {
      const el = document.createElement('section');
      el.className = 'sd-print-page';
      el.id = anchors.get(e.file!)!;
      const page = `s${i + 1}`;
      el.dataset.page = page;
      const body = document.createElement('div');
      body.className = 'sd-print-body';
      el.append(body);
      sr.append(el);
      mount(body, texts.get(e.file!)!, { file: e.file!, base: -1, depth: 0, editable: false });
      sections.push({ entry: e, el, body, anchor: el.id, page, title: pageTitle(e.file!, getCached(e.file!) ?? texts.get(e.file!)!) });
    });
    // Nothing can be expanded on paper: print collapsible sections open (also those in diagrams,
    // which only appear while drawing, hence once more after whenRendered)
    openAllDetails(sr);
    let report = await whenRendered(sr);
    if (openAllDetails(sr).length) report = await whenRendered(sr);

    // 2. Rebuild
    const pages = new Map<string, { anchor: string; ids: Set<string> }>();
    for (const sec of sections) {
      if (multi) {
        // Page title as H1; it replaces an H1 with the same text at the start of the page
        const first = sec.body.firstElementChild;
        if (first?.tagName === 'H1') first.remove();
        shiftHeadings(sec.body);
        const head = document.createElement('header');
        head.className = 'sd-print-head';
        const h1 = document.createElement('h1');
        h1.textContent = sec.title;
        const crumb = document.createElement('div');
        crumb.className = 'sd-print-crumb';
        crumb.textContent = sec.entry.file!;
        head.append(h1, crumb);
        sec.el.prepend(head);
      }
      // Anchors unique across all pages
      const ids = new Set<string>();
      for (const el of Array.from(sec.body.querySelectorAll<HTMLElement>('[id]'))) {
        ids.add(el.id);
        el.id = headingAnchor(sec.anchor, el.id);
      }
      pages.set(sec.entry.file!, { anchor: sec.anchor, ids });
    }
    for (const sec of sections) { noteLinks(sec.body); rewriteLinks(sec, pages); }
    const figs = new Map<Element, FigureCase>();
    for (const sec of sections) planFigures(sec, figs);

    // 3. Output
    const space = basename(state.root.replace(/[\\/]+$/, '')) || docText('tools.printDocSpace');
    const rootEntry = entries[0];
    const docTitle = multi ? (rootEntry.file ? pageTitle(rootEntry.file, texts.get(rootEntry.file) ?? '') : rootEntry.title) : sections[0].title;
    const docPath = rootEntry.file ?? `${target.dir ?? ''}/`;
    const date = dateText();
    let html = '';
    if (multi) {
      html += `<section class="sd-print-cover"><div class="space">${esc(space)}</div><h1>${esc(docTitle)}</h1><div class="meta">`
        + `<div>${esc(docPath)} · ${esc(docText('tools.printDocSubpages', { n: pagesOnly.length - 1 }))}</div><div>${esc(docText('tools.printDocAsOf', { date }))}</div></div></section>`;
      html += `<nav class="sd-print-toc"><h2>${esc(docText('tools.printDocContents'))}</h2><ol>`;
      for (const e of entries) {
        const pad = ` style="padding-left:${e.depth * 1.4}em"`;
        if (!e.file) { html += `<li><span class="group"${pad}>${esc(e.title)}</span></li>`; continue; }
        const a = anchors.get(e.file)!;
        const title = sections.find((s) => s.entry.file === e.file)?.title ?? e.title;
        html += `<li><a class="d${Math.min(e.depth, 1)}" href="#${a}"${pad}><span class="t">${esc(title)}</span><span class="dots"></span><span class="n" data-toc="${a}"></span></a></li>`;
      }
      html += `</ol></nav>`;
    }
    for (const sec of sections) html += serialize(sec.el, figs);

    const sectionPages = sections.map((s) => ({ page: s.page, title: s.title, path: s.entry.file! }));
    const pageRules = sectionPages.map((s) => `[data-page="${s.page}"] { page: ${s.page}; } [data-page="${s.page}-wide"] { page: ${s.page}-wide; }`).join('\n');
    const companyTheme = hasFile('theme.css') ? stripDarkMedia(folderTheme(getCached('theme.css') ?? await getText('theme.css'))) : '';
    const doc = `<!doctype html><html lang="${escAttr(docLang())}"><head><meta charset="utf-8"><meta name="color-scheme" content="light">`
      + `<base href="${escAttr(location.href)}"><title>${esc(docTitle)}</title>`
      + `<style>${fontFaces()}</style><style>${stripDarkMedia(themeCss)}</style><style>${companyTheme}</style>`
      + `<style>${sheetText(docSheet).replace(/:host\b/g, '.sd-print-doc')}</style>`
      + `<style>${documentCss(sectionPages, { title: docTitle, path: docPath }, `${space} · ${docText('tools.printDocAsOf', { date })}`)}\n${pageRules}</style>`
      + `</head><body><main class="sd-print-doc">${html}</main></body></html>`;

    // 4. Load in the hidden iframe
    lastFrame?.remove();
    const frame = document.createElement('iframe');
    frame.className = 'sd-print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = `position:fixed;left:-30000px;top:0;width:${CONTENT_W}px;height:${CONTENT_H}px;border:0;`;
    document.body.appendChild(frame);
    lastFrame = frame;
    await new Promise<void>((ok) => { frame.onload = () => ok(); frame.srcdoc = doc; });
    const fdoc = frame.contentDocument!;
    void fdoc.body.offsetHeight;
    const frameReport = await whenRendered(fdoc, { timeout: 10000 });
    const total = multi ? numberToc(fdoc) : 0;
    return {
      frame,
      pages: total,
      report: { ok: report.ok && frameReport.ok, pending: [...report.pending, ...frameReport.pending], broken: [...new Set([...report.broken, ...frameReport.broken])] },
    };
  } finally {
    host.remove();
  }
}

let busy = false;

/** Builds the print view and opens the print dialog (with "Save as PDF" there). */
export async function printTarget(target: PrintTarget, withChildren: boolean) {
  if (busy) { showNotice(t('tools.printBusy')); return; }
  busy = true;
  showNotice(withChildren ? t('tools.printPreparingAll') : t('tools.printPreparing'));
  try {
    const { frame, report } = await preparePrint(target, withChildren);
    if (!report.ok) showNotice(t('tools.printIncomplete', { items: `${report.pending.slice(0, 4).join(', ')}${report.pending.length > 4 ? ' …' : ''}` }));
    else if (report.broken.length) showNotice(t('tools.printNotLoaded', { items: report.broken.slice(0, 4).join(', ') }));
    if (report.ok && !report.broken.length) state.notice = '';
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
  } catch (e) {
    state.error = t('tools.printFailed', { message: String((e as Error).message ?? e) });
  } finally {
    busy = false;
  }
}

/** "PDF / Print …": with subpages, first ask whether they should be included. */
export function askPrint(target: PrintTarget) {
  const all = entriesFor(target, true).filter((e) => e.file);
  if (!target.file) { void printTarget(target, true); return; }
  if (all.length <= 1) { void printTarget(target, false); return; }
  openPicker(t('tools.printPickerTitle'), [
    { key: 'one', label: t('tools.printOnlyThis'), detail: target.file, icon: 'file-text', run: () => printTarget(target, false) },
    { key: 'all', label: t('tools.printWithSubpages'), detail: t('tools.printWithSubpagesDetail', { n: all.length }), icon: 'book', run: () => printTarget(target, true) },
  ]);
}

/** Target from a tree entry (context menu). */
export function targetOf(n: TreeNode): PrintTarget {
  return n.kind === 'page' ? { file: n.file, name: n.name } : { dir: n.dir, name: n.name };
}
