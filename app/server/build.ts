// `dyadox build [folder]`: static site of the docs (docs/05-architektur.md, "Statischer Build") and
// llms.txt / llms-full.txt for AI tools (docs/22-ki-entwickler.md, section 5).
//
// Every page is drawn in the render mode of the frontend (like dyadox render) and taken over as HTML:
// diagrams stay web components with shadow DOM, just declarative (<template shadowrootmode>), so that
// the browser shows them without JavaScript. The CSS of the shadow roots is stored once in assets/ and linked.
// Only a page with a step player or tag chips (plugins/spotlight.ts) gets a small script that makes its buttons work.
// Navigation, order and llms files are made here without a browser; with --no-html there are only the llms files.
//
// Document language: the site (navigation, llms files, sorting) follows the language of the project; every page gets
// its own (front matter `lang`, dyadox.yaml, detected from the text) for `<html lang>` and rendering.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { walk } from './check';
import { openRenderer, type Renderer } from './render';
import { readOrder } from '../src/core/order';
import { stripFrontmatter, pageTitle } from '../src/core/printDoc';
import { resolveLink } from '../src/core/paths';
import { START_FILE, START_DIR, START_TITLE } from '../src/core/start';
import { COMPONENTS_DIR } from '../src/core/typePaths';
import { TEMPLATES_DIR } from '../src/core/templates';
import { readFrontmatter, asText } from '../src/core/frontmatter';
import { pageWidth, type PageWidth } from '../src/core/properties';
import { t, translate } from '../src/core/i18n/index';
import { PROJECT_CONFIG_FILE, compareText, detectLang, docLang, parseProjectConfig, resolveDocLang, setDocLang } from '../src/core/i18n/docLang';
import { projectDocLang } from './agentDocs';
import { wireStepPlayer, wireTagFilter, wireVariantSwitch } from '../src/plugins/spotlight';

export interface NavNode { title: string; file?: string; children: NavNode[] }
export interface BuildOptions {
  out: string;
  theme?: 'light' | 'dark';
  /** only llms.txt and llms-full.txt, without a browser */
  noHtml?: boolean;
  renderer?: () => Promise<Renderer>;
  log?: (msg: string) => void;
}
export interface BuildResult { out: string; pages: string[]; files: string[]; problems: { page: string; message: string }[] }

const MARKER = '.dyadox-build';

/** Pages of the docs as a tree in the order of the app (order: in the front matter, otherwise alphabetical in the document language). */
export function navTree(paths: string[], read: (p: string) => string): NavNode[] {
  const set = new Set(paths);
  const isDir = (p: string) => paths.some((x) => x.startsWith(p + '/'));
  const title = (f: string) => (f === START_FILE ? START_TITLE : pageTitle(f, read(f)));
  const level = (dir: string, owner?: string): NavNode[] => {
    const prefix = dir ? dir + '/' : '';
    const direct = paths.filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'));
    const nodes: (NavNode & { name: string })[] = [];
    const used = new Set<string>();
    for (const p of direct) {
      const name = p.slice(prefix.length);
      if (!dir && (name === START_FILE || name === START_DIR || name === COMPONENTS_DIR)) continue;
      if (p.endsWith('.md') && set.has(p)) {
        const sub = p.slice(0, -3);
        const hasDir = isDir(sub);
        if (hasDir) used.add(sub);
        nodes.push({ name: name.slice(0, -3), title: title(p), file: p, children: hasDir ? level(sub, p) : [] });
      }
    }
    for (const p of direct) {
      const name = p.slice(prefix.length);
      if (used.has(p) || (!dir && (name === START_DIR || name === COMPONENTS_DIR)) || !isDir(p)) continue;
      const children = level(p);
      if (children.length) nodes.push({ name, title: name, children });
    }
    const order = owner ? readOrder(read(owner)) : null;
    nodes.sort((a, b) => {
      if (order) {
        const ia = order.indexOf(a.name), ib = order.indexOf(b.name);
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      }
      return compareText(a.name, b.name);
    });
    return nodes.map(({ name: _n, ...n }) => n);
  };
  const top = level('', set.has(START_FILE) ? START_FILE : undefined);
  return set.has(START_FILE) ? [{ title: START_TITLE, file: START_FILE, children: [] }, ...top] : top;
}

export function flatPages(nav: NavNode[], out: string[] = []): string[] {
  for (const n of nav) { if (n.file) out.push(n.file); flatPages(n.children, out); }
  return out;
}

/** First paragraph after the heading, as a short text (for llms.txt). */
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

/** Page for llms-full.txt: without front matter, embedded .viz files as shorthand in their place (comments in the document language). */
export function inlineViz(page: string, text: string, read: (p: string) => string | null): string {
  return stripFrontmatter(text.replace(/\r\n/g, '\n')).replace(/!\[([^\]]*)\]\(([^)\s]+\.viz)(?:\s+"[^"]*")?\)/g, (all, _alt, src) => {
    const target = resolveLink(page, src);
    const viz = target ? read(target) : null;
    return viz === null ? all : `<!-- ${translate(docLang(), 'cli.buildEmbeddedFrom', { file: target! })} -->\n${viz.trim()}\n<!-- ${translate(docLang(), 'cli.buildEmbeddedEnd', { file: target! })} -->`;
  });
}

/** llms.txt in the current document language. */
export function llmsTxt(nav: NavNode[], read: (p: string) => string): string {
  const lang = docLang();
  const start = nav.find((n) => n.file === START_FILE);
  const startText = start ? read(START_FILE) : '';
  const fallback = translate(lang, 'cli.buildSiteTitle');
  const title = start ? pageTitle(START_FILE, startText) : fallback;
  const summary = start ? summaryOf(startText) : '';
  const lines = [`# ${title === 'README' ? fallback : title}`, ''];
  if (summary) lines.push(`> ${summary}`, '');
  lines.push(translate(lang, 'cli.buildLlmsIntro'), '');
  const section = (nodes: NavNode[], depth: number) => {
    for (const n of nodes) {
      const ind = '  '.repeat(depth);
      if (n.file) {
        const d = summaryOf(read(n.file));
        lines.push(`${ind}- [${n.title}](${encodeURI(n.file)})${d ? `: ${d}` : ''}`);
      } else lines.push(`${ind}- ${n.title}`);
      section(n.children, depth + 1);
    }
  };
  lines.push(`## ${translate(lang, 'cli.buildPages')}`, '');
  section(nav, 0);
  return lines.join('\n') + '\n';
}

export function llmsFullTxt(pages: string[], read: (p: string) => string | null): string {
  return pages.map((p) => `<!-- ${translate(docLang(), 'cli.buildPageComment', { file: p })} -->\n${inlineViz(p, read(p) ?? '', read).trim()}\n`).join('\n---\n\n');
}

// ---------------------------------------------------------------------------------------------
// HTML

export const htmlName = (page: string) => (page === START_FILE ? 'index.html' : page.replace(/\.(md|viz)$/, '.html'));

/** Relative, URL-encoded path from a page to a file in the output folder. */
export function relHref(fromFile: string, to: string): string {
  const r = path.posix.relative(path.posix.dirname(fromFile), to) || path.posix.basename(to);
  return r.split('/').map((s) => (s === '..' ? s : encodeURIComponent(s))).join('/');
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (t: string) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function navHtml(nav: NavNode[], current: string): string {
  const items = nav.map((n) => {
    const label = n.file
      ? `<a href="${esc(relHref(htmlName(current), htmlName(n.file)))}"${n.file === current ? ' aria-current="page"' : ''}>${esc(n.title)}</a>`
      : `<span>${esc(n.title)}</span>`;
    return `<li>${label}${n.children.length ? navHtml(n.children, current) : ''}</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

const SITE_CSS = `
html { background: var(--doc-bg); color: var(--doc-text); }
body { margin: 0; display: grid; grid-template-columns: minmax(200px, 260px) minmax(0, 1fr); min-height: 100vh; font-family: var(--doc-font); }
.sd-nav { border-right: 1px solid var(--doc-border, #8884); padding: 20px 12px; font-size: 14px; position: sticky; top: 0; align-self: start; max-height: 100vh; overflow: auto; box-sizing: border-box; }
.sd-nav ul { list-style: none; margin: 0; padding: 0; }
.sd-nav ul ul { padding-left: 14px; }
.sd-nav a, .sd-nav span { display: block; padding: 3px 8px; border-radius: 6px; color: inherit; text-decoration: none; line-height: 1.4; }
.sd-nav span { color: var(--doc-muted); font-weight: 600; }
.sd-nav a:hover { background: color-mix(in srgb, var(--doc-text) 8%, transparent); }
.sd-nav a[aria-current] { background: color-mix(in srgb, var(--doc-primary, #2563eb) 15%, transparent); font-weight: 600; }
main { padding: 24px 32px 64px; min-width: 0; }
.sd-md { display: flex; justify-content: flex-end; gap: 8px; max-width: 1080px; font-size: 13px; }
.sd-md a, .sd-md button { font: inherit; color: var(--doc-muted); background: none; border: 1px solid var(--doc-border, #8884); border-radius: 6px; padding: 2px 8px; cursor: pointer; text-decoration: none; }
.sd-md a:hover, .sd-md button:hover { color: var(--doc-text); }
/* Text column and wider area for tables and diagrams as in the editor's readable width (src/editors/MarkdownEditor.vue).
   sd-column: diagrams wider than the area shrink to fit (GRAPH_CSS in src/plugins/graph/draw.ts).
   --sd-static-min: no script redraws here, so drawings that follow the width (timeline) scroll below the text column */
.sd-doc { max-width: 1080px; overflow-x: auto; container: sd-column / inline-size; --sd-static-min: 660px; }
.sd-doc > div > :not(table, [data-sd-wide]) { max-width: 660px; }
.sd-doc > div > [data-sd-wide] { width: fit-content; min-width: min(100%, 660px); max-width: 100%; }
/* width: wide or full in the front matter: as in the editor, the text takes the whole column */
.sd-doc[data-width] > div > :not(table, [data-sd-wide]) { max-width: none; }
.sd-doc[data-width] > div > [data-sd-wide] { min-width: 100%; }
.sd-doc[data-width="wide"] { max-width: 1040px; }
.sd-doc[data-width="full"] { max-width: none; }
/* Still too wide after shrinking: the diagram scrolls on its own and fades at the right edge until scrolled to the end,
   as in the editor (.cm-lp-more). Without scroll-driven animations (Firefox) only the scroll bar */
@keyframes sd-fade { from, to { mask-image: linear-gradient(to left, transparent, #000 72px); } }
@media screen {
  .sd-doc [data-sd-wide] { overflow-x: auto; }
  @supports (animation-timeline: scroll()) {
    .sd-doc [data-sd-wide] { animation: sd-fade linear backwards; animation-timeline: scroll(self x); animation-range: 0 calc(100% - 2px); }
  }
}
@media (max-width: 760px) { body { display: block; } .sd-nav { position: static; max-height: none; border-right: 0; border-bottom: 1px solid var(--doc-border, #8884); } main { padding: 16px; } }
@media print { .sd-nav, .sd-md { display: none; } body { display: block; } }
`;

/**
 * Script of a page with a step player, tag chips or a variant switch: wires every bar, also in diagrams inside diagrams. The app steps with the arrow
 * keys through its commands (steps.*); the site has none, so here the bar listens itself.
 */
const SPOTLIGHT_SCRIPT = `{
const __name = (f) => f; // added by some TypeScript runners to the source of named functions
const wire = ${wireStepPlayer};
const wireTags = ${wireTagFilter};
const wireVariants = ${wireVariantSwitch};
const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
const walk = (r) => r.querySelectorAll('*').forEach((e) => {
  if (!e.shadowRoot) return;
  const bar = e.shadowRoot.querySelector('.sd-play');
  if (bar) { const move = wire(e.shadowRoot); bar.addEventListener('keydown', (k) => { if (keys[k.key] && move(keys[k.key])) k.preventDefault(); }); }
  if (e.shadowRoot.querySelector('.sd-tags')) wireTags(e.shadowRoot);
  if (e.shadowRoot.querySelector('.sd-variants')) wireVariants(e.shadowRoot);
  walk(e.shadowRoot);
});
walk(document);
}`;

/** Link to the page's Markdown and a button copying it (for handing the page to an assistant); inline, no script tag. */
function mdBar(lang: string, href: string): string {
  const copy = "fetch(this.previousElementSibling.href).then((r) => r.text()).then((t) => navigator.clipboard.writeText(t)).then(() => { this.textContent = this.dataset.done; })";
  return `<div class="sd-md"><a href="${esc(href)}" type="text/markdown">Markdown</a><button type="button" data-done="${esc(translate(lang, 'cli.buildMarkdownCopied'))}" onclick="${esc(copy)}">${esc(translate(lang, 'cli.buildCopyMarkdown'))}</button></div>`;
}

/** HTML of a page; `lang` and the label of the navigation follow the current document language. */
function pageHtml(o: { page: string; title: string; site: string; nav: NavNode[]; body: string; theme: string; css: string[]; width?: PageWidth }): string {
  const lang = docLang();
  const own = htmlName(o.page);
  const links = o.css.map((c) => `<link rel="stylesheet" href="${esc(relHref(own, c))}">`).join('\n');
  return `<!doctype html>
<html lang="${esc(lang)}" data-theme="${o.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Dyadox">
<title>${esc(o.title === o.site ? o.title : `${o.title} – ${o.site}`)}</title>
${links}
<link rel="alternate" type="text/markdown" href="${esc(relHref(own, o.page))}">
</head>
<body>
<nav class="sd-nav" aria-label="${esc(translate(lang, 'cli.buildPages'))}">${navHtml(o.nav, o.page)}</nav>
<main>${o.page.endsWith('.md') ? mdBar(lang, relHref(own, o.page)) : ''}<div class="sd-doc"${o.width && o.width !== 'readable' ? ` data-width="${o.width}"` : ''}>${o.body}</div></main>
${/class="sd-(play|tags|variants)"/.test(o.body) ? `<script>${SPOTLIGHT_SCRIPT}</script>\n` : ''}</body>
</html>
`;
}

/** Prepare the output folder: create it empty or replace an earlier build, never delete foreign files. */
function prepareOut(out: string, root: string) {
  const r = path.resolve(root), o = path.resolve(out);
  if (o === r || r.startsWith(o + path.sep)) throw new Error(t('cli.buildOutContainsDocs', { out }));
  if (fs.existsSync(o)) {
    const entries = fs.readdirSync(o);
    if (entries.length && !entries.includes(MARKER)) throw new Error(t('cli.buildOutNotEmpty', { out }));
    fs.rmSync(o, { recursive: true, force: true });
  }
  fs.mkdirSync(o, { recursive: true });
  fs.writeFileSync(path.join(o, MARKER), t('cli.buildMarker') + '\n');
}

export async function runBuild(root: string, distDir: string, o: BuildOptions): Promise<BuildResult> {
  const out = path.resolve(o.out);
  const log = o.log ?? (() => {});
  const outRel = path.relative(path.resolve(root), out);
  const inside = !outRel.startsWith('..') && !path.isAbsolute(outRel);
  const all = walk(root).filter((p) => !(inside && (p === outRel || p.startsWith(outRel + '/'))));
  const files = all.filter((p) => fs.statSync(path.join(root, p)).isFile());
  const cache = new Map<string, string | null>();
  const readOpt = (p: string): string | null => {
    if (!cache.has(p)) cache.set(p, fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), 'utf8') : null);
    return cache.get(p)!;
  };
  const read = (p: string) => readOpt(p) ?? '';
  // Document language of the site (navigation, sorting, llms files) and of every page
  const siteLang = projectDocLang(root);
  const cfgLang = files.includes(PROJECT_CONFIG_FILE) ? parseProjectConfig(read(PROJECT_CONFIG_FILE)).lang : undefined;
  const langOf = (p: string) => {
    const text = read(p);
    // Order of resolveDocLang; a page too short to detect gets the language of the site instead of English
    return resolveDocLang({ page: asText(readFrontmatter(text).data.lang) || undefined, project: cfgLang ?? (detectLang(text) === null ? siteLang : undefined), text });
  };
  setDocLang(siteLang);
  // Page templates (templates/) are no doc pages
  const nav = navTree(all.filter((p) => p !== TEMPLATES_DIR && !p.startsWith(TEMPLATES_DIR + '/')), read);
  const pages = flatPages(nav);
  const site = (() => { const title = pageTitle(START_FILE, read(START_FILE)); return pages.includes(START_FILE) && title !== 'README' ? title : translate(siteLang, 'cli.buildSiteTitle'); })();

  prepareOut(out, root);
  const copied = new Set<string>();
  const copy = (p: string) => {
    if (copied.has(p) || !files.includes(p)) return false;
    fs.mkdirSync(path.dirname(path.join(out, p)), { recursive: true });
    fs.copyFileSync(path.join(root, p), path.join(out, p));
    copied.add(p);
    return true;
  };
  // Markdown lies next to the HTML (for llms.txt and for reading)
  for (const p of pages) copy(p);
  fs.writeFileSync(path.join(out, 'llms.txt'), llmsTxt(nav, read));
  fs.writeFileSync(path.join(out, 'llms-full.txt'), llmsFullTxt(pages, readOpt));
  const result: BuildResult = { out, pages: [], files: [], problems: [] };
  if (o.noHtml) { result.files = [...copied]; return result; }

  const renderer = await (o.renderer ?? (() => openRenderer(distDir)))();
  const theme = o.theme ?? 'light';
  const assets = path.join(out, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  const writtenCss = new Map<string, string>();   // content → assets/…
  const distAssets = path.join(distDir, 'assets');
  // url(...) to fonts and images of the frontend: take the file along, path relative to assets/
  const fixUrls = (css: string) => css.replace(/url\((['"]?)([^'")]+)\1\)/g, (all, _q, u: string) => {
    if (/^(data:|#)/.test(u)) return all;
    const name = path.posix.basename(u.split(/[?#]/)[0]);
    const src = path.join(distAssets, name);
    if (!fs.existsSync(src)) return all;
    if (!fs.existsSync(path.join(assets, name))) fs.copyFileSync(src, path.join(assets, name));
    return `url("${name}")`;
  });
  const cssFile = (css: string, prefix: string) => {
    const text = fixUrls(css);
    let f = writtenCss.get(text);
    if (!f) {
      f = `assets/${prefix}-${createHash('sha256').update(text).digest('hex').slice(0, 10)}.css`;
      fs.writeFileSync(path.join(out, f), text);
      writtenCss.set(text, f);
    }
    return f;
  };
  const siteCss = cssFile(SITE_CSS, 'site');
  const builtPages = new Set([...pages, ...files.filter((p) => p.endsWith('.viz') && !p.startsWith(COMPONENTS_DIR + '/'))]);
  try {
    for (const page of builtPages) {
      log(`  ${page}`);
      // Set the document language of the page before rendering; <html lang> follows it
      const lang = langOf(page);
      setDocLang(lang);
      let r;
      try { r = await renderer.render(root, { file: page, export: true, theme, lang }); }
      catch (e) { result.problems.push({ page, message: (e as Error).message }); continue; }
      const ex = r.exported!;
      for (const err of [...r.errors, ...r.broken.map((b) => t('cli.buildBrokenRef', { ref: b }))]) result.problems.push({ page, message: err });
      const own = htmlName(page);
      const pageCss = cssFile(ex.pageCss, 'doc');
      const sheetFiles = ex.sheets.map((s) => cssFile(s, 'c'));
      const body = ex.html.replace(/\{\{(page|file|css):([^}]*)\}\}/g, (_all, kind: string, raw: string) => {
        const v = unesc(raw);
        if (kind === 'css') return esc(relHref(own, sheetFiles[Number(v)]));
        const hash = v.indexOf('#');
        const target = hash >= 0 ? v.slice(0, hash) : v;
        const anchor = hash >= 0 ? v.slice(hash) : '';
        if (kind === 'page' && builtPages.has(target)) return esc(relHref(own, htmlName(target)) + anchor);
        if (!target) return esc(anchor);
        if (!copy(target) && !copied.has(target)) result.problems.push({ page, message: t('cli.buildFileMissing', { file: target }) });
        return esc(relHref(own, target) + anchor);
      });
      const html = pageHtml({ page, title: ex.title, site, nav, body, theme, css: [pageCss, siteCss], width: pageWidth(readFrontmatter(read(page)).data) });
      fs.mkdirSync(path.dirname(path.join(out, own)), { recursive: true });
      fs.writeFileSync(path.join(out, own), html);
      result.pages.push(own);
    }
  } finally { renderer.close(); setDocLang(siteLang); }
  result.files = [...copied];
  return result;
}

export function formatBuild(r: BuildResult, cwd: string): string {
  const rel0 = path.relative(cwd, r.out);
  const rel = !rel0 ? '.' : rel0.startsWith(`..${path.sep}..`) ? r.out : rel0;
  const lines = [`${rel}: ${t('cli.buildSummary', { pages: t('cli.buildHtmlPages', { n: r.pages.length }), files: t('cli.buildFiles', { n: r.files.length }) })}`];
  for (const p of r.problems) lines.push(`  ${p.page}: ${p.message}`);
  return lines.join('\n');
}
